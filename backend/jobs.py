"""In-process job queue: one worker thread runs OCR jobs sequentially (GPU-bound),
keeps live progress in memory, and persists results to the history database.
"""
import logging
import queue
import threading
import time
import uuid
from dataclasses import dataclass, field

from PIL import Image, ImageOps

from . import db, ocr

log = logging.getLogger("ocr.jobs")


@dataclass
class Job:
    id: str
    client_id: str
    model: str
    effort: str
    images: list[dict]                    # {original, stored, thumb, path}
    status: str = "queued"                # queued | running | done | error | cancelled
    stage: str = "Waiting in queue…"
    stage_progress: float | None = None   # progress of current stage (downloads), 0..1
    progress: float = 0.0                 # overall progress across images, 0..1
    image_index: int = 0
    partial_text: str = ""
    results: list[str | None] = field(default_factory=list)
    error: str | None = None
    created: float = field(default_factory=time.time)
    started: float | None = None
    finished: float | None = None
    cancel_requested: bool = False

    def to_dict(self, queue_position: int | None = None) -> dict:
        return {
            "id": self.id,
            "model": self.model,
            "effort": self.effort,
            "status": self.status,
            "stage": self.stage,
            "stage_progress": self.stage_progress,
            "progress": round(self.progress, 4),
            "image_index": self.image_index,
            "image_count": len(self.images),
            "partial_text": self.partial_text if self.status == "running" else "",
            "results": self.results,
            "error": self.error,
            "queue_position": queue_position,
            "images": [
                {"original": im["original"], "stored": im["stored"], "thumb": im.get("thumb")}
                for im in self.images
            ],
            "duration_ms": int(((self.finished or time.time()) - self.started) * 1000)
            if self.started else None,
        }


class JobManager:
    def __init__(self):
        self.jobs: dict[str, Job] = {}
        self.queue: "queue.Queue[str]" = queue.Queue()
        self._lock = threading.Lock()
        self._worker = threading.Thread(target=self._run, daemon=True, name="ocr-worker")
        self._worker.start()

    # -- public API ---------------------------------------------------------

    # Finished jobs stay in memory this long so clients can fetch final results;
    # after that they live only in the history database.
    KEEP_FINISHED_S = 3600

    def submit(self, client_id: str, model: str, effort: str, images: list[dict],
               job_id: str | None = None) -> Job:
        job = Job(id=job_id or str(uuid.uuid4()), client_id=client_id, model=model,
                  effort=effort, images=images, results=[None] * len(images))
        with self._lock:
            cutoff = time.time() - self.KEEP_FINISHED_S
            for jid in [jid for jid, j in self.jobs.items()
                        if j.finished and j.finished < cutoff]:
                del self.jobs[jid]
            self.jobs[job.id] = job
        db.insert_job(job.id, client_id, model, effort, images)
        self.queue.put(job.id)
        return job

    def get(self, job_id: str) -> Job | None:
        return self.jobs.get(job_id)

    def queue_position(self, job: Job) -> int | None:
        if job.status != "queued":
            return None
        with self._lock:
            ahead = [j for j in self.jobs.values()
                     if j.status == "queued" and j.created < job.created]
        return len(ahead)

    def cancel(self, job_id: str, client_id: str) -> bool:
        job = self.jobs.get(job_id)
        if not job or job.client_id != client_id:
            return False
        job.cancel_requested = True
        if job.status == "queued":
            job.status = "cancelled"
            job.stage = "Cancelled"
            db.update_job_status(job.id, "cancelled")
        return True

    # -- worker -------------------------------------------------------------

    def _run(self):
        while True:
            job_id = self.queue.get()
            job = self.jobs.get(job_id)
            if job is None or job.status != "queued":
                continue
            try:
                self._process(job)
            except Exception as e:
                log.exception("job %s failed", job.id)
                job.status = "error"
                job.error = f"{type(e).__name__}: {e}"
                job.stage = "Failed"
                job.finished = time.time()
                db.update_job_status(job.id, "error", job.error, self._dur(job))

    def _process(self, job: Job):
        job.status = "running"
        job.started = time.time()
        db.update_job_status(job.id, "running")

        def stage_cb(text, frac, partial):
            if text is not None:
                job.stage = text
            job.stage_progress = frac
            if partial is not None:
                job.partial_text = partial

        job.stage = "Preparing model…"
        model = ocr.get_ready_model(job.model, stage_cb)

        n = len(job.images)
        for i, img_meta in enumerate(job.images):
            if job.cancel_requested:
                break
            job.image_index = i
            job.partial_text = ""
            job.stage = f"Reading image {i + 1} of {n}…"
            job.stage_progress = None
            job.progress = i / n

            # exif_transpose: phone photos are often stored rotated with an
            # EXIF orientation tag; OCR models need the upright pixels.
            image = ImageOps.exif_transpose(Image.open(img_meta["path"]))

            def img_cb(text, frac, partial, _i=i):
                if text is not None:
                    job.stage = text
                if frac is not None:
                    job.stage_progress = frac
                    job.progress = (_i + frac) / n
                if partial is not None:
                    job.partial_text = partial

            text = model.extract(image, job.effort, img_cb,
                                 cancel_check=lambda: job.cancel_requested)
            job.results[i] = text
            job.progress = (i + 1) / n
            db.save_image_text(job.id, i, text)

        job.finished = time.time()
        if job.cancel_requested:
            job.status = "cancelled"
            job.stage = "Cancelled"
            db.update_job_status(job.id, "cancelled", None, self._dur(job))
        else:
            job.status = "done"
            job.stage = "Done"
            job.progress = 1.0
            job.partial_text = ""
            db.update_job_status(job.id, "done", None, self._dur(job))

    @staticmethod
    def _dur(job: Job) -> int:
        return int((job.finished - job.started) * 1000) if job.started else 0


manager: JobManager | None = None


def start():
    global manager
    manager = JobManager()
