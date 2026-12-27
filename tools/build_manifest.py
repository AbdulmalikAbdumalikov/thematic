#!/usr/bin/env python3
"""audio/ va transcripts/ papkalarini skanerlab data/tracks.js (+ .json) yasaydi.

Ishlatish (audio-site papkasidan turib):
    python tools/build_manifest.py

Raqam: nomdagi birinchi 3 xonali son olinadi, bo'lmasa oxirgi son.
    001.mp3                           -> 001
    075 - Ikkinchi dars.mp3           -> 075  (sarlavha: "Ikkinchi dars")
    Test 3-012   Mintons car mart.mp3 -> 012  (sarlavha: "Mintons car mart")
    dars-75.mp3                       -> 075  (sarlavha: "dars")

Transkript: transcripts/<raqam>.txt (yoki .md / .vtt / .srt).
Rasm: covers/<raqam>.jpg (yoki .png / .webp).
Vaqtli qatorlar bosiladigan bo'ladi:
    [00:05] Salom, bugun...
    01:20 Keyingi mavzu...
"""

import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO_DIR = os.path.join(ROOT, "audio")
TEXT_DIR = os.path.join(ROOT, "transcripts")
COVER_DIR = os.path.join(ROOT, "covers")
DATA_DIR = os.path.join(ROOT, "data")

AUDIO_EXT = (".mp3", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".wav", ".flac", ".webm")
TEXT_EXT = (".txt", ".md", ".vtt", ".srt", ".text")
COVER_EXT = (".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif")

NUM_RE = re.compile(r"\d+")
SEPARATORS = " -_.\u00b7\u2014\u2013:\t"


def find_number(name: str):
    """Nomdagi birinchi 3 xonali sonni oladi; bo'lmasa oxirgi sonni.

    'Test 3-012   Mintons car mart' -> '012'  ('3' emas)
    'dars-75'                       -> '075'
    """
    groups = NUM_RE.findall(name)
    if not groups:
        return None
    for g in groups:
        if len(g) == 3:
            return g
    return groups[-1].zfill(3)


def clean_title(name: str, num: str) -> str:
    """Fayl nomidan sarlavha ajratadi; bo'sh bo'lsa 'Audio 001' qaytaradi."""
    base = os.path.splitext(name)[0]

    # raqam qayerda turganini topamiz: avval aynan mos keladigani
    # ('Test 3-003' da '3' emas, '003'), bo'lmasa oxirgi mos son
    chosen = None
    for m in NUM_RE.finditer(base):
        if m.group(0) == num:
            chosen = m
            break
    if chosen is None:
        for m in NUM_RE.finditer(base):
            if m.group(0).zfill(3) == num:
                chosen = m

    after = base[chosen.end():] if chosen else base
    before = base[:chosen.start()] if chosen else ""

    def tidy(s: str) -> str:
        s = s.strip(SEPARATORS)
        s = re.sub(r"_+", " ", s)
        return re.sub(r"\s{2,}", " ", s).strip()

    return tidy(after) or tidy(before) or ("Audio " + num)


def ffprobe_duration(path: str):
    """Davomiylikni soniyada qaytaradi; ffprobe bo'lmasa None."""
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=nw=1:nk=1", path],
            capture_output=True, text=True, timeout=30,
        )
        if out.returncode == 0 and out.stdout.strip():
            return round(float(out.stdout.strip()), 2)
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return None


def vtt_to_lines(text: str) -> str:
    """WEBVTT / SRT ni '[mm:ss] matn' ko'rinishiga o'tkazadi."""
    stamp = re.compile(
        r"(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\s*-->"
    )
    lines, pending, out = text.replace("\r", "").split("\n"), None, []
    for raw in lines:
        line = raw.strip()
        if not line or line.upper().startswith("WEBVTT") or line.isdigit():
            continue
        m = stamp.search(line)
        if m:
            h = int(m.group(1) or 0)
            mm, ss = int(m.group(2)), int(m.group(3))
            total = h * 3600 + mm * 60 + ss
            pending = "%d:%02d" % (total // 60, total % 60) if total < 3600 \
                else "%d:%02d:%02d" % (total // 3600, (total % 3600) // 60, total % 60)
            continue
        if pending:
            out.append("[%s] %s" % (pending, line))
            pending = None
        else:
            out.append(line)
    return "\n".join(out)


def read_transcript(path: str) -> str:
    for enc in ("utf-8-sig", "utf-8", "cp1251", "latin-1"):
        try:
            with open(path, "r", encoding=enc) as fh:
                text = fh.read()
            break
        except (UnicodeDecodeError, LookupError):
            continue
    else:
        return ""
    if path.lower().endswith((".vtt", ".srt")) or "-->" in text:
        text = vtt_to_lines(text)
    return text.strip()


def collect_transcripts():
    """{'001': 'matn', ...}"""
    found = {}
    if not os.path.isdir(TEXT_DIR):
        return found
    for name in sorted(os.listdir(TEXT_DIR)):
        path = os.path.join(TEXT_DIR, name)
        if not os.path.isfile(path) or not name.lower().endswith(TEXT_EXT):
            continue
        num = find_number(name)
        if num and num not in found:
            found[num] = read_transcript(path)
    return found


def collect_covers():
    """{'001': 'covers/001.jpg', ...}"""
    found = {}
    if not os.path.isdir(COVER_DIR):
        return found
    for name in sorted(os.listdir(COVER_DIR)):
        if not name.lower().endswith(COVER_EXT):
            continue
        num = find_number(name)
        if num and num not in found:
            found[num] = "covers/" + name
    return found


def main() -> int:
    if not os.path.isdir(AUDIO_DIR):
        os.makedirs(AUDIO_DIR, exist_ok=True)
        print("audio/ papkasi yaratildi. MP3 fayllarni shu yerga soling.")
        return 1

    no_probe = "--no-duration" in sys.argv
    # --audio-base URL: mp3 lar boshqa joyda tursa (masalan GitHub Releases).
    # U holda src = <base>/<raqam><kengaytma>, masalan .../download/audio/001.mp3
    audio_base = None
    if "--audio-base" in sys.argv:
        i = sys.argv.index("--audio-base")
        if i + 1 < len(sys.argv):
            audio_base = sys.argv[i + 1].rstrip("/") + "/"
        else:
            print("--audio-base dan keyin URL yozilmagan.")
            return 2
    texts = collect_transcripts()
    covers = collect_covers()

    tracks, skipped, dupes = [], [], []
    seen = set()

    for name in sorted(os.listdir(AUDIO_DIR)):
        path = os.path.join(AUDIO_DIR, name)
        if not os.path.isfile(path) or not name.lower().endswith(AUDIO_EXT):
            continue
        num = find_number(name)
        if not num:
            skipped.append(name)
            continue
        if num in seen:
            dupes.append("%s (%s)" % (name, num))
            continue
        seen.add(num)

        item = {
            "num": num,
            "title": clean_title(name, num),
            "src": (audio_base + num + os.path.splitext(name)[1].lower())
                   if audio_base else ("audio/" + name),
        }
        dur = None if no_probe else ffprobe_duration(path)
        if dur:
            item["duration"] = dur
        if covers.get(num):
            item["cover"] = covers[num]
        if texts.get(num):
            item["transcript"] = texts[num]
        # so'z vaqtlari bo'lsa, manzilini yozamiz - sayt uni kerak bo'lganda yuklaydi
        # (ichiga joylasak tracks.js bir necha megabayt bo'lib ketardi)
        if os.path.isfile(os.path.join(TEXT_DIR, num + ".json")):
            item["words"] = "transcripts/" + num + ".json"
        tracks.append(item)

    tracks.sort(key=lambda t: t["num"])

    os.makedirs(DATA_DIR, exist_ok=True)
    payload = json.dumps(tracks, ensure_ascii=False, indent=1)

    with open(os.path.join(DATA_DIR, "tracks.js"), "w", encoding="utf-8") as fh:
        fh.write("/* Avtomatik yaratilgan — tools/build_manifest.py */\n")
        fh.write("window.TRACKS = ")
        fh.write(payload)
        fh.write(";\n")

    with open(os.path.join(DATA_DIR, "tracks.json"), "w", encoding="utf-8") as fh:
        fh.write(payload)
        fh.write("\n")

    with_text = sum(1 for t in tracks if t.get("transcript"))
    with_words = sum(1 for t in tracks if t.get("words"))
    with_cover = sum(1 for t in tracks if t.get("cover"))
    print("Tayyor: %d ta audio, %d tasida transkript, %d tasida rasm bor."
          % (len(tracks), with_text, with_cover))
    print("  So'z vaqtlari: %d ta" % with_words)
    if tracks:
        print("  Raqamlar: %s … %s" % (tracks[0]["num"], tracks[-1]["num"]))
    orphans = sorted(set(texts) - seen)
    if orphans:
        print("  Audiosiz transkript: %s" % ", ".join(orphans))
    if dupes:
        print("  Takroriy raqam (o'tkazib yuborildi): %s" % ", ".join(dupes))
    if skipped:
        print("  Raqamsiz fayl: %s" % ", ".join(skipped))
    if not tracks:
        print("  audio/ papkasi bo'sh — MP3 fayllarni shu yerga soling.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
