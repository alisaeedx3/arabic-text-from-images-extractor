"""Base class for OCR engines + Hugging Face download progress helpers."""
import logging
import threading
from pathlib import Path

log = logging.getLogger("ocr.models")

# progress_cb signature used everywhere: cb(stage_text, fraction_or_None, partial_text_or_None)


class OCRModel:
    key: str = ""
    name: str = ""
    name_ar: str = ""
    description: str = ""
    description_ar: str = ""
    tags: list[str] = []
    size_note: str = ""
    size_note_ar: str = ""
    heavy = True  # heavy models are unloaded when another heavy model is requested

    def is_downloaded(self) -> bool:
        return True

    def ensure_downloaded(self, progress_cb):
        pass

    def load(self, progress_cb):
        pass

    def unload(self):
        pass

    @property
    def loaded(self) -> bool:
        return False

    def extract(self, image, effort: str, progress_cb, cancel_check) -> str:
        raise NotImplementedError

    def info(self) -> dict:
        return {
            "id": self.key,
            "name": self.name,
            "name_ar": self.name_ar,
            "description": self.description,
            "description_ar": self.description_ar,
            "tags": self.tags,
            "size_note": self.size_note,
            "size_note_ar": self.size_note_ar or self.size_note,
            "downloaded": self.is_downloaded(),
            "loaded": self.loaded,
        }


def hf_cache_dir_for(repo_id: str) -> Path:
    from huggingface_hub.constants import HF_HUB_CACHE
    return Path(HF_HUB_CACHE) / ("models--" + repo_id.replace("/", "--"))


def hf_is_downloaded(repo_id: str, min_bytes: int) -> bool:
    d = hf_cache_dir_for(repo_id)
    if not d.exists():
        return False
    total = sum(f.stat().st_size for f in d.rglob("*") if f.is_file() and not f.name.endswith(".incomplete"))
    return total >= min_bytes


def hf_download_with_progress(repo_id: str, progress_cb, label: str):
    """snapshot_download while a watcher thread reports bytes-on-disk vs expected total."""
    from huggingface_hub import HfApi, snapshot_download

    expected = None
    try:
        info = HfApi().model_info(repo_id, files_metadata=True)
        expected = sum(s.size or 0 for s in (info.siblings or []))
    except Exception:
        pass

    cache_dir = hf_cache_dir_for(repo_id)
    done = threading.Event()

    def watch():
        while not done.wait(1.5):
            try:
                if cache_dir.exists() and expected:
                    got = sum(f.stat().st_size for f in cache_dir.rglob("*") if f.is_file())
                    frac = min(0.999, got / expected)
                    progress_cb(f"Downloading {label} — {frac * 100:.0f}% of {expected / 1e9:.1f} GB "
                                "(first time only)", frac, None)
            except Exception:
                pass

    progress_cb(f"Downloading {label} (first time only)", 0.0 if expected else None, None)
    watcher = threading.Thread(target=watch, daemon=True)
    watcher.start()
    try:
        snapshot_download(repo_id)
    finally:
        done.set()
        watcher.join(timeout=3)
    log.info("download complete: %s", repo_id)
