"""Arabic OCR Studio — FastAPI backend.

Serves the frontend, accepts image jobs, runs them through local AI models,
and stores history in SQL Server (or SQLite fallback). Designed to sit behind
an ngrok tunnel: one port serves everything.
"""
import io
import logging
import re
import shutil
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps

from . import config, db, jobs, ocr

# Preferred stored-file extension per Pillow-detected format; anything else
# falls back to the format name itself. Storage ext is cosmetic — Pillow
# re-opens files by sniffing content, never by extension.
_EXT_BY_FORMAT = {
    "JPEG": ".jpg", "MPO": ".jpg", "PNG": ".png", "WEBP": ".webp",
    "HEIF": ".heic", "AVIF": ".avif", "BMP": ".bmp", "TIFF": ".tif",
    "GIF": ".gif", "ICO": ".ico", "JPEG2000": ".jp2", "PPM": ".ppm",
}

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("ocr.app")

_CLIENT_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_NAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,120}$")

# PDF pages are rendered so their long side is about this many pixels — plenty
# for the OCR models (they downscale per effort level anyway).
_PDF_RENDER_LONG_SIDE = 2300


def _pdf_pages(raw: bytes, filename: str, max_pages: int):
    """Render a PDF's pages to PIL images. Raises HTTPException on bad/oversized PDFs."""
    try:
        import pypdfium2 as pdfium
    except ImportError:
        raise HTTPException(400, "PDF support is not installed on this server "
                                 "(pip install pypdfium2)")
    try:
        doc = pdfium.PdfDocument(raw)
    except Exception:
        raise HTTPException(400, f"'{filename}' is not a readable PDF")
    try:
        n = len(doc)
        if n == 0:
            raise HTTPException(400, f"'{filename}' has no pages")
        if n > max_pages:
            raise HTTPException(
                400, f"'{filename}' has {n} pages — max {config.MAX_FILES_PER_JOB} "
                     "images/pages per job. Split the PDF and try again.")
        pages = []
        for i in range(n):
            page = doc[i]
            w, h = page.get_size()  # points (1/72")
            scale = max(1.0, min(4.0, _PDF_RENDER_LONG_SIDE / max(w, h)))
            bitmap = page.render(scale=scale)
            pages.append(bitmap.to_pil())
            bitmap.close()
            page.close()
        return pages
    finally:
        doc.close()


def _lan_ip() -> str | None:
    import socket
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return None


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init()
    jobs.start()
    log.info("Arabic OCR Studio ready:  http://localhost:%s", config.PORT)
    lan = _lan_ip()
    if lan:
        log.info("On your local network:    http://%s:%s "
                 "(run allow-lan-access.bat once as admin if unreachable)", lan, config.PORT)
    yield


app = FastAPI(title="Arabic OCR Studio", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def _client(x_client_id: str | None) -> str:
    if x_client_id and _CLIENT_RE.match(x_client_id):
        return x_client_id
    return "anonymous"


@app.get("/api/health")
def health():
    gpu = None
    try:
        import torch
        if torch.cuda.is_available():
            gpu = torch.cuda.get_device_name(0)
    except Exception:
        pass
    return {
        "ok": True,
        "db": db.BACKEND,
        "gpu": gpu,
        "queue_length": jobs.manager.queue.qsize() if jobs.manager else 0,
    }


@app.get("/api/models")
def list_models():
    return {
        "models": ocr.models_info(),
        "efforts": list(ocr.EFFORTS),
        "limits": {"max_files": config.MAX_FILES_PER_JOB, "max_file_mb": config.MAX_FILE_MB},
    }


@app.post("/api/jobs")
async def create_job(
    files: list[UploadFile] = File(...),
    model: str = Form(...),
    effort: str = Form("balanced"),
    x_client_id: str | None = Header(default=None),
):
    if model not in ocr.MODELS:
        raise HTTPException(400, f"Unknown model '{model}'")
    if effort not in ocr.EFFORTS:
        raise HTTPException(400, f"Unknown effort '{effort}'")
    if not files:
        raise HTTPException(400, "No images uploaded")
    if len(files) > config.MAX_FILES_PER_JOB:
        raise HTTPException(400, f"Too many images (max {config.MAX_FILES_PER_JOB})")

    job_id = str(uuid.uuid4())
    job_dir = config.UPLOAD_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)

    images = []

    def _add(img: Image.Image, original: str, raw: bytes | None):
        """Store one image (raw bytes if given, else re-encoded PNG) + thumbnail."""
        if len(images) >= config.MAX_FILES_PER_JOB:
            raise HTTPException(
                400, f"Too many images/pages in total (max {config.MAX_FILES_PER_JOB})")
        i = len(images)
        if raw is not None:
            fmt = (img.format or "PNG").upper()
            ext = _EXT_BY_FORMAT.get(fmt, "." + re.sub(r"[^a-z0-9]", "", fmt.lower())[:6])
            stored = f"{i:02d}_{uuid.uuid4().hex[:8]}{ext}"
            (job_dir / stored).write_bytes(raw)
        else:
            stored = f"{i:02d}_{uuid.uuid4().hex[:8]}.png"
            img.save(job_dir / stored, "PNG")

        thumb_name = f"{i:02d}_{uuid.uuid4().hex[:8]}_t.jpg"
        thumb = ImageOps.exif_transpose(img).convert("RGB")
        thumb.thumbnail((config.THUMB_MAX_PX, config.THUMB_MAX_PX))
        thumb.save(job_dir / thumb_name, "JPEG", quality=80)

        images.append({
            "original": original[:200],
            "stored": stored,
            "thumb": thumb_name,
            "path": str(job_dir / stored),
        })

    try:
        for f in files:
            raw = await f.read()
            if len(raw) > config.MAX_FILE_MB * 1024 * 1024:
                raise HTTPException(400, f"'{f.filename}' exceeds {config.MAX_FILE_MB} MB")
            name = Path(f.filename or "file").name

            if raw[:5] == b"%PDF-":
                remaining = config.MAX_FILES_PER_JOB - len(images)
                pages = _pdf_pages(raw, name, remaining)
                for pno, page_img in enumerate(pages, start=1):
                    label = name if len(pages) == 1 else f"{name} — page {pno}"
                    _add(page_img, label, raw=None)
                continue

            # Validate by content, not extension — accept anything Pillow decodes
            # (covers .jfif, .heic, .avif and other renamed/unusual files).
            try:
                img = Image.open(io.BytesIO(raw))
                img.load()
            except Exception:
                raise HTTPException(
                    400, f"'{f.filename}' is not a readable image "
                         "(supported: JPEG/JFIF, PNG, WEBP, HEIC, AVIF, BMP, TIFF, GIF, PDF…)")
            _add(img, name, raw)
    except HTTPException:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise

    job = jobs.manager.submit(_client(x_client_id), model, effort, images, job_id=job_id)
    return job.to_dict(queue_position=jobs.manager.queue_position(job))


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    job = jobs.manager.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found (it may predate a server restart — see history)")
    return job.to_dict(queue_position=jobs.manager.queue_position(job))


@app.delete("/api/jobs/{job_id}")
def cancel_job(job_id: str, x_client_id: str | None = Header(default=None)):
    if not jobs.manager.cancel(job_id, _client(x_client_id)):
        raise HTTPException(404, "Job not found")
    return {"ok": True}


@app.get("/api/history")
def history(x_client_id: str | None = Header(default=None)):
    return {"jobs": db.fetch_history(_client(x_client_id))}


@app.delete("/api/history/{job_id}")
def delete_history(job_id: str, x_client_id: str | None = Header(default=None)):
    removed = db.delete_job(_client(x_client_id), job_id)
    if removed is not None:
        shutil.rmtree(config.UPLOAD_DIR / job_id, ignore_errors=True)
    return {"ok": True}


@app.get("/files/{job_id}/{name}")
def get_file(job_id: str, name: str):
    try:
        uuid.UUID(job_id)
    except ValueError:
        raise HTTPException(400, "Bad job id")
    if not _NAME_RE.match(name):
        raise HTTPException(400, "Bad file name")
    path = config.UPLOAD_DIR / job_id / name
    if not path.is_file():
        raise HTTPException(404, "File not found")
    return FileResponse(path)


app.mount("/", StaticFiles(directory=config.FRONTEND_DIR, html=True), name="frontend")
