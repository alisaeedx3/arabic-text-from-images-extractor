"""API smoke test — runs without the ML libraries (they load lazily per job).

Exercises the upload path (images + PDF page expansion), the limits API, and
the history-delete authorization rules. OCR jobs themselves error out in this
environment (no torch); that's expected and not asserted on.
"""
import io
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient
from PIL import Image

from backend import config
from backend.app import app


def make_png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (300, 120), "white").save(buf, "PNG")
    return buf.getvalue()


def make_pdf(pages: int) -> bytes:
    imgs = [Image.new("RGB", (612, 792), "white") for _ in range(pages)]
    buf = io.BytesIO()
    imgs[0].save(buf, "PDF", save_all=True, append_images=imgs[1:])
    return buf.getvalue()


def submit(client, files, headers, model="easyocr"):
    return client.post(
        "/api/jobs",
        files=[("files", f) for f in files],
        data={"model": model, "effort": "fast"},
        headers=headers,
    )


def main():
    a = {"X-Client-Id": "smoke-client-a"}
    b = {"X-Client-Id": "smoke-client-b"}

    with TestClient(app) as client:
        r = client.get("/api/health")
        assert r.status_code == 200 and r.json()["ok"], r.text
        assert r.json()["db"] in ("sqlite", "mssql")

        r = client.get("/api/models")
        assert r.status_code == 200, r.text
        data = r.json()
        assert {m["id"] for m in data["models"]} >= {"qari", "handwritten", "easyocr"}
        assert data["limits"]["max_files"] == config.MAX_FILES_PER_JOB

        # Image + 2-page PDF expand to 3 job images
        r = submit(client, [
            ("scan.png", make_png(), "image/png"),
            ("book.pdf", make_pdf(2), "application/pdf"),
        ], a)
        assert r.status_code == 200, r.text
        job = r.json()
        assert job["image_count"] == 3, job
        assert any("page 2" in im["original"] for im in job["images"]), job
        job_dir = config.UPLOAD_DIR / job["id"]
        assert job_dir.is_dir() and list(job_dir.glob("*.png"))

        # Stored files and thumbnails are served
        for im in job["images"]:
            for name in (im["stored"], im["thumb"]):
                assert client.get(f"/files/{job['id']}/{name}").status_code == 200

        # Unknown model / non-image / too many PDF pages are rejected cleanly
        assert submit(client, [("x.png", make_png(), "image/png")], a, model="nope").status_code == 400
        assert submit(client, [("x.txt", b"hello", "text/plain")], a).status_code == 400
        r = submit(client, [("big.pdf", make_pdf(config.MAX_FILES_PER_JOB + 1), "application/pdf")], a)
        assert r.status_code == 400 and "pages" in r.json()["detail"], r.text

        # Wait until the worker is done with the job (locally it actually runs
        # EasyOCR; in CI it errors instantly on the missing import) so deleting
        # its files below can't race an open file handle.
        deadline = time.time() + 180
        while time.time() < deadline:
            status = client.get(f"/api/jobs/{job['id']}").json()["status"]
            if status in ("done", "error", "cancelled"):
                break
            time.sleep(0.5)
        else:
            raise AssertionError("job never reached a terminal state")

        # History delete: another client must NOT be able to remove the files
        r = client.request("DELETE", f"/api/history/{job['id']}", headers=b)
        assert r.status_code == 200
        assert job_dir.is_dir(), "files were deleted by a non-owner!"

        # ...but the owner can
        r = client.request("DELETE", f"/api/history/{job['id']}", headers=a)
        assert r.status_code == 200
        assert not job_dir.exists(), "owner delete did not remove files"

    print("smoke test OK")


if __name__ == "__main__":
    main()
