"""Turn stored jobs into the numbers and series the dashboard shows. Pure functions, easy to test."""
from __future__ import annotations

import math
import re
from datetime import datetime, timedelta
from typing import Any

# g/cm3, used only when the slicer gave no weight estimate.
DENSITY = {"PLA": 1.24, "PETG": 1.27, "ABS": 1.04, "ASA": 1.07, "TPU": 1.21, "PA": 1.14, "PC": 1.20, "PAHT": 1.20}
FAILED = {"error", "klippy_shutdown", "klippy_disconnect", "interrupted", "server_exit"}


def material(job: dict) -> str:
    raw = (job.get("filament_type") or "").strip().upper()
    return raw or "Unknown"


def status_group(status: str) -> str:
    if status == "completed":
        return "success"
    if status == "in_progress":
        return "printing"
    if status == "cancelled":
        return "cancelled"
    return "failed"


def est_grams(job: dict) -> float | None:
    return job.get("est_weight_g")


def actual_grams(job: dict, diameter: float = 1.75) -> float:
    """Grams extruded. Uses the slicer's own length-to-weight ratio when available."""
    used = job.get("filament_used_mm") or 0.0
    if used <= 0:
        return 0.0
    est_len, est_w = job.get("est_length_mm") or 0.0, job.get("est_weight_g") or 0.0
    if est_len > 0 and est_w > 0:
        return used / est_len * est_w
    key = material(job).split("-")[0]
    density = DENSITY.get(key, 1.24)
    volume_cm3 = math.pi * (diameter / 2 / 10) ** 2 * (used / 10)
    return volume_cm3 * density


def clean_name(filename: str) -> str:
    name = filename
    for suffix in (".gcode.3mf", ".3mf", ".gcode"):
        if name.lower().endswith(suffix):
            name = name[: -len(suffix)]
            break
    return name


def job_view(job: dict, price_per_kg: float = 20.0) -> dict:
    g = actual_grams(job)
    return {
        "id": job["job_id"],
        "printer_id": job.get("printer_id"),
        "name": clean_name(job.get("filename") or ""),
        "filename": job.get("filename"),
        "status": job.get("status"),
        "group": status_group(job.get("status") or ""),
        "start": job.get("start_time"),
        "end": job.get("end_time"),
        "duration": job.get("print_duration") or 0.0,
        "est_time": job.get("est_time_s"),
        "material": material(job),
        "grams": round(g, 1),
        "est_grams": round(est_grams(job), 1) if est_grams(job) is not None else None,
        "length_m": round((job.get("filament_used_mm") or 0.0) / 1000, 2),
        "cost": round(g / 1000 * price_per_kg, 2),
        "thumb": job.get("thumb"),
    }


def _day(ts: float) -> datetime:
    return datetime.fromtimestamp(ts).replace(hour=0, minute=0, second=0, microsecond=0)


def _in_range(job: dict, lo: float, hi: float) -> bool:
    ts = job.get("start_time")
    return ts is not None and lo <= ts < hi


def build_overview(jobs: list[dict], days: int = 30, now: float | None = None, price_per_kg: float = 20.0) -> dict:
    now = now or datetime.now().timestamp()
    today = _day(now)
    first_day = today - timedelta(days=days - 1)
    lo, hi = first_day.timestamp(), (today + timedelta(days=1)).timestamp()
    prev_lo = (first_day - timedelta(days=days)).timestamp()

    cur = [j for j in jobs if _in_range(j, lo, hi)]
    prev = [j for j in jobs if _in_range(j, prev_lo, lo)]

    def finished(js):
        return [j for j in js if j.get("status") != "in_progress"]

    fin, fin_prev = finished(cur), finished(prev)
    ok = [j for j in fin if j["status"] == "completed"]
    failed = [j for j in fin if status_group(j["status"]) == "failed"]
    cancelled = [j for j in fin if j["status"] == "cancelled"]
    grams = sum(actual_grams(j) for j in cur)
    length_m = sum((j.get("filament_used_mm") or 0) for j in cur) / 1000
    hours = sum((j.get("print_duration") or 0) for j in cur) / 3600

    # per-day series
    day_keys = [first_day + timedelta(days=i) for i in range(days)]
    idx = {d: i for i, d in enumerate(day_keys)}
    d_prints = [0] * days
    d_ok = [0] * days
    d_grams = [0.0] * days
    d_hours = [0.0] * days
    for j in cur:
        i = idx.get(_day(j["start_time"]))
        if i is None:
            continue
        d_grams[i] += actual_grams(j)
        d_hours[i] += (j.get("print_duration") or 0) / 3600
        if j["status"] != "in_progress":
            d_prints[i] += 1
            if j["status"] == "completed":
                d_ok[i] += 1
    d_rate = [round(d_ok[i] / d_prints[i] * 100) if d_prints[i] else None for i in range(days)]

    # materials
    mats: dict[str, float] = {}
    for j in cur:
        g = actual_grams(j)
        if g > 0:
            mats[material(j)] = mats.get(material(j), 0.0) + g
    materials = [{"name": k, "grams": round(v, 1)} for k, v in sorted(mats.items(), key=lambda kv: -kv[1])]

    # heatmap: five Monday-aligned weeks ending with the current week
    monday = today - timedelta(days=today.weekday())
    start_h = monday - timedelta(days=28)
    cells = []
    for i in range(35):
        d = start_h + timedelta(days=i)
        if d > today:
            cells.append({"date": d.strftime("%Y-%m-%d"), "hours": 0.0, "future": True})
            continue
        h = sum((j.get("print_duration") or 0) for j in jobs if j.get("start_time") and _day(j["start_time"]) == d) / 3600
        cells.append({"date": d.strftime("%Y-%m-%d"), "hours": round(h, 2), "future": False})

    return {
        "days": days,
        "range": {"from": first_day.strftime("%Y-%m-%d"), "to": today.strftime("%Y-%m-%d")},
        "kpis": {
            "finished": len(fin),
            "finished_prev": len(fin_prev),
            "success_rate": round(len(ok) / len(fin) * 100) if fin else None,
            "failed": len(failed),
            "cancelled": len(cancelled),
            "grams": round(grams, 1),
            "length_m": round(length_m, 1),
            "spools": round(grams / 1000, 2),
            "hours": round(hours, 1),
            "avg_hours": round(hours / len(fin), 2) if fin else None,
            "cost": round(grams / 1000 * price_per_kg, 2),
        },
        "series": {
            "dates": [d.strftime("%Y-%m-%d") for d in day_keys],
            "prints": d_prints,
            "success_rate": d_rate,
            "grams": [round(v, 1) for v in d_grams],
            "hours": [round(v, 2) for v in d_hours],
        },
        "materials": materials,
        "heatmap": cells,
    }


def build_prints(jobs: list[dict], sort: str = "date", material_filter: str | None = None,
                 limit: int = 50, price_per_kg: float = 20.0, recorded: set | None = None) -> list[dict]:
    views = [job_view(j, price_per_kg) for j in jobs]
    if material_filter:
        views = [v for v in views if v["material"] == material_filter.upper()]
    if sort == "filament":
        views.sort(key=lambda v: v["grams"], reverse=True)
    else:
        views.sort(key=lambda v: v["start"] or 0, reverse=True)
    views = views[:limit]
    top = max([v["grams"] for v in views] + [1.0])
    recorded = recorded or set()
    for v in views:
        v["bar"] = round(v["grams"] / top * 100)
        v["recorded"] = (v["printer_id"], v["id"]) in recorded
    return views


def heaviest(jobs: list[dict], n: int = 5, price_per_kg: float = 20.0) -> list[dict]:
    views = sorted((job_view(j, price_per_kg) for j in jobs), key=lambda v: v["grams"], reverse=True)[:n]
    top = max([v["grams"] for v in views] + [v["est_grams"] or 0 for v in views] + [1.0])
    out = []
    for v in views:
        est = v["est_grams"]
        if v["group"] in ("failed", "cancelled"):
            note = "stopped early"
        elif est:
            diff = (v["grams"] - est) / est * 100
            note = f"{diff:+.1f}% vs estimate"
        else:
            note = "no estimate"
        out.append({**v, "pct": round(v["grams"] / top * 100), "est_pct": round((est or 0) / top * 100), "note": note})
    return out


def layer_ranges(samples: list[dict], buckets: int = 5) -> list[dict]:
    """Filament used within equal slices of layers, from recorded samples."""
    pts = [(s["layer"], s["filament_mm"]) for s in samples if s.get("layer") is not None and s.get("filament_mm") is not None]
    if len(pts) < 2:
        return []
    top_layer = max(p[0] for p in pts)
    if top_layer < buckets:
        return []
    size = math.ceil(top_layer / buckets)
    out = []
    for b in range(buckets):
        lo, hi = b * size + 1, min((b + 1) * size, top_layer)
        inside = [p for p in pts if lo <= p[0] <= hi]
        if not inside:
            continue
        before = [p for p in pts if p[0] < lo]
        start = before[-1][1] if before else 0.0
        out.append({"label": f"Layers {lo}–{hi}", "mm": max(inside[-1][1] - start, 0.0)})
    return out


def downsample(samples: list[dict], limit: int = 300) -> list[dict]:
    if len(samples) <= limit:
        return samples
    step = len(samples) / limit
    return [samples[int(i * step)] for i in range(limit)]


_LAP_STAMP = re.compile(r"\d{8}_\d{4,6}")


def match_timelapse(job: dict[str, Any], timelapses: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Find the timelapse video of a finished print.

    Moonraker's timelapse plugin writes ``timelapse_<printed file>_<YYYYMMDD>_<HHMM>.mp4`` when a print ends. The file
    name must match the job's file, and the video's own modified time (a real timestamp, so no time zones) must land
    shortly after the job ended. That also tells apart two prints of the same model.
    """
    filename, end = job.get("filename"), job.get("end_time")
    if not filename or not end:
        return None
    best, best_gap = None, None
    for base in {filename, filename.rsplit("/", 1)[-1]}:
        prefix = f"timelapse_{base}_"
        for lap in timelapses:
            name = lap.get("name") or ""
            if not name.startswith(prefix) or not name.endswith(".mp4"):
                continue
            if not _LAP_STAMP.fullmatch(name[len(prefix):-4]) or lap.get("modified") is None:
                continue
            gap = lap["modified"] - end
            if -120 <= gap <= 900 and (best_gap is None or abs(gap) < best_gap):
                best, best_gap = lap, abs(gap)
    return best
