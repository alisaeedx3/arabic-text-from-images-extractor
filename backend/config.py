import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
DATA_DIR = BASE_DIR / "data"
UPLOAD_DIR = DATA_DIR / "uploads"
SQLITE_PATH = DATA_DIR / "history.db"

# Secrets and machine-specific settings live in <project>/.env (gitignored).
# Copy .env.example to .env and fill it in.
try:
    from dotenv import load_dotenv
    load_dotenv(BASE_DIR / ".env")
except ImportError:
    pass

# 41720: deliberately uncommon (not a well-known service port, below the
# Windows ephemeral range 49152+) so it won't collide with anything.
HOST = os.environ.get("OCR_HOST", "0.0.0.0")
PORT = int(os.environ.get("OCR_PORT", "41720"))

# SQL Server history storage. If OCR_MSSQL_PASSWORD is not set, the app skips
# SQL Server entirely and uses SQLite (data/history.db) — no config required.
MSSQL_SERVER = os.environ.get("OCR_MSSQL_SERVER", r".\SQLEXPRESS")
MSSQL_DATABASE = os.environ.get("OCR_MSSQL_DATABASE", "ArabicOCR")
MSSQL_USER = os.environ.get("OCR_MSSQL_USER", "sa")
MSSQL_PASSWORD = os.environ.get("OCR_MSSQL_PASSWORD", "")
MSSQL_DRIVER = os.environ.get("OCR_MSSQL_DRIVER", "ODBC Driver 18 for SQL Server")

# Upload limits — any image format Pillow can decode is accepted
# (JPEG/JFIF, PNG, WEBP, HEIC/HEIF, AVIF, BMP, TIFF, GIF, ICO, …).
MAX_FILES_PER_JOB = 10
MAX_FILE_MB = 15

HISTORY_LIMIT = 50
THUMB_MAX_PX = 320

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
