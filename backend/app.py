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
    return {"models": ocr.models_info(), "efforts": list(ocr.EFFORTS)}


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
    try:
        for i, f in enumerate(files):
            raw = await f.read()
            if len(raw) > config.MAX_FILE_MB * 1024 * 1024:
                raise HTTPException(400, f"'{f.filename}' exceeds {config.MAX_FILE_MB} MB")
            # Validate by content, not extension — accept anything Pillow decodes
            # (covers .jfif, .heic, .avif and other renamed/unusual files).
            try:
                img = Image.open(io.BytesIO(raw))
                img.load()
            except Exception:
                raise HTTPException(
                    400, f"'{f.filename}' is not a readable image "
                         "(supported: JPEG/JFIF, PNG, WEBP, HEIC, AVIF, BMP, TIFF, GIF…)")
            fmt = (img.format or "PNG").upper()
            ext = _EXT_BY_FORMAT.get(fmt, "." + re.sub(r"[^a-z0-9]", "", fmt.lower())[:6])

            stored = f"{i:02d}_{uuid.uuid4().hex[:8]}{ext}"
            (job_dir / stored).write_bytes(raw)

            thumb_name = f"{i:02d}_{uuid.uuid4().hex[:8]}_t.jpg"
            thumb = ImageOps.exif_transpose(img).convert("RGB")
            thumb.thumbnail((config.THUMB_MAX_PX, config.THUMB_MAX_PX))
            thumb.save(job_dir / thumb_name, "JPEG", quality=80)

            images.append({
                "original": Path(f.filename or stored).name[:200],
                "stored": stored,
                "thumb": thumb_name,
                "path": str(job_dir / stored),
            })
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
