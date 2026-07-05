# Arabic OCR Studio — استوديو استخراج النصوص

A self-hosted web app for extracting Arabic (and English) text from images using
local AI models on your own GPU. No accounts, no cloud — your computer is the
backend, and you can share it with friends through an ngrok tunnel.

![models](https://img.shields.io/badge/models-3-2dd4a7) ![gpu](https://img.shields.io/badge/GPU-CUDA-blue)

## Models

| Model | Best for | Size |
|---|---|---|
| **QARI-OCR v0.3** (`NAMAA-Space/Qari-OCR-v0.3-VL-2B-Instruct`) | Printed Arabic — books, documents, screenshots. Keeps diacritics. | ~4.4 GB |
| **Arabic-English Handwritten OCR v3** (`sherif1313/Arabic-English-handwritten-OCR-v3`) | Handwriting — notes, letters, manuscripts (AR + EN). Runs 4-bit quantized. | ~7.5 GB |
| **EasyOCR** (ar+en) | Fast printed text — signs, labels, simple docs. | ~120 MB |

Models download automatically on first use (with a progress bar in the UI).
Only one large model is kept in GPU memory at a time; switching models
swaps them automatically.

## Run it

```bat
start.bat
```

That's it. First run creates the Python environment and installs everything.
Then open **http://localhost:41720**.

Optional: copy `.env.example` to `.env` to configure the port and SQL Server
history storage. With no `.env` (or an empty password) the app just uses a
local SQLite file for history — it works out of the box.

**Accepted images**: anything Pillow can decode — JPG/JFIF, PNG, WEBP,
HEIC/HEIF (iPhone photos), AVIF, BMP, TIFF, GIF, ICO… Files are validated by
content, not extension, and phone photos are auto-rotated via EXIF.

The port **41720** was picked deliberately: it's not a well-known service port
and sits below the Windows ephemeral range (49152+), so nothing else should
ever claim it. Change it with the `OCR_PORT` env var if you ever need to.

## Use it from your phone / another device on the same Wi-Fi

1. Run `allow-lan-access.bat` **once, as administrator** (right-click → Run as
   administrator). It adds a Windows Firewall rule for TCP 41720.
2. Start the app with `start.bat` — it prints an "On your network" address like
   `http://192.168.1.23:41720`.
3. Open that address on any device connected to the same network.
   The UI is fully responsive/mobile-friendly.

## Share it with friends over the internet (ngrok)

1. Install ngrok: `winget install ngrok.ngrok` and add your authtoken
   (`ngrok config add-authtoken <token>` — free account at ngrok.com).
2. While the server is running:
   ```
   ngrok http 41720
   ```
3. Send the `https://xxxx.ngrok-free.app` URL to your friends.

Notes:
- On the free ngrok plan visitors see a one-time "Visit Site" interstitial page — that's normal.
- Jobs from all users share one GPU queue; the UI shows each user their queue position.
- Anyone with the URL can use the app. History is separated per browser
  (an anonymous ID in localStorage), not per account.

## How it works

- **Backend** — FastAPI (Python) in [backend/](backend/): job queue with one GPU worker,
  token-by-token streaming of VLM output so users see text appear live,
  Hugging Face download progress reporting.
- **Frontend** — vanilla HTML/JS/CSS in [frontend/](frontend/): drag & drop / paste images,
  model + effort selection, live progress, per-image results with copy/download, history.
- **Database** — SQL Server (configured in `.env`, database auto-created) stores job
  history. If SQL Server is unreachable or not configured, the app automatically falls
  back to SQLite (`data/history.db`) and keeps working. The active backend shows as a
  badge in the UI header.
- **Uploads** are stored under `data/uploads/<job-id>/` with generated thumbnails.

## Effort levels

| Effort | What it changes |
|---|---|
| Fast سريع | Lower image resolution fed to the model, shorter output budget |
| Balanced متوازن | Default resolution/tokens |
| Quality جودة | Highest resolution + longest output budget (slowest) |

## Configuration

All settings live in `.env` (copy from [.env.example](.env.example)):
`OCR_PORT`, `OCR_MSSQL_SERVER`, `OCR_MSSQL_DATABASE`, `OCR_MSSQL_USER`,
`OCR_MSSQL_PASSWORD`, `OCR_MSSQL_DRIVER`. Everything is optional —
without SQL Server credentials, history is stored in SQLite.
`.env` is gitignored; never commit real credentials.

## API (for scripting)

- `GET /api/models` — available models
- `POST /api/jobs` — multipart: `files` (1–10 images), `model`, `effort`; header `X-Client-Id`
- `GET /api/jobs/{id}` — live status, progress, partial text, results
- `DELETE /api/jobs/{id}` — cancel
- `GET /api/history`, `DELETE /api/history/{id}` — per-client history
- `GET /api/health`
