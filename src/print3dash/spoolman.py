"""Spoolman mode: Spoolman keeps the spools and how much is left; Print3Dash keeps the prints.

One mode at a time. When Spoolman is the home of the spools:
  * Spoolman owns the inventory (spools, filaments, vendors, price) and the remaining weight.
  * Print3Dash reads those, remembers which spool is on which printer, and which spool each print came off.
  * The "on which printer" state is shared through the spool's *location* in Spoolman: a spool whose location is a
    printer's name is on that printer. Loading or unloading in Print3Dash writes the location; changing it in
    Spoolman is noticed within a few seconds. Unloading puts the spool back where it was, or on the storage shelf.
  * When a print ends, Print3Dash tells Spoolman how many grams it used, exactly once (a ledger of what was sent),
    unless that printer's Moonraker already reports to Spoolman, in which case it stays out of the way.
The printers themselves are still only ever read.
"""
from __future__ import annotations

import asyncio
import logging
import re
import time
from datetime import datetime
from typing import Any, Callable

import httpx

from .analytics import DENSITY, actual_grams
from .spools import Book, ManagedElsewhere, SpoolError, Spools

log = logging.getLogger("print3dash.spoolman")
API = "/api/v1"


class SpoolmanError(Exception):
    """Spoolman could not be reached or refused the request."""


def norm_url(value: str) -> str:
    value = (value or "").strip()
    if not value:
        raise SpoolError("Type the address of your Spoolman, for example http://192.168.1.20:7912")
    if "://" not in value:
        value = "http://" + value
    value = re.sub(r"/api/v1/?$", "", value.rstrip("/"))
    m = re.match(r"^(https?)://([^/\s]+)(/.*)?$", value)
    if not m:
        raise SpoolError("That does not look like an address. Try http://192.168.1.20:7912")
    return value.rstrip("/")


def _fold(x: Any) -> str:
    return (str(x) if x is not None else "").strip().casefold()


def _ts(value: Any) -> float:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return time.time()


def remote_row(s: dict) -> dict:
    """One Spoolman spool, in the shape the rest of the app uses for a spool."""
    f = s.get("filament") or {}
    vendor = (f.get("vendor") or {}).get("name") or ""
    hexes = f.get("multi_color_hexes") or ""
    hx = (str(f.get("color_hex") or hexes.split(",")[0] or "8A93A0")).lstrip("#")[:6] or "8A93A0"
    net = s.get("initial_weight") or f.get("weight") or 1000.0
    empty = s.get("spool_weight") if s.get("spool_weight") is not None else (f.get("spool_weight") or 0.0)
    price = s.get("price") if s.get("price") is not None else f.get("price")
    return {"id": s["id"], "brand": vendor, "product": f.get("name") or "", "material": str(f.get("material") or "PLA").upper(),
            "color_name": f"#{hx.upper()}", "color_hex": f"#{hx.upper()}", "diameter": f.get("diameter") or 1.75,
            "net_g": float(net), "empty_g": float(empty), "price": price, "bought": None, "start_g": float(net),
            "notes": s.get("comment") or "", "created": _ts(s.get("registered")), "archived": 1 if s.get("archived") else 0}


def remaining_of(s: dict) -> float:
    if s.get("remaining_weight") is not None:
        return float(s["remaining_weight"])
    net = s.get("initial_weight") or (s.get("filament") or {}).get("weight") or 0.0
    return max(float(net) - float(s.get("used_weight") or 0.0), 0.0)


class SmBook(Book):
    """The same picture as Book, but the amounts come from Spoolman. What Print3Dash has seen but not yet told
    Spoolman about (the print running now, prints waiting to be sent) is taken off on screen so the numbers stay honest."""

    def __init__(self, remote, loads, overrides, jobs, printers, now, default_per_kg, reported, url):
        super().__init__([remote_row(s) for s in remote.values()], loads, [], overrides, jobs, printers, now, default_per_kg)
        self.remote, self.reported, self.url = remote, reported, url

    def _pending(self, sid: int) -> float:
        out = 0.0
        for e in self.entries.get(sid, []):
            r = self.reported.get((e["job"]["printer_id"], str(e["job"]["job_id"])))
            if not r or r["spool_id"] != sid:
                out += e["grams"]
        return out

    def left(self, sid: int) -> float:
        return remaining_of(self.remote[sid]) - self._pending(sid)

    def used(self, sid: int) -> float:
        return float(self.remote[sid].get("used_weight") or 0.0) + self._pending(sid)

    def adjust_total(self, sid: int) -> float:
        return 0.0

    def view(self, sid: int) -> dict:
        v = super().view(sid)
        r, row = self.remote[sid], self.rows[sid]
        if row["brand"] and row["product"].casefold().startswith(row["brand"].casefold()):
            v["name"] = row["product"]
        v.update({"mode": "spoolman", "location": r.get("location") or "", "url": f"{self.url}/spool/show/{sid}"})
        return v

    def series(self, sid: int) -> list[dict]:
        """Spoolman keeps no history of the amount, so walk back from today's amount through the prints we know of."""
        entries = self.entries.get(sid, [])
        left = self.left(sid)
        start = left + sum(e["grams"] for e in entries)
        t0 = min([self.rows[sid]["created"]] + [e["end"] for e in entries])
        pts = [{"t": t0, "left": round(start, 1), "kind": "start", "label": ""}]
        for e in entries:
            start -= e["grams"]
            pts.append({"t": e["end"], "left": round(start, 1), "kind": "print", "label": ""})
        return pts

    def after_job(self, sid: int, job: dict) -> float:
        end = self.now if job.get("status") == "in_progress" else (job.get("end_time") or self.now)
        return self.left(sid) + sum(e["grams"] for e in self.entries.get(sid, []) if e["end"] > end)


class SpoolmanService:
    """Talks to Spoolman, keeps a copy of its spools, keeps loads in step, and reports usage."""

    INTERVAL = 12.0

    def __init__(self, db, jobs_fn: Callable[[], list[dict]], price_fn: Callable[[], float], hubs_fn: Callable[[], dict] | None = None,
                 transport: httpx.AsyncBaseTransport | None = None, now_fn: Callable[[], float] = time.time):
        self.db, self.jobs_fn, self.price_fn, self.hubs_fn, self.transport, self.now_fn = db, jobs_fn, price_fn, hubs_fn or (lambda: {}), transport, now_fn
        self.remote: dict[int, dict] = {}
        self.as_of = 0.0
        self.connected: bool | None = None
        self.error = ""
        self.version = ""
        self.conflicts: list[str] = []
        self.lock = asyncio.Lock()
        self._book: SmBook | None = None
        self._book_at = 0.0
        self._moon: dict[int, tuple[float, bool | None]] = {}
        self._task: asyncio.Task | None = None

    # ---- settings
    def url(self) -> str:
        return self.db.get_setting("spoolman_url", "") or ""

    def storage(self) -> str:
        return (self.db.get_setting("spoolman_storage", "Shelf") or "Shelf").strip() or "Shelf"

    def reporting(self) -> bool:
        return self.db.get_setting("spoolman_report", "1") == "1"

    def enabled(self) -> bool:
        return self.db.get_setting("spool_mode", "builtin") == "spoolman" and bool(self.url())

    # ---- http
    async def _call(self, method: str, path: str, base: str | None = None, **kw) -> httpx.Response:
        base = base or self.url()
        try:
            async with httpx.AsyncClient(base_url=base + API, timeout=8.0, transport=self.transport) as c:
                r = await c.request(method, path, **kw)
        except httpx.HTTPError as exc:
            raise SpoolmanError(f"Can't reach Spoolman at {base}: {exc.__class__.__name__}") from exc
        if r.status_code >= 400:
            detail = ""
            try:
                detail = str((r.json() or {}).get("message") or "")
            except ValueError:
                pass
            err = SpoolmanError(f"Spoolman answered {r.status_code} for {method} {path}{': ' + detail if detail else ''}")
            err.status = r.status_code  # type: ignore[attr-defined]
            raise err
        return r

    async def probe(self, url: str) -> dict:
        base = norm_url(url)
        info = (await self._call("GET", "/info", base=base)).json()
        r = await self._call("GET", "/spool", base=base, params={"limit": 1, "allow_archived": "true"})
        return {"url": base, "version": info.get("version", ""), "spools": int(r.headers.get("x-total-count", len(r.json())))}

    # ---- the copy of Spoolman's spools
    async def refresh(self, max_age: float = 0.0) -> bool:
        async with self.lock:
            if max_age and self.now_fn() - self.as_of < max_age:
                return True
            return await self._refresh_locked()

    async def _refresh_locked(self) -> bool:
        if not self.url():
            return False
        try:
            spools = (await self._call("GET", "/spool", params={"allow_archived": "true"})).json()
        except SpoolmanError as exc:
            self.connected, self.error = False, str(exc)
            return False
        if not self.version:
            try:
                self.version = (await self._call("GET", "/info")).json().get("version", "")
            except SpoolmanError:
                pass
        self.remote = {int(s["id"]): s for s in spools}
        self.as_of, self.connected, self.error = self.now_fn(), True, ""
        self._book = None
        self._sync_locations()
        return True

    def _sync_locations(self) -> None:
        """A spool whose location is a printer's name is on that printer. Spoolman is where people also change it, so follow it."""
        now = self.now_fn()
        printers = self.db.printers()
        by_name: dict[str, int] = {}
        for p in printers:
            by_name.setdefault(_fold(p["name"]), p["id"])
        want: dict[int, list[int]] = {}
        for sid, s in self.remote.items():
            if s.get("archived"):
                continue
            pid = by_name.get(_fold(s.get("location")))
            if pid:
                want.setdefault(pid, []).append(sid)
        open_by_printer = {ld["printer_id"]: ld for ld in self.db.sm_loads() if ld["unloaded"] is None}
        self.conflicts = []
        for p in printers:
            spools, cur = want.get(p["id"], []), open_by_printer.get(p["id"])
            if len(spools) > 1:
                self.conflicts.append(p["name"])
            if cur and cur["spool_id"] in spools:
                continue
            if cur:
                self.db.sm_unload(printer_id=p["id"], now=now)
            if spools:
                self.db.sm_load(max(spools), p["id"], now, None)
        self._book = None

    def book(self) -> SmBook:
        now = self.now_fn()
        if self._book is None or now - self._book_at > 1.5:
            self._book = SmBook(self.remote, self.db.sm_loads(), self.db.sm_job_spools(), self.jobs_fn(), self.db.printers(), now,
                                self.price_fn(), self.db.sm_reported(), self.url())
            self._book_at = now
        return self._book

    def changed(self) -> None:
        self._book = None

    # ---- loading and unloading: written to Spoolman's location so both sides agree
    async def _set_location(self, sid: int, location: str) -> None:
        s = (await self._call("PATCH", f"/spool/{sid}", json={"location": location})).json()
        self.remote[sid] = s

    def _is_printer_name(self, location: str) -> bool:
        return _fold(location) in {_fold(p["name"]) for p in self.db.printers()}

    async def load(self, sid: int, printer_id: int) -> None:
        printer = self.db.printer(printer_id)
        if not printer:
            raise KeyError(printer_id)
        async with self.lock:
            try:
                s = (await self._call("GET", f"/spool/{sid}")).json()
            except SpoolmanError as exc:
                if getattr(exc, "status", 0) == 404:
                    raise KeyError(sid)
                raise
            if s.get("archived"):
                raise SpoolError("This spool is archived in Spoolman. Restore it there first.")
            prev = s.get("location") or ""
            prev = None if (not prev or self._is_printer_name(prev)) else prev
            other = next((ld for ld in self.db.sm_loads() if ld["unloaded"] is None and ld["printer_id"] == printer_id and ld["spool_id"] != sid), None)
            if other:
                back = other["prev_location"]
                await self._set_location(other["spool_id"], back if back and not self._is_printer_name(back) else self.storage())
            await self._set_location(sid, printer["name"])
            self.db.sm_load(sid, printer_id, self.now_fn(), prev)
            self.changed()

    async def unload(self, sid: int) -> None:
        async with self.lock:
            ld = next((x for x in self.db.sm_loads() if x["unloaded"] is None and x["spool_id"] == sid), None)
            if ld:
                back = ld["prev_location"]
                await self._set_location(sid, back if back and not self._is_printer_name(back) else self.storage())
            self.db.sm_unload(spool_id=sid, now=self.now_fn())
            self.changed()

    async def printer_renamed(self, old: str, new: str) -> None:
        """Keep the location on the spool that is on the renamed printer pointing at it."""
        if not self.enabled() or _fold(old) == _fold(new):
            return
        async with self.lock:
            for ld in self.db.sm_loads():
                if ld["unloaded"] is None and _fold((self.remote.get(ld["spool_id"]) or {}).get("location")) == _fold(old):
                    try:
                        await self._set_location(ld["spool_id"], new)
                    except SpoolmanError as exc:
                        log.warning("could not rename the location on spool %s: %s", ld["spool_id"], exc)

    async def printer_removed(self, printer_id: int) -> None:
        if not self.enabled():
            return
        for ld in self.db.sm_loads():
            if ld["unloaded"] is None and ld["printer_id"] == printer_id:
                try:
                    await self.unload(ld["spool_id"])
                except SpoolmanError as exc:
                    log.warning("could not put spool %s back on the shelf: %s", ld["spool_id"], exc)

    async def set_print_spool(self, printer_id: int, job_id: str, body: dict) -> None:
        if body.get("auto"):
            self.db.set_sm_job_spool(printer_id, job_id, None, auto=True)
        else:
            sid = body.get("spool_id")
            if sid is not None:
                sid = int(sid)
                if sid not in self.remote:
                    await self.refresh()
                if sid not in self.remote:
                    raise KeyError(sid)
            self.db.set_sm_job_spool(printer_id, job_id, sid)
        self.changed()
        try:
            await self.report()
        except SpoolmanError:
            pass

    # ---- telling Spoolman what a print used
    async def _moonraker_reports(self, pid: int) -> bool | None:
        got = self._moon.get(pid)
        if got and self.now_fn() - got[0] < 300 and got[1] is not None:
            return got[1]
        hub = self.hubs_fn().get(pid)
        if hub is None:
            return None
        verdict = await hub.mr.spoolman_reports()
        self._moon[pid] = (self.now_fn(), verdict)
        return verdict

    async def _use(self, sid: int, grams: float) -> None:
        """Take grams off a spool (a negative number puts them back)."""
        grams = round(grams, 2)
        if abs(grams) < 0.01:
            return
        try:
            await self._call("PUT", f"/spool/{sid}/use", json={"use_weight": grams})
        except SpoolmanError as exc:
            if getattr(exc, "status", 0) == 404:
                return       # the spool is gone from Spoolman: nothing to correct
            raise

    def pending_count(self) -> int:
        if not self.enabled():
            return 0
        book, reported, n = self.book(), self.db.sm_reported(), 0
        for j in self.jobs_fn():
            if j.get("status") == "in_progress":
                continue
            key = (j["printer_id"], str(j["job_id"]))
            want, r = book.by_job.get(key), reported.get(key)
            if (want is not None and (r is None or r["spool_id"] != want)) or (want is None and r is not None):
                n += 1
        return n

    async def report(self) -> int:
        """Bring Spoolman in line with the finished prints. Safe to run as often as you like: it only sends what has changed."""
        if not (self.enabled() and self.reporting()):
            return 0
        async with self.lock:
            if not self.remote:
                return 0
            book, reported, sent = self.book(), self.db.sm_reported(), 0
            jobs = sorted((j for j in self.jobs_fn() if j.get("status") != "in_progress"), key=lambda j: j.get("end_time") or 0)
            for j in jobs:
                pid, jid = j["printer_id"], str(j["job_id"])
                want, r, grams = book.by_job.get((pid, jid)), reported.get((pid, jid)), actual_grams(j)
                if r is None and want is None:
                    continue
                if r is not None and want == r["spool_id"] and abs(grams - r["grams"]) < 0.05:
                    continue
                verdict = await self._moonraker_reports(pid)
                if verdict is None:
                    continue                      # printer not answering: try again next time
                theirs = bool(verdict) or bool(r and r["by_moonraker"])
                now = self.now_fn()
                if r is not None and not r["by_moonraker"]:
                    if want == r["spool_id"]:
                        await self._use(want, grams - r["grams"])
                        self.db.set_sm_reported(pid, jid, want, grams, now)
                        sent += 1
                        continue
                    await self._use(r["spool_id"], -r["grams"])     # it was moved: give the grams back to the first spool
                    self.db.del_sm_reported(pid, jid)
                    sent += 1
                elif r is not None:
                    self.db.del_sm_reported(pid, jid)
                if want is not None:
                    if not theirs and grams > 0:
                        await self._use(want, grams)
                        sent += 1
                    self.db.set_sm_reported(pid, jid, want, grams, now, by_moonraker=theirs)
        if sent:
            await self.refresh()
        self.changed()
        return sent

    # ---- background loop
    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
            self._task = None

    async def _run(self) -> None:
        while True:
            try:
                if self.enabled():
                    if await self.refresh():
                        await self.report()
            except SpoolmanError as exc:
                self.connected, self.error = False, str(exc)
            except Exception:
                log.exception("Spoolman loop error")
            await asyncio.sleep(self.INTERVAL)

    # ---- status for the settings card
    def status(self) -> dict:
        return {"mode": "spoolman" if self.enabled() else "builtin", "url": self.url(), "storage": self.storage(), "report": self.reporting(),
                "connected": self.connected, "error": self.error, "version": self.version, "as_of": self.as_of or None,
                "pending": self.pending_count(), "conflicts": self.conflicts, "spools": sum(1 for s in self.remote.values() if not s.get("archived"))}

    # ---- copy the built-in spools into Spoolman (once, after you have looked at the plan)
    async def copy_in(self, builtin: Spools, apply: bool) -> dict:
        if not self.url():
            raise SpoolError("Set the Spoolman address first")
        await self.refresh()
        if not self.connected:
            raise SpoolmanError(self.error or "Can't reach Spoolman")
        book = builtin.book()
        done = self.db.sm_copy_map()
        vendors = {_fold(v["name"]): v["id"] for v in (await self._call("GET", "/vendor")).json()}
        filaments = (await self._call("GET", "/filament")).json()
        loads = {ld["spool_id"]: ld for ld in self.db.spool_loads() if ld["unloaded"] is None}
        printers = {p["id"]: p for p in self.db.printers()}
        plan, made_vendor, made_fil = [], {}, {}

        def find_filament(vendor_id, name, material, hx, dia, weight):
            for f in filaments:
                if (f.get("vendor") or {}).get("id") == vendor_id and _fold(f.get("name")) == _fold(name) and _fold(f.get("material")) == _fold(material) \
                        and _fold(f.get("color_hex")) == _fold(hx) and abs((f.get("diameter") or 0) - dia) < 0.01 and abs((f.get("weight") or 0) - weight) < 0.5:
                    return f["id"]
            return None

        for sid in sorted(book.rows):
            row, v = book.rows[sid], book.view(sid)
            if sid in done and done[sid] in self.remote:
                plan.append({"id": sid, "name": v["name"], "action": "already copied", "left_g": v["left_g"]})
                continue
            running = sum(e["grams"] for e in book.entries.get(sid, []) if e["job"].get("status") == "in_progress")
            ld = loads.get(sid)
            where = printers[ld["printer_id"]]["name"] if ld and ld["printer_id"] in printers else self.storage()
            hx = row["color_hex"].lstrip("#").lower()
            fname = " ".join(x for x in (row["product"], row["color_name"]) if x).strip() or row["material"]
            plan.append({"id": sid, "name": v["name"], "action": "copy", "left_g": round(v["left_g"] + running, 1), "location": where,
                         "vendor": row["brand"] or None, "filament": fname})
            if not apply:
                continue
            vid = None
            if row["brand"]:
                vid = vendors.get(_fold(row["brand"])) or made_vendor.get(_fold(row["brand"]))
                if vid is None:
                    vid = (await self._call("POST", "/vendor", json={"name": row["brand"]})).json()["id"]
                    made_vendor[_fold(row["brand"])] = vendors[_fold(row["brand"])] = vid
            key = (vid, _fold(fname), row["material"], hx, row["diameter"], row["net_g"])
            fid = made_fil.get(key) or find_filament(vid, fname, row["material"], hx, row["diameter"], row["net_g"])
            if fid is None:
                body = {"name": fname, "material": row["material"], "density": DENSITY.get(row["material"].split("-")[0], 1.24), "diameter": row["diameter"],
                        "weight": row["net_g"], "spool_weight": row["empty_g"], "color_hex": hx}
                if vid:
                    body["vendor_id"] = vid
                fid = (await self._call("POST", "/filament", json=body)).json()["id"]
                filaments.append({"id": fid, "name": fname, "material": row["material"], "color_hex": hx, "diameter": row["diameter"], "weight": row["net_g"], "vendor": {"id": vid} if vid else None})
            made_fil[key] = fid
            body = {"filament_id": fid, "initial_weight": row["net_g"], "spool_weight": row["empty_g"], "remaining_weight": min(round(v["left_g"] + running, 1), row["net_g"] * 1.25),
                    "location": where, "comment": row["notes"] or None, "archived": bool(row["archived"])}
            if row["price"] is not None:
                body["price"] = row["price"]
            created = (await self._call("POST", "/spool", json={k: x for k, x in body.items() if x is not None})).json()
            self.db.set_sm_copy(sid, created["id"])
        if apply:
            await self.refresh()
        return {"plan": plan, "applied": apply, "copied": sum(1 for p in plan if p["action"] == "copy"), "skipped": sum(1 for p in plan if p["action"] != "copy")}


class SpoolStore:
    """What the API talks to: the built-in spools or Spoolman, whichever is switched on. Never both."""

    def __init__(self, db, jobs_fn, price_fn, hubs_fn=None, transport=None, now_fn=time.time):
        self.db = db
        self.builtin = Spools(db, jobs_fn, price_fn, now_fn)
        self.sm = SpoolmanService(db, jobs_fn, price_fn, hubs_fn, transport, now_fn)

    def mode(self) -> str:
        return "spoolman" if self.sm.enabled() else "builtin"

    def book(self):
        return self.sm.book() if self.mode() == "spoolman" else self.builtin.book()

    def changed(self) -> None:
        self.builtin.changed()
        self.sm.changed()

    def _managed(self):
        raise ManagedElsewhere("Spools are kept in Spoolman. Add, edit, weigh, archive and delete them there.")

    async def add(self, body):
        return self._managed() if self.mode() == "spoolman" else self.builtin.add(body)

    async def update(self, sid, body):
        return self._managed() if self.mode() == "spoolman" else self.builtin.update(sid, body)

    async def delete(self, sid):
        return self._managed() if self.mode() == "spoolman" else self.builtin.delete(sid)

    async def weigh(self, sid, body):
        return self._managed() if self.mode() == "spoolman" else self.builtin.weigh(sid, body)

    async def load(self, sid, printer_id):
        return await self.sm.load(sid, printer_id) if self.mode() == "spoolman" else self.builtin.load(sid, printer_id)

    async def unload(self, sid):
        return await self.sm.unload(sid) if self.mode() == "spoolman" else self.builtin.unload(sid)

    async def set_print_spool(self, printer_id, job_id, body):
        if self.mode() == "spoolman":
            return await self.sm.set_print_spool(printer_id, job_id, body)
        return self.builtin.set_print_spool(printer_id, job_id, body)

    async def fresh(self, max_age: float = 3.0) -> None:
        """Before a page that shows amounts: make sure Spoolman's numbers are recent."""
        if self.mode() == "spoolman":
            await self.sm.refresh(max_age)
