# Audio Arxiv

3 xonali raqam bo'yicha qidiriladigan, oq-qora minimalistik audio sayt.
Framework yo'q — faqat HTML, CSS va bitta JS fayl.

```
audio-site/
├─ index.html
├─ css/style.css
├─ js/app.js
├─ data/tracks.js        ← avtomatik yaratiladi
├─ audio/                ← MP3 fayllar shu yerda
├─ covers/               ← rasmlar: 001.jpg, 002.jpg …
├─ transcripts/          ← matnlar shu yerda
└─ tools/build_manifest.py
```

## 1. MP3 larni qo'shish

MP3 fayllarni `audio/` papkasiga soling. Nomdagi **birinchi 3 xonali son**
audio raqami bo'ladi (3 xonali son bo'lmasa — oxirgi son):

| Fayl nomi                           | Raqam | Sarlavha                    |
|-------------------------------------|-------|-----------------------------|
| `001.mp3`                           | 001   | Audio 001                   |
| `075 - Oraliq nazorat.mp3`          | 075   | Oraliq nazorat              |
| `Test 3-012   Mintons car mart.mp3` | 012   | Mintons car mart            |
| `dars-75.mp3`                       | 075   | dars                        |

## 1a. Rasm qo'shish

Rasmlarni `covers/` papkasiga `<raqam>.jpg` nomi bilan soling —
`001.jpg`, `233.jpg`. `.png` va `.webp` ham bo'ladi. Rasm ro'yxatda va
pleyerda ko'rinadi, telefonning qulflangan ekranida ham chiqadi.

## 2. Transkript qo'shish

Matnlarni `transcripts/` papkasiga `<raqam>.txt` nomi bilan soling —
masalan `001.txt`, `233.txt`. `.vtt` va `.srt` ham bo'ladi.

**Oddiy matn** — shundayligicha chiqadi:

```
Assalomu alaykum. Bugungi darsda...

Ikkinchi abzats.
```

**Vaqtli matn** — har bir qator bosiladigan bo'ladi va ijro paytida
joriy qator ajratib ko'rsatiladi:

```
[00:00] Assalomu alaykum.
[00:12] Bugungi mavzu — ...
[01:45] Xulosa.
```

## 2a. Transkriptni avtomatik yasash (Whisper)

Matnlar yo'q bo'lsa, ularni audiodan avtomatik chiqarish mumkin.
Muhit loyiha ildizidagi `.whisper-env` papkasida:

```powershell
..\.whisper-env\Scripts\python.exe tools\transcribe.py
```

Natija `transcripts/<raqam>.txt` ga vaqt belgilari bilan yoziladi.
Skript **to'xtab qolsa, qaytadan ishga tushiring** — tayyorlarini
o'tkazib yuborib, qolganidan davom etadi.

| Bayroq | Vazifa |
|---|---|
| `--model large-v3` | aniqroq, lekin sekinroq model (standart `medium.en`) |
| `--device cpu` | videokartadan foydalanmaslik |
| `--limit 5` | faqat 5 tasini qilish (sinov uchun) |
| `--num 075` | faqat bitta audioni qilish |
| `--force` | tayyor transkriptni qayta yozish |

Keyin ro'yxatni yangilashni unutmang (3-bo'lim).

## 3. Ro'yxatni yangilash

Har safar yangi MP3 yoki matn qo'shgandan keyin:

```powershell
python tools/build_manifest.py
```

Bu `data/tracks.js` faylini qaytadan yozadi. `ffprobe` (ffmpeg bilan
birga keladi) o'rnatilgan bo'lsa, davomiylik ham yoziladi — kerak
bo'lmasa `--no-duration` qo'shing.

## 4. Saytni ochish

Local serverda oching (shunchaki `index.html` ni ikki marta bosish
ba'zi brauzerlarda ishlamaydi):

```powershell
python tools/serve.py
```

Keyin brauzerda `http://localhost:8080` ga kiring.

> `python -m http.server` dan foydalanmang: u HTTP Range so'rovlarini
> qo'llab-quvvatlamaydi, shuning uchun brauzer katta MP3 ichida
> sakray olmaydi — 5 soniya tugmalari, seek bar va transkript
> qatorini bosish ishlamay qoladi. `tools/serve.py` xuddi shu ish
> qiladi, lekin Range ni to'g'ri qaytaradi.

Internetga qo'yish: papkani butunligicha GitHub Pages, Netlify yoki
istalgan statik hostingga tashlang — hech qanday backend kerak emas.

## Boshqaruv

**Tugmalar** (desktop va telefonda bir xil): oldingi · 5s orqaga ·
play/pause · 5s oldinga · keyingi, hamda transkript va tezlik.

**Klaviatura:**

| Tugma | Vazifa |
|---|---|
| `Space` `K` | play / pauza |
| `←` `→` | 5 soniya orqaga / oldinga |
| `N` `P` | keyingi / oldingi audio |
| `↑` `↓` | ovoz balandligi |
| `M` | ovozni o'chirish |
| `1`…`7` | tezlik: 0.25× 0.5× 0.75× 1× 1.5× 2× 4× |
| `[` `]` | tezlikni bir pog'ona past / baland |
| `0` | boshidan |
| `T` | transkript |
| `/` | qidiruvga o'tish |
| `Enter` | qidiruvdagi birinchi natijani ijro etish |
| `?` | yordam oynasi |

## Qolgan tafsilotlar

- Audio tugaganda keyingi raqamga avtomatik o'tadi (004 → 005).
- Har bir audioning to'xtagan joyi eslab qolinadi; qaytib kirganda
  o'sha joydan davom etadi.
- Tanlangan tezlik, ovoz va qora/oq rejim ham saqlanadi.
- Telefonning qulflangan ekranida va naushnik tugmalarida ham
  play/pause va keyingi/oldingi ishlaydi.

## Hozirgi holat

- `audio/` — 282 ta fayl (001–283; 282-raqam manbada yo'q edi).
- `covers/` — har bir audioga rasm.
- `transcripts/` — 282 ta matn, `faster-whisper` ning `medium.en`
  modeli bilan GPU da yasalgan (jami 21 soat audio, ~2 soat ishlov).

Yangi fayl qo'shsangiz `python tools/transcribe.py` ni qayta ishga
tushiring — u tayyor transkriptlarni o'tkazib yuborib, faqat
yangilarini qiladi. Keyin `python tools/build_manifest.py`.

## Ma'lum muammo: `av` kutubxonasi

`faster-whisper` 1.2.1 yangi `av` 19.x bilan ishlamaydi
(`open() got an unexpected keyword argument 'metadata_errors'`).
Virtual muhitda `av` 18.x turishi kerak:

```powershell
.\.whisper-env\Scripts\python.exe -m pip install "av<19"
```
