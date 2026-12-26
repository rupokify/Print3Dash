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
CREATE TABLE IF NOT EXISTS spools (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand TEXT NOT NULL DEFAULT '', product TEXT NOT NULL DEFAULT '', material TEXT NOT NULL DEFAULT 'PLA',
  color_name TEXT NOT NULL DEFAULT '', color_hex TEXT NOT NULL DEFAULT '#8A93A0',
  diameter REAL NOT NULL DEFAULT 1.75, net_g REAL NOT NULL DEFAULT 1000, empty_g REAL NOT NULL DEFAULT 200,
  price REAL, bought REAL, start_g REAL NOT NULL DEFAULT 1000, notes TEXT NOT NULL DEFAULT '',
  created REAL NOT NULL, archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS spool_loads (
  id INTEGER PRIMARY KEY AUTOINCREMENT, spool_id INTEGER NOT NULL, printer_id INTEGER NOT NULL,
  loaded REAL NOT NULL, unloaded REAL
);
CREATE INDEX IF NOT EXISTS spool_loads_printer ON spool_loads(printer_id, loaded);
CREATE TABLE IF NOT EXISTS spool_adjust (
  id INTEGER PRIMARY KEY AUTOINCREMENT, spool_id INTEGER NOT NULL, ts REAL NOT NULL, delta_g REAL NOT NULL,
  kind TEXT NOT NULL, scale_g REAL, note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS spool_adjust_spool ON spool_adjust(spool_id, ts);
CREATE TABLE IF NOT EXISTS job_spool (printer_id INTEGER NOT NULL, job_id TEXT NOT NULL, spool_id INTEGER, PRIMARY KEY (printer_id, job_id));
CREATE TABLE IF NOT EXISTS sm_loads (
  id INTEGER PRIMARY KEY AUTOINCREMENT, spool_id INTEGER NOT NULL, printer_id INTEGER NOT NULL,
  loaded REAL NOT NULL, unloaded REAL, prev_location TEXT
);
CREATE INDEX IF NOT EXISTS sm_loads_printer ON sm_loads(printer_id, loaded);
CREATE TABLE IF NOT EXISTS sm_job_spool (printer_id INTEGER NOT NULL, job_id TEXT NOT NULL, spool_id INTEGER, PRIMARY KEY (printer_id, job_id));
CREATE TABLE IF NOT EXISTS sm_reported (
  printer_id INTEGER NOT NULL, job_id TEXT NOT NULL, spool_id INTEGER NOT NULL, grams REAL NOT NULL, ts REAL NOT NULL,
  by_moonraker INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (printer_id, job_id)
);
CREATE TABLE IF NOT EXISTS sm_copy (builtin_id INTEGER PRIMARY KEY, sm_id INTEGER NOT NULL);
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
            for table in ("samples", "jobs", "spool_loads", "job_spool", "sm_loads", "sm_job_spool", "sm_reported"):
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

    # ---- spools (kept in this app's own database; nothing here ever reaches a printer)
    SPOOL_FIELDS = ("brand", "product", "material", "color_name", "color_hex", "diameter", "net_g", "empty_g", "price", "bought", "start_g", "notes", "archived")

    def spools(self) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.conn.execute("SELECT * FROM spools ORDER BY id")]

    def spool(self, spool_id: int) -> dict | None:
        with self.lock:
            row = self.conn.execute("SELECT * FROM spools WHERE id=?", (spool_id,)).fetchone()
            return dict(row) if row else None

    def add_spool(self, fields: dict) -> int:
        cols = [k for k in self.SPOOL_FIELDS if k in fields]
        with self.lock:
            cur = self.conn.execute(
                f"INSERT INTO spools ({', '.join(cols + ['created'])}) VALUES ({', '.join('?' * (len(cols) + 1))})",
                (*[fields[k] for k in cols], time.time()))
            self.conn.commit()
            return int(cur.lastrowid)

    def update_spool(self, spool_id: int, **fields: Any) -> None:
        fields = {k: v for k, v in fields.items() if k in self.SPOOL_FIELDS}
        if not fields:
            return
        with self.lock:
            self.conn.execute(f"UPDATE spools SET {', '.join(f'{k}=?' for k in fields)} WHERE id=?", (*fields.values(), spool_id))
            self.conn.commit()

    def delete_spool(self, spool_id: int) -> None:
        with self.lock:
            for table in ("spool_loads", "spool_adjust"):
                self.conn.execute(f"DELETE FROM {table} WHERE spool_id=?", (spool_id,))
            self.conn.execute("DELETE FROM job_spool WHERE spool_id=?", (spool_id,))
            self.conn.execute("DELETE FROM spools WHERE id=?", (spool_id,))
            self.conn.commit()

    def spool_loads(self) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.conn.execute("SELECT * FROM spool_loads ORDER BY loaded")]

    def load_spool(self, spool_id: int, printer_id: int, now: float) -> None:
        """Put a spool on a printer: whatever was on that printer, and wherever this spool was, is unloaded first."""
        with self.lock:
            self.conn.execute("UPDATE spool_loads SET unloaded=? WHERE unloaded IS NULL AND (printer_id=? OR spool_id=?)", (now, printer_id, spool_id))
            self.conn.execute("INSERT INTO spool_loads(spool_id, printer_id, loaded) VALUES (?, ?, ?)", (spool_id, printer_id, now))
            self.conn.commit()

    def unload_spool(self, spool_id: int, now: float) -> None:
        with self.lock:
            self.conn.execute("UPDATE spool_loads SET unloaded=? WHERE unloaded IS NULL AND spool_id=?", (now, spool_id))
            self.conn.commit()

    def spool_adjusts(self) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.conn.execute("SELECT * FROM spool_adjust ORDER BY ts, id")]

    def add_adjust(self, spool_id: int, ts: float, delta_g: float, kind: str, scale_g: float | None = None, note: str = "") -> None:
        with self.lock:
            self.conn.execute("INSERT INTO spool_adjust(spool_id, ts, delta_g, kind, scale_g, note) VALUES (?, ?, ?, ?, ?, ?)",
                              (spool_id, ts, delta_g, kind, scale_g, note))
            self.conn.commit()

    def job_spools(self) -> dict[tuple[int, str], int | None]:
        with self.lock:
            return {(r["printer_id"], r["job_id"]): r["spool_id"] for r in self.conn.execute("SELECT * FROM job_spool")}

    def set_job_spool(self, printer_id: int, job_id: str, spool_id: int | None, auto: bool = False) -> None:
        with self.lock:
            if auto:
                self.conn.execute("DELETE FROM job_spool WHERE printer_id=? AND job_id=?", (printer_id, job_id))
            else:
                self.conn.execute("INSERT INTO job_spool(printer_id, job_id, spool_id) VALUES (?, ?, ?) "
                                  "ON CONFLICT(printer_id, job_id) DO UPDATE SET spool_id=excluded.spool_id", (printer_id, job_id, spool_id))
            self.conn.commit()

    # ---- Spoolman mode: the app's side of it (which spool is on which printer, which print used which, what has been sent)
    def sm_loads(self) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.conn.execute("SELECT * FROM sm_loads ORDER BY loaded")]

    def sm_load(self, spool_id: int, printer_id: int, now: float, prev_location: str | None = None) -> None:
        with self.lock:
            self.conn.execute("UPDATE sm_loads SET unloaded=? WHERE unloaded IS NULL AND (printer_id=? OR spool_id=?)", (now, printer_id, spool_id))
            self.conn.execute("INSERT INTO sm_loads(spool_id, printer_id, loaded, prev_location) VALUES (?, ?, ?, ?)", (spool_id, printer_id, now, prev_location))
            self.conn.commit()

    def sm_unload(self, spool_id: int | None = None, printer_id: int | None = None, now: float = 0.0) -> None:
        with self.lock:
            if spool_id is not None:
                self.conn.execute("UPDATE sm_loads SET unloaded=? WHERE unloaded IS NULL AND spool_id=?", (now, spool_id))
            if printer_id is not None:
                self.conn.execute("UPDATE sm_loads SET unloaded=? WHERE unloaded IS NULL AND printer_id=?", (now, printer_id))
            self.conn.commit()

    def sm_job_spools(self) -> dict[tuple[int, str], int | None]:
        with self.lock:
            return {(r["printer_id"], r["job_id"]): r["spool_id"] for r in self.conn.execute("SELECT * FROM sm_job_spool")}

    def set_sm_job_spool(self, printer_id: int, job_id: str, spool_id: int | None, auto: bool = False) -> None:
        with self.lock:
            if auto:
                self.conn.execute("DELETE FROM sm_job_spool WHERE printer_id=? AND job_id=?", (printer_id, job_id))
            else:
                self.conn.execute("INSERT INTO sm_job_spool(printer_id, job_id, spool_id) VALUES (?, ?, ?) "
                                  "ON CONFLICT(printer_id, job_id) DO UPDATE SET spool_id=excluded.spool_id", (printer_id, job_id, spool_id))
            self.conn.commit()

    def sm_reported(self) -> dict[tuple[int, str], dict]:
        with self.lock:
            return {(r["printer_id"], r["job_id"]): dict(r) for r in self.conn.execute("SELECT * FROM sm_reported")}

    def set_sm_reported(self, printer_id: int, job_id: str, spool_id: int, grams: float, ts: float, by_moonraker: bool = False) -> None:
        with self.lock:
            self.conn.execute("INSERT INTO sm_reported(printer_id, job_id, spool_id, grams, ts, by_moonraker) VALUES (?, ?, ?, ?, ?, ?) "
                              "ON CONFLICT(printer_id, job_id) DO UPDATE SET spool_id=excluded.spool_id, grams=excluded.grams, ts=excluded.ts, by_moonraker=excluded.by_moonraker",
                              (printer_id, job_id, spool_id, grams, ts, 1 if by_moonraker else 0))
            self.conn.commit()

    def del_sm_reported(self, printer_id: int, job_id: str) -> None:
        with self.lock:
            self.conn.execute("DELETE FROM sm_reported WHERE printer_id=? AND job_id=?", (printer_id, job_id))
            self.conn.commit()

    def sm_copy_map(self) -> dict[int, int]:
        with self.lock:
            return {r["builtin_id"]: r["sm_id"] for r in self.conn.execute("SELECT * FROM sm_copy")}

    def set_sm_copy(self, builtin_id: int, sm_id: int) -> None:
        with self.lock:
            self.conn.execute("INSERT INTO sm_copy(builtin_id, sm_id) VALUES (?, ?) ON CONFLICT(builtin_id) DO UPDATE SET sm_id=excluded.sm_id", (builtin_id, sm_id))
            self.conn.commit()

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
