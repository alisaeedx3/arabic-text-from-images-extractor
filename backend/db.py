"""History storage: SQL Server (primary) with transparent SQLite fallback.

Every public function opens a short-lived connection, so it is safe to call
from both the API threads and the OCR worker thread.
"""
import logging
import sqlite3
import threading
from datetime import datetime, timezone

from . import config

log = logging.getLogger("ocr.db")

BACKEND = "unknown"  # "mssql" | "sqlite"
_sqlite_lock = threading.Lock()


def _mssql_connstr(database: str) -> str:
    return (
        f"DRIVER={{{config.MSSQL_DRIVER}}};"
        f"SERVER={config.MSSQL_SERVER};"
        f"DATABASE={database};"
        f"UID={config.MSSQL_USER};"
        f"PWD={{{config.MSSQL_PASSWORD}}};"
        "TrustServerCertificate=yes;Encrypt=no;"
    )


def _mssql_connect(database: str, autocommit: bool = False):
    import pyodbc
    return pyodbc.connect(_mssql_connstr(database), autocommit=autocommit, timeout=5)


def _sqlite_connect():
    conn = sqlite3.connect(config.SQLITE_PATH, check_same_thread=False, timeout=15)
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def _conn():
    if BACKEND == "mssql":
        return _mssql_connect(config.MSSQL_DATABASE)
    return _sqlite_connect()


_SCHEMA_MSSQL = [
    """IF OBJECT_ID('dbo.Jobs') IS NULL
    CREATE TABLE dbo.Jobs (
        Id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
        ClientId NVARCHAR(64) NOT NULL,
        Model NVARCHAR(64) NOT NULL,
        Effort NVARCHAR(16) NOT NULL,
        Status NVARCHAR(16) NOT NULL,
        Error NVARCHAR(MAX) NULL,
        CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        FinishedAt DATETIME2 NULL,
        DurationMs INT NULL
    )""",
    """IF OBJECT_ID('dbo.JobImages') IS NULL
    CREATE TABLE dbo.JobImages (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        JobId UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.Jobs(Id) ON DELETE CASCADE,
        OrderIndex INT NOT NULL,
        OriginalName NVARCHAR(300) NOT NULL,
        StoredName NVARCHAR(300) NOT NULL,
        ThumbName NVARCHAR(300) NULL,
        ExtractedText NVARCHAR(MAX) NULL
    )""",
]

_SCHEMA_SQLITE = [
    """CREATE TABLE IF NOT EXISTS Jobs (
        Id TEXT PRIMARY KEY, ClientId TEXT NOT NULL, Model TEXT NOT NULL,
        Effort TEXT NOT NULL, Status TEXT NOT NULL, Error TEXT,
        CreatedAt TEXT NOT NULL, FinishedAt TEXT, DurationMs INTEGER
    )""",
    """CREATE TABLE IF NOT EXISTS JobImages (
        Id INTEGER PRIMARY KEY AUTOINCREMENT, JobId TEXT NOT NULL,
        OrderIndex INTEGER NOT NULL, OriginalName TEXT NOT NULL,
        StoredName TEXT NOT NULL, ThumbName TEXT, ExtractedText TEXT,
        FOREIGN KEY (JobId) REFERENCES Jobs(Id) ON DELETE CASCADE
    )""",
]


def init():
    """Pick a backend, make sure database + tables exist, clean up stale jobs."""
    global BACKEND
    try:
        if not config.MSSQL_PASSWORD:
            raise RuntimeError("no SQL Server credentials configured (set OCR_MSSQL_* in .env)")
        with _mssql_connect("master", autocommit=True) as conn:
            conn.execute(
                f"IF DB_ID('{config.MSSQL_DATABASE}') IS NULL CREATE DATABASE [{config.MSSQL_DATABASE}]"
            )
        with _mssql_connect(config.MSSQL_DATABASE) as conn:
            for stmt in _SCHEMA_MSSQL:
                conn.execute(stmt)
            conn.commit()
        BACKEND = "mssql"
        log.info("history storage: SQL Server (%s / %s)", config.MSSQL_SERVER, config.MSSQL_DATABASE)
    except Exception as e:
        BACKEND = "sqlite"
        log.warning("SQL Server unavailable (%s); falling back to SQLite at %s", e, config.SQLITE_PATH)
        with _sqlite_lock, _sqlite_connect() as conn:
            for stmt in _SCHEMA_SQLITE:
                conn.execute(stmt)
            conn.commit()

    # Jobs that were queued/running when the server last stopped can never finish.
    _exec(
        "UPDATE Jobs SET Status='error', Error='Server was restarted before this job finished' "
        "WHERE Status IN ('queued','running')"
    )


def _exec(sql: str, params: tuple = ()):
    if BACKEND == "sqlite":
        with _sqlite_lock, _sqlite_connect() as conn:
            conn.execute(sql, params)
            conn.commit()
    else:
        with _mssql_connect(config.MSSQL_DATABASE) as conn:
            conn.execute(sql, params)
            conn.commit()


def _query(sql: str, params: tuple = ()) -> list[tuple]:
    if BACKEND == "sqlite":
        with _sqlite_lock, _sqlite_connect() as conn:
            return conn.execute(sql, params).fetchall()
    with _mssql_connect(config.MSSQL_DATABASE) as conn:
        return conn.execute(sql, params).fetchall()


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def insert_job(job_id: str, client_id: str, model: str, effort: str, images: list[dict]):
    try:
        _exec(
            "INSERT INTO Jobs (Id, ClientId, Model, Effort, Status, CreatedAt) VALUES (?,?,?,?,?,?)",
            (job_id, client_id, model, effort, "queued", _now()),
        )
        for i, img in enumerate(images):
            _exec(
                "INSERT INTO JobImages (JobId, OrderIndex, OriginalName, StoredName, ThumbName) "
                "VALUES (?,?,?,?,?)",
                (job_id, i, img["original"], img["stored"], img.get("thumb")),
            )
    except Exception:
        log.exception("insert_job failed for %s", job_id)


def update_job_status(job_id: str, status: str, error: str | None = None,
                      duration_ms: int | None = None):
    try:
        if status in ("done", "error", "cancelled"):
            _exec(
                "UPDATE Jobs SET Status=?, Error=?, FinishedAt=?, DurationMs=? WHERE Id=?",
                (status, error, _now(), duration_ms, job_id),
            )
        else:
            _exec("UPDATE Jobs SET Status=? WHERE Id=?", (status, job_id))
    except Exception:
        log.exception("update_job_status failed for %s", job_id)


def save_image_text(job_id: str, order_index: int, text: str):
    try:
        _exec(
            "UPDATE JobImages SET ExtractedText=? WHERE JobId=? AND OrderIndex=?",
            (text, job_id, order_index),
        )
    except Exception:
        log.exception("save_image_text failed for %s[%d]", job_id, order_index)


def fetch_history(client_id: str, limit: int = config.HISTORY_LIMIT) -> list[dict]:
    top = int(limit)
    if BACKEND == "mssql":
        rows = _query(
            f"SELECT TOP {top} CAST(Id AS NVARCHAR(36)), Model, Effort, Status, Error, "
            "CONVERT(NVARCHAR(19), CreatedAt, 120), DurationMs "
            "FROM Jobs WHERE ClientId=? ORDER BY CreatedAt DESC",
            (client_id,),
        )
    else:
        rows = _query(
            "SELECT Id, Model, Effort, Status, Error, CreatedAt, DurationMs "
            f"FROM Jobs WHERE ClientId=? ORDER BY CreatedAt DESC LIMIT {top}",
            (client_id,),
        )
    jobs = []
    for r in rows:
        job_id = str(r[0]).lower()
        imgs = _query(
            "SELECT OrderIndex, OriginalName, StoredName, ThumbName, ExtractedText "
            "FROM JobImages WHERE JobId=? ORDER BY OrderIndex",
            (job_id,),
        )
        jobs.append({
            "id": job_id, "model": r[1], "effort": r[2], "status": r[3], "error": r[4],
            "created_at": str(r[5]), "duration_ms": r[6],
            "images": [
                {"index": i[0], "original": i[1], "stored": i[2], "thumb": i[3], "text": i[4]}
                for i in imgs
            ],
        })
    return jobs


def delete_job(client_id: str, job_id: str) -> list[str] | None:
    """Delete a job owned by client_id; returns stored file names to remove from disk,
    or None when the job doesn't exist / belongs to another client (nothing deleted)."""
    owner = _query("SELECT ClientId FROM Jobs WHERE Id=?", (job_id,))
    if not owner or str(owner[0][0]) != client_id:
        return None
    files = [
        name for row in _query(
            "SELECT StoredName, ThumbName FROM JobImages WHERE JobId=?", (job_id,)
        ) for name in row if name
    ]
    _exec("DELETE FROM JobImages WHERE JobId=?", (job_id,))
    _exec("DELETE FROM Jobs WHERE Id=?", (job_id,))
    return files
