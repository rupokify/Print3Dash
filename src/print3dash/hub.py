"""One Hub per printer: keeps live state fresh, imports and mirrors the printer's history, optionally records samples."""
from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import time
from collections import deque
from pathlib import Path
from typing import Any
from urllib.parse import quote

from .analytics import actual_grams, build_overview, clean_name, material, status_group
from .config import Settings, normalise_printer
from .db import Database, job_from_history
from .moonraker import Moonraker, MoonrakerError

log = logging.getLogger("print3dash")

LIVE_OBJECTS = [
    "print_stats", "extruder", "heater_bed", "heater_generic chamber",
    "virtual_sdcard", "gcode_move", "webhooks",
]
FAN_PREFIXES = ("fan", "fan_generic", "heater_fan", "controller_fan", "temperature_fan")
BLOCKED_RAW = {"configfile"}  # the full printer config can hold details we don't want to show


def _f(d: dict | None, key: str, default: Any = None) -> Any:
    return (d or {}).get(key, default)


def normalise_live(st: dict) -> dict:
    ps = st.get("print_stats") or {}
    info = ps.get("info") or {}
    vs = st.get("virtual_sdcard") or {}
    gm = st.get("gcode_move") or {}
    ex, bed, ch = st.get("extruder") or {}, st.get("heater_bed") or {}, st.get("heater_generic chamber") or {}
    speed = gm.get("speed")
    return {
        "state": ps.get("state") or "standby",
        "filename": ps.get("filename") or "",
        "message": ps.get("message") or "",
        "progress": vs.get("progress"),
        "layer": info.get("current_layer"),
        "total_layers": info.get("total_layer"),
        "print_duration": ps.get("print_duration") or 0.0,
        "total_duration": ps.get("total_duration") or 0.0,
        "filament_mm": ps.get("filament_used") or 0.0,
        "nozzle": {"temp": _f(ex, "temperature"), "target": _f(ex, "target"), "power": _f(ex, "power")},
        "bed": {"temp": _f(bed, "temperature"), "target": _f(bed, "target"), "power": _f(bed, "power")},
        "chamber": {"temp": _f(ch, "temperature"), "target": _f(ch, "target")},
        "speed_factor": gm.get("speed_factor"),
        "speed_mms": round(speed / 60, 1) if isinstance(speed, (int, float)) else None,
        "klippy": _f(st.get("webhooks"), "state"),
    }


IMPORT_STAGES = [
    ("Connected to your printer", "waiting"),
    ("Reading printer details", "camera, fans, sensors, bed mesh"),
    ("Importing print history", "waiting"),
    ("Loading model previews", "thumbnails for each print"),
    ("Finding timelapses and files", "waiting"),
    ("Building your dashboard", "totals, charts and heatmap"),
]
# share of the progress bar each stage owns
STAGE_WEIGHTS = [3, 7, 55, 25, 5, 5]


def _dmon(ts: float) -> str:
    """'9 Sep' without relying on platform-specific strftime flags."""
    t = time.localtime(ts)
    return f"{t.tm_mday} {time.strftime('%b', t)}"


def build_moonraker(address: str) -> Moonraker:
    moon, web = normalise_printer(address)
    return Moonraker(moon, web)


class Hub:
    def __init__(self, settings: Settings, db: Database, printer: dict, mr: Moonraker | None = None):
        self.settings, self.db = settings, db
        self.printer = printer
        self.pid = int(printer["id"])
        self.mr = mr or build_moonraker(printer["address"])
        self.retry_event = asyncio.Event()
        self.progress = self._fresh_progress()
        if printer.get("import_done"):                     # imported on an earlier run: nothing to show
            self.progress.update(state="done", pct=100)
        self._import_offset = 0
        self._feed: deque = deque(maxlen=5)
        self.live: dict = {}
        self.connected = False
        self.error: str | None = None
        self.live_ts = 0.0
        self.synced = False
        self.last_sync = 0.0
        self.sync_now = asyncio.Event()
        self._tasks: list[asyncio.Task] = []
        self._last_sample = 0.0
        self._last_state = None
        self._objects: list[str] | None = None
        self._thumb_lock = asyncio.Semaphore(4)
        self._adv_cache: tuple[float, dict] | None = None
        self._lap_cache: tuple[float, list[dict]] | None = None
        self._webcams: list[dict] | None = None

    # ---- lifecycle
    def start(self) -> None:
        self._tasks = [asyncio.create_task(self._live_loop()), asyncio.create_task(self._sync_loop())]

    def update_printer(self, printer: dict) -> None:
        self.printer = printer

    async def stop(self) -> None:
        for t in self._tasks:
            t.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        await self.mr.aclose()

    # ---- settings
    def prefs(self) -> dict:
        s = self.db.settings()
        return {
            "record": bool(self.printer.get("record")),
            "record_interval": max(2, min(60, int(float(s.get("record_interval", "5"))))),
            "price_per_kg": float(s.get("price_per_kg", "20")),
            "currency": s.get("currency", "$"),
        }

    # ---- live
    async def _live_loop(self) -> None:
        while True:
            printing = False
            try:
                st = await self.mr.query(LIVE_OBJECTS)
                self.live = normalise_live(st)
                self.live_ts = time.time()
                self.connected, self.error = True, None
                printing = self.live["state"] == "printing"
                if self._last_state is not None and self._last_state != self.live["state"]:
                    self.sync_now.set()
                self._last_state = self.live["state"]
                await self._maybe_record()
            except MoonrakerError as exc:
                self.connected, self.error = False, str(exc)
            except Exception:  # keep the loop alive whatever happens
                log.exception("live loop error")
            await asyncio.sleep(self.settings.poll_printing if printing else self.settings.poll_idle)

    async def _maybe_record(self) -> None:
        prefs = self.prefs()
        if not prefs["record"] or self.live.get("state") != "printing":
            return
        if time.monotonic() - self._last_sample < prefs["record_interval"]:
            return
        job_id = self.db.running_job_id(self.pid)
        job = self.db.job(self.pid, job_id) if job_id else None
        if not job or not job.get("start_time"):
            return
        self._last_sample = time.monotonic()
        lv = self.live
        self.db.add_sample(self.pid, job_id, {
            "t": round(time.time() - job["start_time"], 1),
            "nozzle": lv["nozzle"]["temp"], "nozzle_target": lv["nozzle"]["target"],
            "bed": lv["bed"]["temp"], "bed_target": lv["bed"]["target"],
            "chamber": lv["chamber"]["temp"],
            "layer": lv["layer"], "filament_mm": lv["filament_mm"], "speed": lv["speed_mms"],
        })

    def live_view(self) -> dict:
        """Live state plus what we know about the job being printed."""
        lv = dict(self.live) if self.live else {"state": "unknown"}
        lv.update({"connected": self.connected, "error": self.error, "printer": self.printer["address"], "printer_id": self.pid, "name": self.printer["name"], "updated": self.live_ts})
        job = None
        if lv.get("state") in ("printing", "paused"):
            jid = self.db.running_job_id(self.pid)
            job = self.db.job(self.pid, jid) if jid else None
        if job:
            est_w, est_l = job.get("est_weight_g"), job.get("est_length_mm")
            used = lv.get("filament_mm") or 0.0
            ratio = (est_w / est_l) if est_w and est_l else None
            progress = lv.get("progress") or 0.0
            elapsed = lv.get("print_duration") or 0.0
            est_total = job.get("est_time_s") or 0.0
            if progress > 0.03 and elapsed > 60:
                remaining = max(elapsed / progress - elapsed, 0)
            else:
                remaining = max(est_total - elapsed, 0)
            lv["job"] = {
                "id": job["job_id"], "thumb": job.get("thumb"), "material": material(job),
                "layer_height": job.get("layer_height"), "est_grams": est_w,
                "extruded_grams": round(used * ratio, 1) if ratio else round(actual_grams({**job, "filament_used_mm": used}), 1),
                "est_time": est_total, "remaining": round(remaining), "eta": round(time.time() + remaining),
                "started": job.get("start_time"),
            }
        elif lv.get("state") in ("printing", "paused"):
            # The printer says it is printing but we have no history record for the job yet (it can take up to a
            # sync interval to arrive, or the printer's job history is off). Show what the live data alone tells us.
            progress = lv.get("progress") or 0.0
            elapsed = lv.get("print_duration") or 0.0
            remaining = max(elapsed / progress - elapsed, 0) if progress > 0.03 and elapsed > 60 else None
            lv["job"] = {
                "id": None, "thumb": None, "material": None, "layer_height": None, "est_grams": None, "extruded_grams": None,
                "est_time": None, "remaining": round(remaining) if remaining is not None else None,
                "eta": round(time.time() + remaining) if remaining is not None else None,
                "started": round(time.time() - elapsed) if elapsed else None, "partial": True,
            }
        return lv

    # ---- history sync
    async def _sync_loop(self) -> None:
        if not self.printer.get("import_done"):
            await self._first_import()
        else:
            self.progress.update(state="done", pct=100)
        while True:
            try:
                await self.sync_history(full=not self.synced)
                self.synced, self.last_sync = True, time.time()
            except MoonrakerError as exc:
                log.warning("history sync failed: %s", exc)
            except Exception:
                log.exception("sync loop error")
            interval = self.settings.sync_printing if self.live.get("state") == "printing" else self.settings.sync_idle
            try:
                await asyncio.wait_for(self.sync_now.wait(), timeout=interval)
            except asyncio.TimeoutError:
                pass
            self.sync_now.clear()

    async def sync_history(self, full: bool = False) -> int:
        start, total = 0, 0
        limit = 100 if full else 30
        while True:
            page = await self.mr.history_page(start=start, limit=limit)
            jobs = page.get("jobs", [])
            self.db.upsert_jobs(self.pid, [job_from_history(j) for j in jobs])
            total += len(jobs)
            start += limit
            if not full or len(jobs) < limit or start >= int(page.get("count", 0) or 0):
                break
        return total

    # ---- first import (shown to the user as a progress screen)
    def _fresh_progress(self) -> dict:
        return {"state": "running", "pct": 0, "stage": 0, "found": 0, "total": None, "grams": 0.0, "hours": 0.0,
                "newest": None, "oldest": None, "feed": [], "started": time.time(), "finished": None, "error": None,
                "stages": [{"label": l, "detail": d, "status": "todo"} for l, d in IMPORT_STAGES]}

    def _stage(self, idx: int, status: str, detail: str | None = None) -> None:
        st = self.progress["stages"][idx]
        st["status"] = status
        if detail is not None:
            st["detail"] = detail
        if status in ("active", "warn"):
            self.progress["stage"] = idx
        self._recompute_pct()

    def _recompute_pct(self, frac: float | None = None) -> None:
        total = float(sum(STAGE_WEIGHTS))
        done = 0.0
        for i, st in enumerate(self.progress["stages"]):
            if st["status"] == "done":
                done += STAGE_WEIGHTS[i]
            elif st["status"] in ("active", "warn") and frac is not None and i == self.progress["stage"]:
                done += STAGE_WEIGHTS[i] * max(0.0, min(frac, 1.0))
        self.progress["pct"] = min(100, int(done / total * 100))

    def import_view(self) -> dict:
        p = dict(self.progress)
        elapsed = (p["finished"] or time.time()) - p["started"]
        p["elapsed"] = round(elapsed, 1)
        pct = p["pct"]
        p["eta"] = round(elapsed * (100 - pct) / pct) if p["state"] == "running" and pct >= 8 and elapsed > 1 else None
        p["printer_id"] = self.pid
        return p

    def retry_import(self) -> None:
        self.retry_event.set()

    async def _first_import(self) -> None:
        while True:
            try:
                await self._run_import()
                return
            except MoonrakerError as exc:
                idx = self.progress["stage"]
                self.progress["state"] = "error"
                self.progress["error"] = str(exc)
                self._stage(idx, "warn")
                log.warning("import stopped: %s", exc)
            except Exception as exc:  # unexpected: say so, don't loop silently
                idx = self.progress["stage"]
                self.progress["state"] = "error"
                self.progress["error"] = f"{type(exc).__name__}: {exc}"
                self._stage(idx, "warn")
                log.exception("import failed")
            try:
                await asyncio.wait_for(self.retry_event.wait(), timeout=10)
            except asyncio.TimeoutError:
                pass
            self.retry_event.clear()
            self.progress["state"] = "running"
            self.progress["error"] = None
            idx = self.progress["stage"]
            self._stage(idx, "active")

    async def _run_import(self) -> None:
        prog = self.progress
        prog["state"], prog["error"] = "running", None
        self._stage(0, "active")
        info = await self.mr.server_info()
        self._stage(0, "done", f"{info.get('klippy_state', 'unknown').capitalize()} · Moonraker API {info.get('api_version_string', '?')}")

        self._stage(1, "active")
        try:
            await self.advanced()
        except MoonrakerError:
            raise
        self._stage(1, "done")

        # history: newest first, so the dashboard has something to show almost at once
        self._stage(2, "active")
        try:
            total = int((await self.mr.history_totals()).get("job_totals", {}).get("total_jobs") or 0)
        except MoonrakerError:
            total = 0
        prog["total"] = total or None
        limit = 25
        while True:
            page = await self.mr.history_page(start=self._import_offset, limit=limit)
            jobs = page.get("jobs", [])
            count = int(page.get("count") or 0)      # includes a print that is still running
            if count:
                total = count
                prog["total"] = total
            rows = [job_from_history(j) for j in jobs]
            self.db.upsert_jobs(self.pid, rows)
            for r in rows:
                self._feed.appendleft(r)
            self._import_offset += len(jobs)
            self._update_history_numbers(total)
            if len(jobs) < limit or (total and self._import_offset >= total):
                break
        done_jobs = self.db.jobs(self.pid)
        span = ""
        if prog["oldest"] and prog["newest"]:
            span = f" · {_dmon(prog['oldest'])} to {_dmon(prog['newest'])}"
        self._stage(2, "done", f"{len(done_jobs)} prints{span}")
        self.synced, self.last_sync = True, time.time()

        # previews: cached on disk so the dashboard opens fast later
        self._stage(3, "active", "waiting")
        thumbs = sorted({j["thumb"] for j in done_jobs if j.get("thumb")})
        got = 0

        async def one(path: str) -> None:
            nonlocal got
            await self.cached_thumb(path)
            got += 1
            self._stage(3, "active", f"{got} of {len(thumbs)}")
            self._recompute_pct(got / max(len(thumbs), 1))

        if thumbs:
            await asyncio.gather(*(one(t) for t in thumbs))
        self._stage(3, "done", f"{len(thumbs)} previews")

        # files and timelapses
        self._stage(4, "active")
        try:
            gfiles = await self.mr.files("gcodes")
        except MoonrakerError:
            gfiles = []
        try:
            tfiles = await self.mr.files("timelapse")
        except MoonrakerError:
            tfiles = []
        videos = sum(1 for f in tfiles if f.get("path", "").endswith(".mp4"))
        self._stage(4, "done", f"{videos} video{'' if videos == 1 else 's'} · {len(gfiles)} file{'' if len(gfiles) == 1 else 's'}")

        # warm the numbers, then finish
        self._stage(5, "active")
        build_overview(done_jobs, days=30)
        self._stage(5, "done")
        self.db.update_printer(self.pid, import_done=1)
        self.printer["import_done"] = 1
        prog["state"], prog["finished"], prog["pct"] = "done", time.time(), 100

    def _update_history_numbers(self, total: int) -> None:
        prog = self.progress
        jobs = self.db.jobs(self.pid)
        times = [j["start_time"] for j in jobs if j.get("start_time")]
        prog.update(found=len(jobs), grams=round(sum(actual_grams(j) for j in jobs), 1),
                    hours=round(sum((j.get("print_duration") or 0) for j in jobs) / 3600, 1),
                    newest=max(times) if times else None, oldest=min(times) if times else None)
        prog["feed"] = [{"name": clean_name(r["filename"]), "start": r["start_time"], "material": material(r),
                         "grams": round(actual_grams(r), 1), "group": status_group(r["status"]), "thumb": r.get("thumb")}
                        for r in self._feed]
        frac = (len(jobs) / total) if total else 1.0
        span = ""
        if prog["oldest"]:
            span = f" · back to {_dmon(prog['oldest'])}"
        self._stage(2, "active", f"{len(jobs)} of {total or '?'} prints{span}")
        self._recompute_pct(frac)

    # ---- thumbnails (cached on disk)
    def _thumb_path(self, rel: str) -> Path:
        key = hashlib.sha1(rel.encode()).hexdigest()
        return self.settings.data_dir / "thumbs" / str(self.pid) / f"{key}.png"

    async def cached_thumb(self, rel: str) -> bytes | None:
        path = self._thumb_path(rel)
        try:
            if path.exists():
                return path.read_bytes()
        except OSError:
            pass
        async with self._thumb_lock:
            try:
                r = await self.mr.client.get(self.mr.file_url("gcodes", quote(rel)), timeout=10)
                r.raise_for_status()
            except Exception:
                return None
            try:
                path.parent.mkdir(parents=True, exist_ok=True)
                tmp = path.with_suffix(".tmp")
                tmp.write_bytes(r.content)
                os.replace(tmp, path)
            except OSError:
                pass
            return r.content

    def forget_cache(self) -> None:
        d = self.settings.data_dir / "thumbs" / str(self.pid)
        if d.exists():
            for f in d.iterdir():
                try:
                    f.unlink()
                except OSError:
                    pass

    # ---- webcam
    async def webcam_urls(self) -> tuple[str, str]:
        if self._webcams is None:
            try:
                self._webcams = await self.mr.webcams()
            except MoonrakerError:
                self._webcams = []
        cam = next((c for c in self._webcams if c.get("enabled", True)), None) or {}
        stream = cam.get("stream_url") or "/webcam/?action=stream"
        snap = cam.get("snapshot_url") or "/webcam/?action=snapshot"
        return self.mr.web_join(stream), self.mr.web_join(snap)

    # ---- advanced view
    async def advanced(self) -> dict:
        if self._adv_cache and time.time() - self._adv_cache[0] < 2.0:
            return self._adv_cache[1]
        if self._objects is None:
            self._objects = await self.mr.objects_list()
        names = self._objects
        want = [n for n in names if n.split()[0] in FAN_PREFIXES + ("heater_generic", "temperature_sensor", "filament_switch_sensor", "output_pin")]
        want += [n for n in ("extruder", "heater_bed", "idle_timeout", "exclude_object", "bed_mesh", "system_stats", "mcu",
                             "probe", "z_tilt", "webhooks", "multi_color_controller", "toolhead", "print_stats") if n in names]
        st = await self.mr.query(want)
        info = await self.mr.server_info()
        try:
            proc = await self.mr.get("/machine/proc_stats")
        except MoonrakerError:
            proc = {}
        try:
            gfiles = await self.mr.files("gcodes")
        except MoonrakerError:
            gfiles = []
        try:
            tfiles = await self.mr.files("timelapse")
        except MoonrakerError:
            tfiles = []

        def label(n: str) -> str:
            return n.split(" ", 1)[1] if " " in n else n

        fans = [{"name": label(n), "kind": n.split()[0], "speed": _f(st[n], "speed"), "rpm": _f(st[n], "rpm")}
                for n in want if n in st and n.split()[0] in FAN_PREFIXES]
        pins = [{"name": label(n), "value": _f(st[n], "value")} for n in want if n in st and n.startswith("output_pin")]
        heaters = [{"name": n if " " not in n else label(n), "temperature": _f(st[n], "temperature"),
                    "target": _f(st[n], "target"), "power": _f(st[n], "power")}
                   for n in ("extruder", "heater_bed") if n in st]
        heaters += [{"name": label(n), "temperature": _f(st[n], "temperature"), "target": _f(st[n], "target"), "power": _f(st[n], "power")}
                    for n in want if n.startswith("heater_generic") and n in st]
        tsens = [{"name": label(n), "temperature": _f(st[n], "temperature"), "min": _f(st[n], "measured_min_temp"),
                  "max": _f(st[n], "measured_max_temp")} for n in want if n.startswith("temperature_sensor") and n in st]
        fil = [{"name": label(n), "detected": _f(st[n], "filament_detected"), "enabled": _f(st[n], "enabled")}
               for n in want if n.startswith("filament_switch_sensor") and n in st]

        mcu = st.get("mcu") or {}
        last = mcu.get("last_stats") or {}
        consts = mcu.get("mcu_constants") or {}
        mesh = st.get("bed_mesh") or {}
        ex = st.get("exclude_object") or {}
        th = st.get("toolhead") or {}
        stats = st.get("system_stats") or {}
        mstats = (proc.get("moonraker_stats") or [{}])[-1] if isinstance(proc, dict) else {}
        box = ((st.get("multi_color_controller") or {}).get("box")) or {}
        slots = []
        for i in range(4):
            k = f"box0_filament_info_{i}_"
            if f"{k}filament_str" in box:
                colour = (box.get(f"{k}color_rgb_str") or ["#999999"])[0]
                slots.append({"slot": i + 1, "name": box.get(f"{k}filament_str"), "type": box.get(f"{k}filament_type"),
                              "vendor": box.get(f"{k}vendor_str"), "color": colour, "percent": box.get(f"{k}filament_per"),
                              "min_temp": box.get(f"{k}min_temp"), "max_temp": box.get(f"{k}max_temp")})
        current = None
        jid = self.db.running_job_id(self.pid)
        if jid:
            current = self.db.job(self.pid, jid)

        result = {
            "health": {
                "klippy_state": info.get("klippy_state"),
                "state_message": _f(st.get("webhooks"), "state_message"),
                "moonraker_api": info.get("api_version_string"),
                "mcu": {"chip": consts.get("MCU"), "version": mcu.get("mcu_version"), "freq": consts.get("CLOCK_FREQ"),
                        "retransmit": last.get("bytes_retransmit"), "invalid": last.get("bytes_invalid"),
                        "received": last.get("bytes_read")},
                "host": {"load": stats.get("sysload"), "mem_free_kb": stats.get("memavail"),
                         "moonraker_cpu": mstats.get("cpu_usage"), "moonraker_mem_kb": mstats.get("memory")},
            },
            "fans": fans, "pins": pins, "heaters": heaters, "temp_sensors": tsens, "filament_sensors": fil,
            "idle": {"state": _f(st.get("idle_timeout"), "state"), "printing_time": _f(st.get("idle_timeout"), "printing_time")},
            "probe_last_z": _f(st.get("probe"), "last_z_result"),
            "z_tilt_applied": _f(st.get("z_tilt"), "applied"),
            "bed_mesh": {"profile": mesh.get("profile_name"), "min": mesh.get("mesh_min"), "max": mesh.get("mesh_max"),
                         "matrix": mesh.get("mesh_matrix"), "profiles": list((mesh.get("profiles") or {}).keys())},
            "objects": {"list": ex.get("objects") or [], "current": ex.get("current_object"), "excluded": ex.get("excluded_objects") or []},
            "bed": {"min": th.get("axis_minimum"), "max": th.get("axis_maximum")},
            "box": {"count": box.get("box_count"), "loaded_slot": box.get("loaded_slot"),
                    "online": bool(box.get("box0_is_online")), "slots": slots},
            "job_file": current,
            "gcode_files": sorted(({"name": f.get("path"), "size": f.get("size"), "modified": f.get("modified")} for f in gfiles),
                                  key=lambda f: -(f["modified"] or 0)),
            "timelapses": self._timelapses(tfiles),
            "raw_objects": [n for n in names if n not in BLOCKED_RAW and not n.startswith("gcode_macro")],
        }
        self._adv_cache = (time.time(), result)
        return result

    def _timelapses(self, files: list[dict]) -> list[dict]:
        names = {f["path"]: f for f in files}
        out = []
        for f in files:
            p = f["path"]
            if p.endswith(".mp4"):
                jpg = p[:-4] + ".jpg"
                out.append({"name": p, "size": f.get("size"), "modified": f.get("modified"),
                            "url": f"/api/timelapse/{quote(p)}?printer={self.pid}",
                            "thumb": f"/api/timelapse/{quote(jpg)}?printer={self.pid}" if jpg in names else None})
        return sorted(out, key=lambda x: -(x["modified"] or 0))

    async def timelapses(self, max_age: float = 30.0) -> list[dict]:
        """The printer's timelapse videos, newest first. Cached briefly; an unreachable printer gives an empty list."""
        if self._lap_cache and time.time() - self._lap_cache[0] < max_age:
            return self._lap_cache[1]
        try:
            laps = self._timelapses(await asyncio.wait_for(self.mr.files("timelapse"), 5))
        except Exception:  # offline, timed out, or no timelapse folder: the print page just shows no video
            return self._lap_cache[1] if self._lap_cache else []
        self._lap_cache = (time.time(), laps)
        return laps

    async def raw(self, obj: str) -> dict:
        if obj in BLOCKED_RAW:
            raise MoonrakerError("This object is hidden")
        st = await self.mr.query([obj])
        return st.get(obj, {})
