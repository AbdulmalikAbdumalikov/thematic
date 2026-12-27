#!/usr/bin/env python3
"""audio/ papkasidagi fayllarni Whisper bilan matnga aylantiradi.

Natija: transcripts/<raqam>.txt — har qatori "[mm:ss] matn" ko'rinishida,
ya'ni saytda qatorlar bosiladigan bo'ladi.

Ishlatish (audio-site papkasidan):
    ..\\.whisper-env\\Scripts\\python.exe tools/transcribe.py

Bayroqlar:
    --model large-v3     model nomi (standart: medium.en)
    --device cpu         GPU o'rniga protsessor
    --limit 5            faqat birinchi 5 tasini qilish (sinov uchun)
    --num 001            faqat bitta raqamni qilish
    --force              tayyor transkriptni ham qayta yozish

Skript to'xtab qolsa, qaytadan ishga tushiring: tayyor bo'lganlarini
o'tkazib yuborib, qolganidan davom etadi.
"""

import argparse
import os
import re
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO_DIR = os.path.join(ROOT, "audio")
TEXT_DIR = os.path.join(ROOT, "transcripts")

AUDIO_EXT = (".mp3", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".wav", ".flac", ".webm")

NUM_RE = re.compile(r"\d+")


def add_cuda_dlls():
    """venv ichidagi nvidia paketlarining DLL larini topiladigan qiladi."""
    if os.name != "nt":
        return
    base = os.path.join(sys.prefix, "Lib", "site-packages", "nvidia")
    for sub in ("cublas", "cudnn", "cuda_runtime"):
        path = os.path.join(base, sub, "bin")
        if os.path.isdir(path):
            try:
                os.add_dll_directory(path)
            except OSError:
                pass
            os.environ["PATH"] = path + os.pathsep + os.environ.get("PATH", "")


add_cuda_dlls()


def find_number(name):
    """build_manifest.py dagi bilan bir xil qoida: birinchi 3 xonali son."""
    groups = NUM_RE.findall(name)
    if not groups:
        return None
    for g in groups:
        if len(g) == 3:
            return g
    return groups[-1].zfill(3)


def stamp(seconds):
    seconds = int(seconds)
    h, m, s = seconds // 3600, (seconds % 3600) // 60, seconds % 60
    if h:
        return "%d:%02d:%02d" % (h, m, s)
    return "%02d:%02d" % (m, s)


def human(seconds):
    seconds = int(seconds)
    if seconds < 60:
        return "%ds" % seconds
    if seconds < 3600:
        return "%dm %02ds" % (seconds // 60, seconds % 60)
    return "%dh %02dm" % (seconds // 3600, (seconds % 3600) // 60)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="medium.en")
    ap.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    ap.add_argument("--language", default="en")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--num", default="")
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    if not os.path.isdir(AUDIO_DIR):
        print("audio/ papkasi yo'q.")
        return 1
    os.makedirs(TEXT_DIR, exist_ok=True)

    jobs = []
    for name in sorted(os.listdir(AUDIO_DIR)):
        if not name.lower().endswith(AUDIO_EXT):
            continue
        num = find_number(name)
        if not num:
            continue
        if args.num and num != args.num.zfill(3):
            continue
        out = os.path.join(TEXT_DIR, num + ".txt")
        if os.path.exists(out) and not args.force:
            continue
        jobs.append((num, os.path.join(AUDIO_DIR, name), out))

    done_already = len([f for f in os.listdir(TEXT_DIR) if f.endswith(".txt")])
    if not jobs:
        print("Qilinadigan ish yo'q (%d ta transkript allaqachon tayyor)." % done_already)
        return 0
    if args.limit:
        jobs = jobs[:args.limit]

    print("Tayyor: %d ta. Qilinadi: %d ta." % (done_already, len(jobs)))

    from faster_whisper import WhisperModel

    device, compute = args.device, "float16"
    if device == "auto":
        try:
            import ctranslate2
            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            device = "cpu"
    if device == "cpu":
        compute = "int8"

    print("Model: %s | qurilma: %s (%s)" % (args.model, device, compute))
    print("Model yuklanmoqda (birinchi safar internetdan olinadi)…", flush=True)

    t0 = time.time()
    try:
        model = WhisperModel(args.model, device=device, compute_type=compute)
    except Exception as exc:
        if device != "cpu":
            print("GPU ishlamadi (%s). Protsessorga o'tilmoqda…" % exc, flush=True)
            device, compute = "cpu", "int8"
            model = WhisperModel(args.model, device=device, compute_type=compute)
        else:
            raise
    print("Model tayyor (%s).\n" % human(time.time() - t0), flush=True)

    total_spent, ok, failed = 0.0, 0, []
    start = time.time()

    for i, (num, src, out) in enumerate(jobs, 1):
        print("[%d/%d] %s" % (i, len(jobs), os.path.basename(src)), flush=True)
        t = time.time()
        try:
            segments, info = model.transcribe(
                src,
                language=args.language,
                beam_size=5,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 500},
                condition_on_previous_text=False,
            )
            lines = []
            for seg in segments:
                text = seg.text.strip()
                if text:
                    lines.append("[%s] %s" % (stamp(seg.start), text))
        except Exception as exc:
            print("    XATO: %s" % exc, flush=True)
            failed.append(num)
            continue

        if not lines:
            print("    bo'sh natija, o'tkazib yuborildi", flush=True)
            failed.append(num)
            continue

        tmp = out + ".part"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")
        os.replace(tmp, out)

        spent = time.time() - t
        total_spent += spent
        ok += 1

        speed = info.duration / spent if spent else 0
        eta = (total_spent / i) * (len(jobs) - i)
        print("    %d qator · audio %s · ketdi %s · %.1fx · qoldi ~%s"
              % (len(lines), human(info.duration), human(spent), speed, human(eta)),
              flush=True)

    print("\nYakun: %d ta tayyor, %d ta xato. Umumiy vaqt: %s"
          % (ok, len(failed), human(time.time() - start)))
    if failed:
        print("Xato bo'lganlar: %s" % ", ".join(failed))
    print("Endi ro'yxatni yangilang:  python tools/build_manifest.py")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
