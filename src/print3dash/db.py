"""SQLite storage: printers, a copy of each printer's job history, optional recorded samples, settings and sessions."""
from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS printers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, address TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#FF7A2F',
  record INTEGER NOT NULL DEFAULT 0, import_done INTEGER NOT NULL DEFAULT 0, created REAL
);
CREATE TABLE IF NOT EXISTS jobs (
  printer_id INTEGER NOT NULL, job_id TEXT NOT NULL,
  filename TEXT, status TEXT,
  start_time REAL, end_time REAL,
  print_duration REAL, total_duration REAL,
  filament_used_mm REAL,
  est_weight_g REAL, est_length_mm REAL, est_time_s REAL,
  filament_type TEXT, filament_name TEXT,
  layer_height REAL, nozzle REAL, slicer TEXT, slicer_version TEXT,
  thumb TEXT, size INTEGER, updated REAL,
  PRIMARY KEY (printer_id, job_id)
);
CREATE INDEX IF NOT EXISTS jobs_start ON jobs(start_time);
CREATE TABLE IF NOT EXISTS samples (
  printer_id INTEGER NOT NULL DEFAULT 1, job_id TEXT NOT NULL, t REAL NOT NULL,
  nozzle REAL, nozzle_target REAL, bed REAL, bed_target REAL, chamber REAL,
  layer INTEGER, filament_mm REAL, speed REAL
);
CREATE INDEX IF NOT EXISTS samples_job ON samples(printer_id, job_id, t);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, username TEXT NOT NULL, created REAL, expires REAL NOT NULL);
"""

JOB_COLUMNS = ("job_id, filename, status, start_time, end_time, print_duration, total_duration, filament_used_mm, "
               "est_weight_g, est_length_mm, est_time_s, filament_type, filament_name, layer_height, nozzle, slicer, "
               "slicer_version, thumb, size, updated")

DEFAULT_SETTINGS = {"record_interval": "5", "price_per_kg": "20", "currency": "$"}
PRINTER_COLORS = ["#FF7A2F", "#12B5A2", "#4361EE", "#C94DAB", "#E5A50A", "#7A8699"]


def _num(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def job_from_history(item: dict) -> dict:
    """Flatten one entry of Moonraker's /server/history/list into a row."""
    meta = item.get("metadata") or {}
    thumbs = meta.get("thumbnails") or []
    thumb = None
    if thumbs:
        best = max(thumbs, key=lambda t: (t.get("width") or 0))
        thumb = best.get("relative_path")
    ftype = str(meta.get("filament_type") or "").split(";")[0].strip() or None
    fname = str(meta.get("filament_name") or "").split(";")[0].strip() or None
    return {
        "job_id": str(item.get("job_id")),
        "filename": item.get("filename") or "",
        "status": item.get("status") or "",
        "start_time": _num(item.get("start_time")),
        "end_time": _num(item.get("end_time")),
        "print_duration": _num(item.get("print_duration")) or 0.0,
        "total_duration": _num(item.get("total_duration")) or 0.0,
        "filament_used_mm": _num(item.get("filament_used")) or 0.0,
        "est_weight_g": _num(meta.get("filament_weight_total")),
        "est_length_mm": _num(meta.get("filament_total")),
        "est_time_s": _num(meta.get("estimated_time")),
        "filament_type": ftype,
        "filament_name": fname,
        "layer_height": _num(meta.get("layer_height")),
        "nozzle": _num(meta.get("nozzle_diameter")),
        "slicer": meta.get("slicer"),
        "slicer_version": meta.get("slicer_version"),
        "thumb": thumb,
        "size": meta.get("size"),
    }


class Database:
    def __init__(self, path: Path | str):
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.lock = threading.Lock()
        with self.lock:
            if str(path) != ":memory:":
                self.conn.execute("PRAGMA journal_mode=WAL")
            self._migrate_v1()
            self.conn.executescript(SCHEMA)
            for k, v in DEFAULT_SETTINGS.items():
                self.conn.execute("INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)", (k, v))
            self.conn.commit()

    # ---- upgrade from the single-printer layout (jobs without printer_id)
    def _migrate_v1(self) -> None:
        c = self.conn
        cols = [r["name"] for r in c.execute("PRAGMA table_info(jobs)")]
        if not cols or "printer_id" in cols:
            return
        row = c.execute("SELECT value FROM settings WHERE key='record'").fetchone() \
            if c.execute("SELECT name FROM sqlite_master WHERE name='settings'").fetchone() else None
        record = 1 if row and row["value"] == "1" else 0
        c.execute("ALTER TABLE jobs RENAME TO jobs_v1")
        c.execute("DROP INDEX IF EXISTS jobs_start")   # the old index would otherwise keep its name
        if c.execute("SELECT name FROM sqlite_master WHERE name='samples'").fetchone():
            if "printer_id" not in [r["name"] for r in c.execute("PRAGMA table_info(samples)")]:
                c.execute("ALTER TABLE samples ADD COLUMN printer_id INTEGER NOT NULL DEFAULT 1")
            c.execute("DROP INDEX IF EXISTS samples_job")
        c.executescript(SCHEMA)  # creates the printers table, the new jobs table and the indexes
        # the address is filled in from PRINT3DASH_PRINTER (or edited by the user) when the app starts
        c.execute("INSERT INTO printers(id, name, address, color, record, import_done, created) VALUES (1, 'Printer', '', ?, ?, 1, ?)",
                  (PRINTER_COLORS[0], record, time.time()))
        c.execute(f"INSERT INTO jobs (printer_id, {JOB_COLUMNS}) SELECT 1, {JOB_COLUMNS} FROM jobs_v1")
        c.execute("DROP TABLE jobs_v1")
        c.execute("DELETE FROM settings WHERE key='record'")
        c.commit()

    # ---- printers
    def printers(self) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.conn.execute("SELECT * FROM printers ORDER BY id")]

    def printer(self, printer_id: int) -> dict | None:
        with self.lock:
            row = self.conn.execute("SELECT * FROM printers WHERE id=?", (printer_id,)).fetchone()
            return dict(row) if row else None

    def add_printer(self, name: str, address: str, color: str | None = None, record: bool = False) -> int:
        with self.lock:
            n = self.conn.execute("SELECT COUNT(*) FROM printers").fetchone()[0]
            color = color or PRINTER_COLORS[n % len(PRINTER_COLORS)]
            cur = self.conn.execute(
                "INSERT INTO printers(name, address, color, record, import_done, created) VALUES (?, ?, ?, ?, 0, ?)",
                (name, address, color, 1 if record else 0, time.time()))
            self.conn.commit()
            return int(cur.lastrowid)

    def update_printer(self, printer_id: int, **fields: Any) -> None:
        allowed = {"name", "address", "color", "record", "import_done"}
        fields = {k: (int(v) if k in ("record", "import_done") else v) for k, v in fields.items() if k in allowed}
        if not fields:
            return
        sets = ", ".join(f"{k}=?" for k in fields)
        with self.lock:
            self.conn.execute(f"UPDATE printers SET {sets} WHERE id=?", (*fields.values(), printer_id))
            self.conn.commit()

    def delete_printer(self, printer_id: int) -> None:
        with self.lock:
            for table in ("samples", "jobs"):
                self.conn.execute(f"DELETE FROM {table} WHERE printer_id=?", (printer_id,))
            self.conn.execute("DELETE FROM printers WHERE id=?", (printer_id,))
            self.conn.commit()

    # ---- jobs
    def upsert_jobs(self, printer_id: int, rows: list[dict]) -> None:
        now = time.time()
        with self.lock:
            for r in rows:
                r = {**r, "updated": now, "printer_id": printer_id}
                cols = ", ".join(r.keys())
                marks = ", ".join(":" + k for k in r.keys())
                updates = ", ".join(f"{k}=excluded.{k}" for k in r.keys() if k not in ("job_id", "printer_id"))
                self.conn.execute(
                    f"INSERT INTO jobs ({cols}) VALUES ({marks}) ON CONFLICT(printer_id, job_id) DO UPDATE SET {updates}", r
                )
            self.conn.commit()

    def jobs(self, printer_id: int | None = None) -> list[dict]:
        with self.lock:
            if printer_id is None:
                cur = self.conn.execute("SELECT * FROM jobs ORDER BY start_time DESC")
            else:
                cur = self.conn.execute("SELECT * FROM jobs WHERE printer_id=? ORDER BY start_time DESC", (printer_id,))
            return [dict(r) for r in cur]

    def job(self, printer_id: int, job_id: str) -> dict | None:
        with self.lock:
            row = self.conn.execute("SELECT * FROM jobs WHERE printer_id=? AND job_id=?", (printer_id, job_id)).fetchone()
            return dict(row) if row else None

    def running_job_id(self, printer_id: int) -> str | None:
        with self.lock:
            row = self.conn.execute(
                "SELECT job_id FROM jobs WHERE printer_id=? AND status='in_progress' ORDER BY start_time DESC LIMIT 1", (printer_id,)
            ).fetchone()
            return row["job_id"] if row else None

    def job_count(self, printer_id: int | None = None) -> int:
        with self.lock:
            if printer_id is None:
                return self.conn.execute("SELECT COUNT(*) FROM jobs").fetchone()[0]
            return self.conn.execute("SELECT COUNT(*) FROM jobs WHERE printer_id=?", (printer_id,)).fetchone()[0]

    # ---- samples
    def add_sample(self, printer_id: int, job_id: str, s: dict) -> None:
        with self.lock:
            self.conn.execute(
                "INSERT INTO samples (printer_id, job_id, t, nozzle, nozzle_target, bed, bed_target, chamber, layer, filament_mm, speed)"
                " VALUES (:printer_id, :job_id, :t, :nozzle, :nozzle_target, :bed, :bed_target, :chamber, :layer, :filament_mm, :speed)",
                {"printer_id": printer_id, "job_id": job_id, **s},
            )
            self.conn.commit()

    def samples(self, printer_id: int, job_id: str) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.conn.execute(
                "SELECT * FROM samples WHERE printer_id=? AND job_id=? ORDER BY t", (printer_id, job_id))]

    def sample_job_keys(self) -> set[tuple[int, str]]:
        with self.lock:
            return {(r[0], r[1]) for r in self.conn.execute("SELECT DISTINCT printer_id, job_id FROM samples")}

    # ---- settings
    def settings(self) -> dict[str, str]:
        with self.lock:
            return {r["key"]: r["value"] for r in self.conn.execute("SELECT key, value FROM settings")}

    def get_setting(self, key: str, default: str | None = None) -> str | None:
        with self.lock:
            row = self.conn.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
            return row["value"] if row else default

    def set_setting(self, key: str, value: str) -> None:
        with self.lock:
            self.conn.execute(
                "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (key, value),
            )
            self.conn.commit()

    # ---- sessions
    def add_session(self, token_hash: str, username: str, created: float, expires: float) -> None:
        with self.lock:
            self.conn.execute("INSERT INTO sessions(token_hash, username, created, expires) VALUES (?, ?, ?, ?)",
                              (token_hash, username, created, expires))
            self.conn.commit()

    def get_session(self, token_hash: str) -> dict | None:
        with self.lock:
            row = self.conn.execute("SELECT * FROM sessions WHERE token_hash=?", (token_hash,)).fetchone()
            return dict(row) if row else None

    def delete_session(self, token_hash: str) -> None:
        with self.lock:
            self.conn.execute("DELETE FROM sessions WHERE token_hash=?", (token_hash,))
            self.conn.commit()

    def delete_sessions(self, keep: str | None = None) -> None:
        with self.lock:
            if keep:
                self.conn.execute("DELETE FROM sessions WHERE token_hash<>?", (keep,))
            else:
                self.conn.execute("DELETE FROM sessions")
            self.conn.commit()

    def purge_sessions(self, now: float) -> None:
        with self.lock:
            self.conn.execute("DELETE FROM sessions WHERE expires<?", (now,))
            self.conn.commit()
