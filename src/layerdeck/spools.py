"""Spool inventory: how much filament is left on each spool.

Everything here is this app's own bookkeeping. Nothing is ever sent to a printer.

How the number is worked out
    left = what the spool started with
         - the grams of every print that ended while the spool was loaded on that printer
         + any corrections (weighing the spool on a scale)

A print counts toward the spool that was loaded on its printer when the print ended (or, for a print still running,
right now). A print can be moved to another spool, or to no spool, by hand; that choice always wins.
Prints that ended before a spool was loaded are never counted, so an old spool is not drained by history it never printed.
"""
from __future__ import annotations

import re
import time
from collections import defaultdict
from datetime import datetime
from typing import Any, Callable

from .analytics import actual_grams, clean_name, material

LOW_G = 150.0     # "running low" under this many grams
CRITICAL_G = 50.0  # "almost empty"
HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")


class SpoolError(ValueError):
    """Something the user typed is not usable."""


class ManagedElsewhere(SpoolError):
    """The action belongs to the other place spools live (Spoolman), so it is not offered here."""


# ------------------------------------------------------------------ small helpers
def job_end(job: dict, now: float) -> float:
    if job.get("status") == "in_progress":
        return now
    if job.get("end_time"):
        return float(job["end_time"])
    start = job.get("start_time")
    if start:
        return float(start) + float(job.get("total_duration") or job.get("print_duration") or 0)
    return now


def auto_spool(job: dict, loads: list[dict], now: float) -> int | None:
    """The spool that was on the printer when the job ended."""
    end = job_end(job, now)
    for ld in loads:
        if ld["loaded"] <= end and (ld["unloaded"] is None or end < ld["unloaded"]):
            return int(ld["spool_id"])
    return None


def tone(left: float, used_up: bool = False) -> str:
    if used_up or left <= 0:
        return "out"
    if left < CRITICAL_G:
        return "crit"
    if left < LOW_G:
        return "low"
    return "ok"


def parse_when(value: Any) -> float | None:
    """A day typed in the form (YYYY-MM-DD) or a timestamp."""
    if value in (None, ""):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").replace(hour=12).timestamp()
    except ValueError:
        raise SpoolError("The purchase date must look like 2026-12-22")


def _number(body: dict, key: str, lo: float, hi: float, label: str, default: float | None = None) -> float | None:
    raw = body.get(key, default)
    if raw in (None, ""):
        return default
    try:
        v = float(raw)
    except (TypeError, ValueError):
        raise SpoolError(f"{label} must be a number")
    if not (lo <= v <= hi):
        raise SpoolError(f"{label} must be between {lo:g} and {hi:g}")
    return v


def clean_fields(body: dict, partial: bool = False) -> dict:
    """Validate what the form sent. With partial=True only the keys that were given are checked (edits)."""
    out: dict[str, Any] = {}
    has = (lambda k: k in body) if partial else (lambda k: True)
    for key, cap in (("brand", 60), ("product", 60), ("color_name", 40)):
        if has(key):
            out[key] = str(body.get(key) or "").strip()[:cap]
    if has("material"):
        mat = str(body.get("material") or "PLA").strip().upper()[:12] or "PLA"
        out["material"] = mat
    if has("color_hex"):
        hx = str(body.get("color_hex") or "#8A93A0").strip()
        if not HEX.match(hx):
            raise SpoolError("The colour must look like #F2711C")
        out["color_hex"] = hx.upper()
    if has("diameter"):
        out["diameter"] = _number(body, "diameter", 1.0, 4.0, "Filament size", 1.75)
    if has("net_g"):
        out["net_g"] = _number(body, "net_g", 10, 20000, "Filament on a new spool", 1000)
    if has("empty_g"):
        out["empty_g"] = _number(body, "empty_g", 0, 3000, "Empty spool weight", 200)
    if has("price"):
        out["price"] = _number(body, "price", 0, 100000, "Price", None)
    if has("bought"):
        out["bought"] = parse_when(body.get("bought"))
    if has("notes"):
        out["notes"] = str(body.get("notes") or "").strip()[:500]
    if not partial and not (out.get("brand") or out.get("product") or out.get("color_name")):
        raise SpoolError("Give the spool a brand, a product name or a colour so you can tell it apart")
    return out


# ------------------------------------------------------------------ the calculation
class Book:
    """A consistent picture of every spool at one moment, built from the database and the jobs."""

    def __init__(self, spools, loads, adjusts, overrides, jobs, printers, now, default_per_kg):
        self.now = now
        self.default_per_kg = default_per_kg
        self.printers = {p["id"]: p for p in printers}
        self.rows = {s["id"]: s for s in spools}
        self.loads = loads
        by_printer: dict[int, list[dict]] = defaultdict(list)
        for ld in loads:
            by_printer[ld["printer_id"]].append(ld)
        self.entries: dict[int, list[dict]] = {s["id"]: [] for s in spools}
        self.adjusts: dict[int, list[dict]] = defaultdict(list)
        for a in adjusts:
            self.adjusts[a["spool_id"]].append(a)
        self.by_job: dict[tuple[int, str], int | None] = {}
        self.manual: set[tuple[int, str]] = set()
        for j in jobs:
            key = (j["printer_id"], str(j["job_id"]))
            if key in overrides:
                sid, manual = overrides[key], True
                self.manual.add(key)
            else:
                sid, manual = auto_spool(j, by_printer.get(j["printer_id"], []), now), False
            if sid not in self.entries:
                sid = None
            self.by_job[key] = sid
            if sid is not None:
                self.entries[sid].append({"job": j, "grams": actual_grams(j), "end": job_end(j, now), "manual": manual})
        for lst in self.entries.values():
            lst.sort(key=lambda e: e["end"])
        self.current: dict[int, dict] = {}          # spool id -> its open load
        self.on_printer: dict[int, int] = {}        # printer id -> spool id
        for ld in loads:
            if ld["unloaded"] is None and ld["spool_id"] in self.rows:
                self.current[ld["spool_id"]] = ld
                self.on_printer[ld["printer_id"]] = ld["spool_id"]

    # -- numbers
    def used(self, sid: int) -> float:
        return sum(e["grams"] for e in self.entries.get(sid, []))

    def adjust_total(self, sid: int) -> float:
        return sum(a["delta_g"] for a in self.adjusts.get(sid, []))

    def left(self, sid: int) -> float:
        s = self.rows[sid]
        return s["start_g"] - self.used(sid) + self.adjust_total(sid)

    def per_g(self, sid: int | None) -> float | None:
        s = self.rows.get(sid) if sid is not None else None
        if s and s.get("price") is not None and s["net_g"] > 0:
            return s["price"] / s["net_g"]
        return None

    def per_kg(self, sid: int | None) -> float:
        g = self.per_g(sid)
        return g * 1000 if g is not None else self.default_per_kg

    # -- views
    def view(self, sid: int) -> dict:
        s = self.rows[sid]
        left = self.left(sid)
        ld = self.current.get(sid)
        pr = self.printers.get(ld["printer_id"]) if ld else None
        weighed = [a for a in self.adjusts.get(sid, []) if a["kind"] == "weigh"]
        name = " ".join(x for x in (s["brand"], s["product"]) if x) or s["color_name"] or f"Spool {sid}"
        used_up = left <= 0
        return {
            "id": sid, "name": name, "brand": s["brand"], "product": s["product"], "material": s["material"],
            "color_name": s["color_name"], "color_hex": s["color_hex"], "diameter": s["diameter"],
            "net_g": s["net_g"], "empty_g": s["empty_g"], "price": s["price"], "bought": s["bought"], "notes": s["notes"],
            "per_kg": round(self.per_kg(sid), 2) if self.per_g(sid) is not None else None,
            "start_g": s["start_g"], "used_g": round(self.used(sid), 1), "adjust_g": round(self.adjust_total(sid), 1),
            "left_g": round(max(left, 0.0), 1), "pct": round(max(left, 0.0) / s["net_g"], 4) if s["net_g"] else 0.0,
            "tone": tone(left, used_up), "used_up": used_up, "archived": bool(s["archived"]), "created": s["created"],
            "prints": len(self.entries.get(sid, [])), "last_weighed": weighed[-1]["ts"] if weighed else None,
            "printer": ({"id": pr["id"], "name": pr["name"], "color": pr["color"], "since": ld["loaded"]} if pr else None),
        }

    def brief(self, sid: int | None) -> dict | None:
        if sid is None or sid not in self.rows:
            return None
        v = self.view(sid)
        return {k: v[k] for k in ("id", "name", "material", "color_name", "color_hex", "net_g", "left_g", "pct", "tone", "used_up", "archived", "per_kg", "printer")}

    def totals(self) -> dict:
        live = [self.view(i) for i in self.rows]
        live = [v for v in live if not v["archived"]]
        have = [v for v in live if not v["used_up"]]
        by_mat: dict[str, float] = defaultdict(float)
        for v in have:
            by_mat[v["material"]] += v["left_g"]
        value = sum(v["left_g"] / v["net_g"] * v["price"] for v in have if v["price"] is not None and v["net_g"])
        loaded = [v for v in have if v["printer"]]
        without = [p for pid, p in self.printers.items() if pid not in self.on_printer]
        return {
            "left_g": round(sum(v["left_g"] for v in have), 1), "count": len(have), "value": round(value, 2),
            "low": [v["id"] for v in have if v["tone"] in ("low", "crit")], "loaded": len(loaded), "printers": len(self.printers),
            "without": [{"id": p["id"], "name": p["name"], "color": p["color"]} for p in without],
            "by_material": [{"name": k, "grams": round(g, 1)} for k, g in sorted(by_mat.items(), key=lambda kv: -kv[1])],
            "low_g": LOW_G, "critical_g": CRITICAL_G,
        }

    def prints_of(self, sid: int) -> list[dict]:
        out = []
        for e in self.entries.get(sid, []):
            j = e["job"]
            out.append({"id": str(j["job_id"]), "printer_id": j["printer_id"], "name": clean_name(j.get("filename") or ""),
                        "end": e["end"], "start": j.get("start_time"), "grams": round(e["grams"], 1), "status": j.get("status"),
                        "running": j.get("status") == "in_progress", "thumb": j.get("thumb"), "material": material(j), "manual": e["manual"]})
        return out

    def series(self, sid: int) -> list[dict]:
        """Left over time: a point for the start and one after every print and every weighing."""
        s = self.rows[sid]
        events = [(e["end"], -e["grams"], "print", clean_name(e["job"].get("filename") or "")) for e in self.entries.get(sid, [])]
        events += [(a["ts"], a["delta_g"], "weigh" if a["kind"] == "weigh" else "edit", a["note"]) for a in self.adjusts.get(sid, [])]
        events.sort(key=lambda e: e[0])
        t0 = min([s["created"]] + [e[0] for e in events])
        left = s["start_g"]
        pts = [{"t": t0, "left": round(left, 1), "kind": "start", "label": ""}]
        for t, d, kind, label in events:
            left += d
            pts.append({"t": t, "left": round(left, 1), "kind": kind, "label": label})
        return pts

    def after_job(self, sid: int, job: dict) -> float:
        """What was left on the spool once this job had finished."""
        end = job_end(job, self.now)
        s = self.rows[sid]
        used = sum(e["grams"] for e in self.entries.get(sid, []) if e["end"] <= end)
        adj = sum(a["delta_g"] for a in self.adjusts.get(sid, []) if a["ts"] <= end)
        return s["start_g"] - used + adj


class Spools:
    """Reads the database into a Book (cached for a moment, so the polling pages stay cheap) and applies changes."""

    TTL = 1.5

    def __init__(self, db, jobs_fn: Callable[[], list[dict]], price_fn: Callable[[], float], now_fn: Callable[[], float] = time.time):
        self.db, self.jobs_fn, self.price_fn, self.now_fn = db, jobs_fn, price_fn, now_fn
        self._book: Book | None = None
        self._at = 0.0

    def book(self) -> Book:
        now = self.now_fn()
        if self._book is None or now - self._at > self.TTL:
            self._book = Book(self.db.spools(), self.db.spool_loads(), self.db.spool_adjusts(), self.db.job_spools(),
                              self.jobs_fn(), self.db.printers(), now, self.price_fn())
            self._at = now
        return self._book

    def changed(self) -> None:
        self._book = None

    # -- changes
    def add(self, body: dict) -> int:
        f = clean_fields(body)
        left = _number(body, "left_g", 0, f["net_g"] * 1.25, "What is left on it", f["net_g"])
        f["start_g"] = left
        sid = self.db.add_spool(f)
        printer = body.get("printer_id")
        if printer not in (None, ""):
            self.load(sid, int(printer))
        self.changed()
        return sid

    def update(self, sid: int, body: dict) -> None:
        if not self.db.spool(sid):
            raise KeyError(sid)
        f = clean_fields(body, partial=True)
        if "archived" in body:
            f["archived"] = 1 if body["archived"] else 0
            if f["archived"]:
                self.db.unload_spool(sid, self.now_fn())
        self.db.update_spool(sid, **f)
        self.changed()

    def delete(self, sid: int) -> None:
        if not self.db.spool(sid):
            raise KeyError(sid)
        self.db.delete_spool(sid)
        self.changed()

    def load(self, sid: int, printer_id: int) -> None:
        row = self.db.spool(sid)
        if not row:
            raise KeyError(sid)
        if row["archived"]:
            raise SpoolError("This spool is archived. Restore it first.")
        if not self.db.printer(printer_id):
            raise KeyError(printer_id)
        self.db.load_spool(sid, printer_id, self.now_fn())
        self.changed()

    def unload(self, sid: int) -> None:
        if not self.db.spool(sid):
            raise KeyError(sid)
        self.db.unload_spool(sid, self.now_fn())
        self.changed()

    def weigh(self, sid: int, body: dict) -> dict:
        """Correct the count. Either the scale reading (spool and filament together) or the grams of filament left."""
        row = self.db.spool(sid)
        if not row:
            raise KeyError(sid)
        book = self.book()
        counted = book.left(sid)
        scale = None
        if body.get("scale_g") not in (None, ""):
            scale = _number(body, "scale_g", 0, row["net_g"] + row["empty_g"] + 3000, "The scale reading")
            actual = scale - row["empty_g"]
            if actual < 0:
                raise SpoolError(f"That is less than the empty spool ({row['empty_g']:g} g). Check the reading or the empty spool weight.")
            kind = "weigh"
        elif body.get("left_g") not in (None, ""):
            actual = _number(body, "left_g", 0, row["net_g"] * 1.25, "Filament left")
            kind = "edit"
        else:
            raise SpoolError("Type the scale reading or how much filament is left")
        delta = round(actual - counted, 1)
        self.db.add_adjust(sid, self.now_fn(), delta, kind, scale, "")
        self.changed()
        return {"counted_g": round(counted, 1), "actual_g": round(actual, 1), "delta_g": delta}

    def set_print_spool(self, printer_id: int, job_id: str, body: dict) -> None:
        if body.get("auto"):
            self.db.set_job_spool(printer_id, job_id, None, auto=True)
        else:
            sid = body.get("spool_id")
            if sid is not None:
                sid = int(sid)
                if not self.db.spool(sid):
                    raise KeyError(sid)
            self.db.set_job_spool(printer_id, job_id, sid)
        self.changed()
