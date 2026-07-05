"""Qwen-VL family OCR engines (Qari-OCR v0.3 and the Arabic/English handwritten model).

Both models are vision-language transformers; generation is streamed token by
token so the UI can show live partial text and real progress.
"""
import gc
import logging
import threading

from .base import OCRModel, hf_download_with_progress, hf_is_downloaded

log = logging.getLogger("ocr.qwenvl")

MIN_PIXELS = 256 * 28 * 28


class QwenVLOCR(OCRModel):
    repo_id = ""
    arch = "qwen2_vl"          # or "qwen2_5_vl"
    prompt = ""
    quantize_4bit = False      # for the 3B model so it fits a 10 GB GPU with headroom
    approx_bytes = 4_000_000_000
    extra_generation: dict = {}
    # effort -> (max_pixels, max_new_tokens)
    efforts = {
        "fast": (1024 * 28 * 28, 1024),
        "balanced": (1536 * 28 * 28, 2000),
        "quality": (2304 * 28 * 28, 3000),
    }

    def __init__(self):
        self._model = None
        self._processor = None
        self._lock = threading.Lock()

    @property
    def loaded(self):
        return self._model is not None

    def is_downloaded(self):
        return hf_is_downloaded(self.repo_id, int(self.approx_bytes * 0.9))

    def ensure_downloaded(self, progress_cb):
        if not self.is_downloaded():
            hf_download_with_progress(self.repo_id, progress_cb, self.name)

    def _model_class(self):
        import transformers
        if self.arch == "qwen2_5_vl":
            return transformers.Qwen2_5_VLForConditionalGeneration
        return transformers.Qwen2VLForConditionalGeneration

    def load(self, progress_cb):
        with self._lock:
            if self._model is not None:
                return
            import torch
            from transformers import AutoProcessor

            progress_cb(f"Loading {self.name} into "
                        + ("GPU" if torch.cuda.is_available() else "CPU") + " memory…", None, None)
            cls = self._model_class()
            kwargs = {"low_cpu_mem_usage": True}
            if self.quantize_4bit and torch.cuda.is_available():
                try:
                    from transformers import BitsAndBytesConfig
                    kwargs["quantization_config"] = BitsAndBytesConfig(
                        load_in_4bit=True,
                        bnb_4bit_quant_type="nf4",
                        bnb_4bit_compute_dtype=torch.float16,
                        bnb_4bit_use_double_quant=True,
                    )
                    kwargs["device_map"] = "auto"
                except Exception as e:
                    log.warning("bitsandbytes unavailable (%s); loading fp16 instead", e)
                    kwargs["torch_dtype"] = torch.float16
                    kwargs["device_map"] = "auto"
            elif torch.cuda.is_available():
                kwargs["torch_dtype"] = torch.float16
                kwargs["device_map"] = "cuda:0"
            else:
                kwargs["torch_dtype"] = torch.float32
                kwargs["device_map"] = "cpu"

            self._model = cls.from_pretrained(self.repo_id, **kwargs)
            self._model.eval()
            self._processor = AutoProcessor.from_pretrained(self.repo_id)
            log.info("loaded %s", self.repo_id)

    def unload(self):
        with self._lock:
            if self._model is None:
                return
            log.info("unloading %s", self.repo_id)
            self._model = None
            self._processor = None
            gc.collect()
            try:
                import torch
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception:
                pass

    def extract(self, image, effort, progress_cb, cancel_check):
        import torch
        from qwen_vl_utils import process_vision_info
        from transformers import StoppingCriteria, StoppingCriteriaList, TextIteratorStreamer

        max_pixels, max_new_tokens = self.efforts.get(effort, self.efforts["balanced"])

        messages = [{
            "role": "user",
            "content": [
                {"type": "image", "image": image.convert("RGB"),
                 "min_pixels": MIN_PIXELS, "max_pixels": max_pixels},
                {"type": "text", "text": self.prompt},
            ],
        }]
        chat_text = self._processor.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True)
        image_inputs, video_inputs = process_vision_info(messages)
        inputs = self._processor(
            text=[chat_text], images=image_inputs, videos=video_inputs,
            padding=True, return_tensors="pt",
        ).to(self._model.device)

        class CancelCriteria(StoppingCriteria):
            def __call__(self, input_ids, scores, **kw):
                return bool(cancel_check())

        streamer = TextIteratorStreamer(
            self._processor.tokenizer, skip_prompt=True, skip_special_tokens=True)

        gen_kwargs = dict(
            **inputs,
            max_new_tokens=max_new_tokens,
            do_sample=False,
            streamer=streamer,
            stopping_criteria=StoppingCriteriaList([CancelCriteria()]),
            **self.extra_generation,
        )

        error: dict = {}

        def _generate():
            try:
                with torch.inference_mode():
                    self._model.generate(**gen_kwargs)
            except Exception as e:
                error["e"] = e
            finally:
                try:
                    streamer.end()
                except Exception:
                    pass

        worker = threading.Thread(target=_generate, daemon=True)
        worker.start()

        pieces: list[str] = []
        token_count = 0
        for piece in streamer:
            if piece:
                pieces.append(piece)
                token_count += 1
                progress_cb(None, min(0.98, token_count / max_new_tokens), "".join(pieces))
        worker.join()
        if error:
            raise error["e"]
        return self.postprocess("".join(pieces).strip())

    def postprocess(self, text: str) -> str:
        return text


class QariOCR(QwenVLOCR):
    key = "qari"
    name = "QARI-OCR v0.3"
    name_ar = "قارئ v0.3"
    description = ("Best for printed Arabic: books, documents, screenshots. Preserves "
                   "diacritics (tashkeel). Vision-language model fine-tuned for Arabic OCR.")
    description_ar = "الأفضل للنصوص المطبوعة: كتب ومستندات ولقطات شاشة، مع الحفاظ على التشكيل."
    tags = ["printed", "diacritics", "arabic"]
    size_note = "2B params · ~4.4 GB download"
    size_note_ar = "‏2 مليار مُعامل · تنزيل ~4.4 جيجابايت"
    repo_id = "NAMAA-Space/Qari-OCR-v0.3-VL-2B-Instruct"
    arch = "qwen2_vl"
    approx_bytes = 4_400_000_000
    prompt = ("Below is the image of one page of a document. Return the plain text "
              "representation as if reading naturally. Do not hallucinate.")

    def postprocess(self, text: str) -> str:
        # Qari v0.3 emits HTML-ish markup (<h1>, <br>, <p>…); flatten to plain text.
        import html
        import re
        text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
        text = re.sub(r"</(p|div|h[1-6]|li|tr|table)>", "\n", text, flags=re.I)
        text = re.sub(r"<[^>]+>", "", text)
        text = html.unescape(text)
        return re.sub(r"\n{3,}", "\n\n", text).strip()


class HandwrittenOCR(QwenVLOCR):
    key = "handwritten"
    name = "Arabic-English Handwritten OCR v3"
    name_ar = "خط اليد عربي/إنجليزي v3"
    description = ("Best for handwriting: notes, letters, manuscripts, forms — Arabic and "
                   "English. Fine-tuned Qwen2.5-VL-3B (runs 4-bit quantized on your GPU).")
    description_ar = "الأفضل لخط اليد: ملاحظات ورسائل ومخطوطات بالعربية والإنجليزية."
    tags = ["handwritten", "arabic", "english"]
    size_note = "3B params · ~7.5 GB download (runs 4-bit)"
    size_note_ar = "‏3 مليارات مُعامل · تنزيل ~7.5 جيجابايت (يعمل مضغوطًا 4-بت)"
    repo_id = "sherif1313/Arabic-English-handwritten-OCR-v3"
    arch = "qwen2_5_vl"
    quantize_4bit = True
    approx_bytes = 7_500_000_000
    prompt = "ارجو استخراج النص كاملاً من هذه الصورة من البداية الى النهاية بدون اي اختصار"
    extra_generation = {"repetition_penalty": 1.1}
    efforts = {
        "fast": (1024 * 28 * 28, 768),
        "balanced": (1536 * 28 * 28, 1280),
        "quality": (2048 * 28 * 28, 2048),
    }
