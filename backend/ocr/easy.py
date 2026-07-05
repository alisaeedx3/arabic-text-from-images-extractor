"""EasyOCR engine — lightweight and fast, for quick printed Arabic/English text."""
import logging
import threading
from pathlib import Path

from .base import OCRModel

log = logging.getLogger("ocr.easy")


class EasyOCREngine(OCRModel):
    key = "easyocr"
    name = "EasyOCR (fast)"
    name_ar = "EasyOCR (سريع)"
    description = ("Fastest option for clear printed Arabic/English (signs, labels, simple "
                   "documents). Classic OCR — lighter but less accurate on dense pages, "
                   "handwriting or diacritics.")
    description_ar = "الخيار الأسرع للنصوص المطبوعة الواضحة. أخف لكنه أقل دقة في الصفحات الكثيفة وخط اليد."
    tags = ["printed", "fast", "arabic", "english"]
    size_note = "~120 MB download · very fast"
    size_note_ar = "تنزيل ~120 ميجابايت · سريع جدًا"
    heavy = False  # small enough to stay resident next to a VLM

    efforts = {
        "fast": {"canvas_size": 1280, "mag_ratio": 1.0, "decoder": "greedy"},
        "balanced": {"canvas_size": 1984, "mag_ratio": 1.5, "decoder": "greedy"},
        "quality": {"canvas_size": 2560, "mag_ratio": 2.0, "decoder": "beamsearch", "beamWidth": 8},
    }

    def __init__(self):
        self._reader = None
        self._lock = threading.Lock()

    @property
    def loaded(self):
        return self._reader is not None

    def is_downloaded(self):
        d = Path.home() / ".EasyOCR" / "model"
        return d.exists() and any(d.glob("*.pth"))

    def load(self, progress_cb):
        with self._lock:
            if self._reader is not None:
                return
            import torch
            if not self.is_downloaded():
                progress_cb("Downloading EasyOCR models (~120 MB, first time only)…", None, None)
            else:
                progress_cb("Loading EasyOCR…", None, None)
            import easyocr
            self._reader = easyocr.Reader(["ar", "en"], gpu=torch.cuda.is_available(), verbose=False)
            log.info("EasyOCR ready")

    def unload(self):
        with self._lock:
            self._reader = None

    def extract(self, image, effort, progress_cb, cancel_check):
        import numpy as np
        params = dict(self.efforts.get(effort, self.efforts["balanced"]))
        progress_cb("Detecting and reading text…", 0.3, None)
        arr = np.array(image.convert("RGB"))
        lines = self._reader.readtext(arr, detail=0, paragraph=True, **params)
        return "\n".join(s.strip() for s in lines if s and s.strip())
