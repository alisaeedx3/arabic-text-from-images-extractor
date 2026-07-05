"""Model registry + VRAM manager (one heavy vision-language model resident at a time)."""
import logging
import threading

from .easy import EasyOCREngine
from .qwen_vl import HandwrittenOCR, QariOCR

log = logging.getLogger("ocr.registry")

MODELS = {m.key: m for m in (QariOCR(), HandwrittenOCR(), EasyOCREngine())}
EFFORTS = ("fast", "balanced", "quality")

_switch_lock = threading.Lock()


def get_ready_model(key: str, progress_cb):
    """Return the requested model downloaded + loaded, evicting other heavy models first."""
    model = MODELS[key]
    with _switch_lock:
        if model.heavy:
            for other in MODELS.values():
                if other.key != key and other.heavy and other.loaded:
                    progress_cb(f"Freeing GPU memory ({other.name})…", None, None)
                    other.unload()
        model.ensure_downloaded(progress_cb)
        model.load(progress_cb)
    return model


def models_info() -> list[dict]:
    return [m.info() for m in MODELS.values()]
