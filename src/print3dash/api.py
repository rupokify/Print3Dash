"""The web API and the dashboard's static files."""
from __future__ import annotations

import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Callable

import httpx
from urllib.parse import quote, urlparse

from fastapi import Body, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import __version__
from .auth import COOKIE, SESSION_SECONDS, Auth, AuthError
from .analytics import build_overview, build_prints, downsample, heaviest, job_view, layer_ranges, match_timelapse
from .config import Settings
from .db import Database
from .fleet import Fleet, FleetError
from .hub import BLOCKED_RAW, Hub
from .moonraker import Moonraker, MoonrakerError
from .spoolman import SpoolStore, SpoolmanError, norm_url
from .spools import ManagedElsewhere, SpoolError

STATIC = Path(__file__).parent / "static"


def create_app(settings: Settings, db: Database | None = None, mr_factory: Callable[[str], Moonraker] | None = None,
               run_background: bool = True, sm_transport=None) -> FastAPI:
    db = db or Database(settings.db_path)
    fleet = Fleet(settings, db, mr_factory)
    if not run_background:
        fleet.seed_from_environment()
        for row in db.printers():
            fleet._start_hub(row)  # hubs exist (so the API can be tested) but no background tasks run
    auth = Auth(db, settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if run_background:
            fleet.start()
            spools.sm.start()
        yield
        if run_background:
            await spools.sm.stop()
            await fleet.stop()

    app = FastAPI(title="Print3Dash", version=__version__, lifespan=lifespan)
    app.state.fleet = fleet
    app.state.auth = auth

    OPEN_API = {"/api/health"}

    @app.middleware("http")
    async def guard(request: Request, call_next):
        path = request.url.path
        # Cross-site writes: browsers send Origin on them. Refuse when it isn't this site.
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            if origin and urlparse(origin).netloc != request.headers.get("host", ""):
                return JSONResponse({"detail": "Cross-site request refused"}, status_code=403)
        if auth.enabled and path.startswith("/api/") and not path.startswith("/api/auth/") and path not in OPEN_API:
            if not auth.session_user(request):
                return JSONResponse({"detail": "Not signed in", "setup": not auth.has_user()}, status_code=401)
        response = await call_next(request)
        if path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        return response

    def _client_ip(request: Request) -> str:
        return request.client.host if request.client else "unknown"

    def _secure(request: Request) -> bool:
        return request.url.scheme == "https" or request.headers.get("x-forwarded-proto", "") == "https"

    def _sign_in(response: JSONResponse, request: Request, username: str) -> None:
        token = auth.new_session(username)
        response.set_cookie(COOKIE, token, max_age=SESSION_SECONDS, httponly=True, samesite="lax", secure=_secure(request), path="/")

    # ---- login
    @app.get("/api/auth/status")
    async def auth_status(request: Request):
        user = auth.session_user(request) if auth.enabled else None
        return {"enabled": auth.enabled, "setup_needed": auth.enabled and not auth.has_user(),
                "authenticated": (not auth.enabled) or bool(user), "username": user or ""}

    @app.post("/api/auth/setup")
    async def auth_setup(request: Request, body: dict = Body(...)):
        if not auth.enabled:
            raise HTTPException(400, "Login is turned off")
        if auth.has_user():
            raise HTTPException(409, "An account already exists. Sign in instead.")
        try:
            auth.set_account(str(body.get("username", "")), str(body.get("password", "")))
        except AuthError as exc:
            raise HTTPException(400, str(exc))
        resp = JSONResponse({"ok": True})
        _sign_in(resp, request, auth.username())
        return resp

    @app.post("/api/auth/login")
    async def auth_login(request: Request, body: dict = Body(...)):
        if not auth.enabled:
            raise HTTPException(400, "Login is turned off")
        ip = _client_ip(request)
        wait = auth.retry_after(ip)
        if wait:
            return JSONResponse({"detail": f"Too many attempts. Try again in {wait} seconds."}, status_code=429,
                                headers={"Retry-After": str(wait)})
        username, password = str(body.get("username", "")), str(body.get("password", ""))
        if not auth.check_login(username, password):
            auth.record_failure(ip)
            raise HTTPException(401, "Wrong user name or password.")
        auth.clear_failures(ip)
        resp = JSONResponse({"ok": True})
        _sign_in(resp, request, auth.username())
        return resp

    @app.post("/api/auth/logout")
    async def auth_logout(request: Request):
        auth.revoke(auth.token_of(request))
        resp = JSONResponse({"ok": True})
        resp.delete_cookie(COOKIE, path="/")
        return resp

    @app.post("/api/auth/password")
    async def auth_password(request: Request, body: dict = Body(...)):
        user = auth.session_user(request)
        if not user:
            raise HTTPException(401, "Not signed in")
        ip = _client_ip(request)
        wait = auth.retry_after(ip)
        if wait:
            return JSONResponse({"detail": f"Too many attempts. Try again in {wait} seconds."}, status_code=429)
        if not auth.check_login(user, str(body.get("current", ""))):
            auth.record_failure(ip)
            raise HTTPException(403, "Your current password is wrong.")
        try:
            auth.set_account(str(body.get("username") or user), str(body.get("new", "")))
        except AuthError as exc:
            raise HTTPException(400, str(exc))
        auth.revoke_others(auth.token_of(request))  # sign out every other device
        return {"ok": True}

    # ---- helpers
    def hub_for(printer: int | None) -> Hub:
        hub = fleet.get(printer)
        if hub is None:
            raise HTTPException(404, "No such printer")
        return hub

    def prefs() -> dict:
        s = db.settings()
        return {"record_interval": max(2, min(60, int(float(s.get("record_interval", "5"))))),
                "price_per_kg": float(s.get("price_per_kg", "20")), "currency": s.get("currency", "$")}

    def jobs_with_live(printer: int | None) -> list[dict]:
        """The printer only records a job's filament when it ends; use the live number for jobs still running."""
        out = []
        for j in db.jobs(printer):
            hub = fleet.hubs.get(j["printer_id"])
            lv = hub.live if hub else None
            if j.get("status") == "in_progress" and lv and lv.get("state") in ("printing", "paused"):
                j = {**j, "filament_used_mm": lv.get("filament_mm") or j.get("filament_used_mm") or 0.0,
                     "print_duration": lv.get("print_duration") or j.get("print_duration") or 0.0}
            out.append(j)
        return out

    spools = SpoolStore(db, lambda: jobs_with_live(None), lambda: prefs()["price_per_kg"], hubs_fn=lambda: fleet.hubs, transport=sm_transport)
    app.state.spools = spools

    def spool_checked(pid: int, lv: dict) -> dict | None:
        """The spool on this printer, and whether it holds enough for the print that is running."""
        book = spools.book()
        sp = book.brief(book.on_printer.get(pid))
        if not sp:
            return None
        job = lv.get("job") or {}
        if job.get("id") and job.get("est_grams") and job.get("extruded_grams") is not None:
            need = max(job["est_grams"] - job["extruded_grams"], 0.0)   # the part already printed is already off the spool
            sp = {**sp, "need_g": round(need, 1), "short_g": round(max(need - sp["left_g"], 0.0), 1)}
        return sp

    def card(hub: Hub) -> dict:
        row = hub.printer
        lv = hub.live_view()
        if lv.get("connected") is False:
            status = "connecting" if hub.live_ts == 0 and not hub.error else "offline"
        elif lv.get("state") in ("printing", "paused"):
            status = lv["state"]
        else:
            status = "idle"
        imp = hub.progress
        last = None
        done = [j for j in db.jobs(hub.pid) if j["status"] != "in_progress"][:1]
        if done:
            v = job_view(done[0])
            last = {"id": v["id"], "name": v["name"], "start": v["start"], "group": v["group"], "grams": v["grams"],
                    "duration": v["duration"], "thumb": v["thumb"], "material": v["material"]}
        job = lv.get("job")
        return {
            "id": hub.pid, "name": row["name"], "address": row["address"], "color": row["color"], "record": bool(row["record"]),
            "status": status, "connected": bool(lv.get("connected")), "error": lv.get("error"), "updated": lv.get("updated"),
            "progress": round((lv.get("progress") or 0) * 100) if status in ("printing", "paused") else None,
            "filename": lv.get("filename") if status in ("printing", "paused") else None,
            "job": job, "layer": lv.get("layer"), "total_layers": lv.get("total_layers"),
            "nozzle": lv.get("nozzle"), "bed": lv.get("bed"), "last_print": last,
            "last_seen": hub.live_ts or None, "spool": spool_checked(hub.pid, lv),
            "import": {"state": imp["state"], "pct": imp["pct"]} if not row.get("import_done") or imp["state"] == "running" else {"state": "done", "pct": 100},
        }

    # ---- basics
    @app.get("/api/health")
    async def health():
        return {"ok": True, "version": __version__}

    @app.get("/api/settings")
    async def get_settings():
        return {**prefs(), "read_only": settings.read_only, "version": __version__, "printers": len(db.printers()),
                "spools": (lambda b: sum(1 for i in b.rows if not b.rows[i]["archived"]))(spools.book()), "spool_mode": spools.mode()}

    @app.put("/api/settings")
    async def put_settings(body: dict = Body(...)):
        if "record_interval" in body:
            db.set_setting("record_interval", str(max(2, min(60, int(body["record_interval"])))))
        if "price_per_kg" in body:
            price = float(body["price_per_kg"])
            if price < 0 or price > 10000:
                raise HTTPException(400, "price_per_kg out of range")
            db.set_setting("price_per_kg", str(price))
        if "currency" in body:
            db.set_setting("currency", str(body["currency"]).strip()[:5] or "$")
        return await get_settings()

    # ---- printers
    @app.get("/api/printers")
    async def printers():
        return {"printers": [card(h) for h in fleet.all()]}

    @app.post("/api/printers/test")
    async def printers_test(body: dict = Body(...)):
        try:
            return await fleet.test(str(body.get("address", "")))
        except FleetError as exc:
            raise HTTPException(400, str(exc))

    @app.post("/api/printers")
    async def printers_add(body: dict = Body(...)):
        try:
            row = fleet.add(str(body.get("name", "")), str(body.get("address", "")), body.get("color"), bool(body.get("record")))
        except FleetError as exc:
            raise HTTPException(400, str(exc))
        return card(fleet.hubs[row["id"]])

    @app.patch("/api/printers/{printer_id}")
    async def printers_update(printer_id: int, body: dict = Body(...)):
        fields = {k: body[k] for k in ("name", "address", "color", "record") if k in body}
        if "color" in fields and not (isinstance(fields["color"], str) and len(fields["color"]) == 7 and fields["color"].startswith("#")):
            raise HTTPException(400, "Colour must look like #FF7A2F")
        before = db.printer(printer_id)
        try:
            row = fleet.update(printer_id, **fields)
        except FleetError as exc:
            raise HTTPException(400, str(exc))
        if before and "name" in fields and before["name"] != row["name"]:
            await spools.sm.printer_renamed(before["name"], row["name"])
        return card(fleet.hubs[row["id"]]) if row["id"] in fleet.hubs else {"id": row["id"], "name": row["name"]}

    @app.delete("/api/printers/{printer_id}")
    async def printers_delete(printer_id: int):
        if not db.printer(printer_id):
            raise HTTPException(404, "No such printer")
        await spools.sm.printer_removed(printer_id)
        await fleet.remove(printer_id)
        spools.changed()
        return {"ok": True}

    @app.get("/api/printers/{printer_id}/import")
    async def import_progress(printer_id: int):
        return hub_for(printer_id).import_view()

    @app.post("/api/printers/{printer_id}/import/retry")
    async def import_retry(printer_id: int):
        hub_for(printer_id).retry_import()
        return {"ok": True}

    # ---- live and history (per printer: ?printer=<id>, the first printer when omitted)
    @app.get("/api/live")
    async def live(printer: int | None = None):
        hub = hub_for(printer)
        lv = hub.live_view()
        lv["spool"] = spool_checked(hub.pid, lv)
        return lv

    @app.get("/api/overview")
    async def overview(printer: int | None = None, days: int = Query(30, ge=7, le=365)):
        hub = hub_for(printer)
        price = prefs()["price_per_kg"]
        jobs = jobs_with_live(hub.pid)
        data = build_overview(jobs, days=days, price_per_kg=price)
        data["heaviest"] = heaviest([j for j in jobs if j["status"] != "in_progress"], 5, price)
        data["synced"] = hub.synced
        data["last_sync"] = hub.last_sync
        return data

    @app.get("/api/prints")
    async def prints(printer: str | None = None, sort: str = "date", material: str | None = None,
                     limit: int = Query(50, ge=1, le=500)):
        pid = None if printer == "all" else (int(printer) if printer else hub_for(None).pid)
        price = prefs()["price_per_kg"]
        jobs = jobs_with_live(pid)
        mats = sorted({(j.get("filament_type") or "Unknown").upper() for j in jobs})
        rows = build_prints(jobs, sort, material, limit, price, db.sample_job_keys())
        names = {r["id"]: r for r in db.printers()}
        for r in rows:
            p = names.get(r["printer_id"]) or {}
            r["printer"] = p.get("name", "")
            r["printer_color"] = p.get("color", "#7A8699")
        return {"prints": rows, "materials": mats}

    def lap_info(lap):
        return {"name": lap["name"], "url": lap["url"], "thumb": lap["thumb"], "size": lap["size"]} if lap else None

    @app.get("/api/prints/{job_id}")
    async def print_detail(job_id: str, printer: int | None = None):
        hub = hub_for(printer)
        job = db.job(hub.pid, job_id)
        if not job:
            raise HTTPException(404, "Unknown print")
        lv = hub.live
        if job.get("status") == "in_progress" and lv and lv.get("state") in ("printing", "paused"):
            job = {**job, "filament_used_mm": lv.get("filament_mm") or job.get("filament_used_mm") or 0.0,
                   "print_duration": lv.get("print_duration") or job.get("print_duration") or 0.0}
        price = prefs()["price_per_kg"]
        view = job_view(job, price)
        book = spools.book()
        sid = book.by_job.get((hub.pid, str(job_id)))
        spool = book.brief(sid)
        if spool:
            spool = {**spool, "grams": view["grams"], "after_g": round(max(book.after_job(sid, job), 0.0), 1)}
            view["cost"] = round(view["grams"] / 1000 * book.per_kg(sid), 2)
        view["per_kg"] = round(book.per_kg(sid), 2)
        view["cost_from_spool"] = bool(spool and spool.get("per_kg") is not None)
        choices = [book.brief(i) for i in book.rows if not book.rows[i]["archived"] or i == sid]
        samples = db.samples(hub.pid, job_id)
        recorded = len(samples) >= 2
        events = []
        if job.get("start_time"):
            events.append({"t": job["start_time"], "text": "Print started", "source": "history"})
        if recorded:
            hot = next((s for s in samples if s["nozzle_target"] and s["nozzle"] and s["nozzle"] >= s["nozzle_target"] - 2), None)
            if hot and job.get("start_time"):
                events.append({"t": job["start_time"] + hot["t"], "text": f"Nozzle reached {round(hot['nozzle'])}°", "source": "recorded"})
        if job.get("end_time"):
            events.append({"t": job["end_time"], "text": {"completed": "Print finished", "cancelled": "Print cancelled"}.get(job["status"], "Print stopped"),
                           "source": "history"})
        ranges = layer_ranges(samples)
        ratio = (job["est_weight_g"] / job["est_length_mm"]) if job.get("est_weight_g") and job.get("est_length_mm") else None
        for r in ranges:
            r["grams"] = round(r["mm"] * ratio, 1) if ratio else None
        return {
            "print": view, "printer": {"id": hub.pid, "name": hub.printer["name"], "color": hub.printer["color"]},
            "meta": {k: job.get(k) for k in ("layer_height", "nozzle", "slicer", "slicer_version", "filament_name", "size", "est_length_mm")},
            "recorded": recorded, "samples": downsample(samples, 300) if recorded else [],
            "layer_ranges": ranges, "events": events,
            "timelapse": lap_info(match_timelapse(job, await hub.timelapses())),
            "spool": {"used": spool, "manual": (hub.pid, str(job_id)) in book.manual, "choices": choices,
                      "loaded_here": book.brief(book.on_printer.get(hub.pid))},
        }

    @app.put("/api/prints/{job_id}/spool")
    async def print_spool(job_id: str, printer: int | None = None, body: dict = Body(...)):
        hub = hub_for(printer)
        if not db.job(hub.pid, job_id):
            raise HTTPException(404, "Unknown print")
        try:
            await spools.set_print_spool(hub.pid, job_id, body)
        except (KeyError, ValueError, TypeError):
            raise HTTPException(400, "Unknown spool")
        except SpoolmanError as exc:
            raise HTTPException(502, str(exc))
        return {"ok": True}

    # ---- spools: the built-in ones, or Spoolman's, whichever is switched on. Nothing here ever reaches a printer.
    async def guard(coro):
        try:
            return await coro
        except ManagedElsewhere as exc:
            raise HTTPException(409, str(exc))
        except SpoolError as exc:
            raise HTTPException(400, str(exc))
        except KeyError:
            raise HTTPException(404, "No such spool or printer")
        except SpoolmanError as exc:
            raise HTTPException(502, str(exc))

    def printer_rows(book):
        return [{"id": p["id"], "name": p["name"], "color": p["color"], "spool": book.on_printer.get(p["id"])} for p in db.printers()]

    def sm_info():
        return spools.sm.status() if spools.mode() == "spoolman" else None

    @app.get("/api/spools")
    async def spools_list():
        await spools.fresh()
        book = spools.book()
        return {"spools": [book.view(i) for i in book.rows], "totals": book.totals(), "printers": printer_rows(book),
                "mode": spools.mode(), "spoolman": sm_info()}

    @app.post("/api/spools")
    async def spools_add(body: dict = Body(...)):
        sid = await guard(spools.add(body))
        return spools.book().view(sid)

    @app.get("/api/spools/{spool_id}")
    async def spools_get(spool_id: int):
        await spools.fresh()
        book = spools.book()
        if spool_id not in book.rows:
            raise HTTPException(404, "No such spool")
        adjusts = [{"ts": a["ts"], "delta_g": a["delta_g"], "kind": a["kind"], "scale_g": a["scale_g"]} for a in book.adjusts.get(spool_id, [])]
        return {"spool": book.view(spool_id), "prints": list(reversed(book.prints_of(spool_id))), "adjusts": adjusts,
                "series": book.series(spool_id), "printers": printer_rows(book), "totals": book.totals(), "mode": spools.mode(), "spoolman": sm_info()}

    @app.patch("/api/spools/{spool_id}")
    async def spools_update(spool_id: int, body: dict = Body(...)):
        await guard(spools.update(spool_id, body))
        return spools.book().view(spool_id)

    @app.delete("/api/spools/{spool_id}")
    async def spools_delete(spool_id: int):
        await guard(spools.delete(spool_id))
        return {"ok": True}

    @app.post("/api/spools/{spool_id}/load")
    async def spools_load(spool_id: int, body: dict = Body(...)):
        try:
            printer_id = int(body.get("printer_id"))
        except (TypeError, ValueError):
            raise HTTPException(400, "Choose a printer")
        await guard(spools.load(spool_id, printer_id))
        return spools.book().view(spool_id)

    @app.post("/api/spools/{spool_id}/unload")
    async def spools_unload(spool_id: int):
        await guard(spools.unload(spool_id))
        return spools.book().view(spool_id)

    @app.post("/api/spools/{spool_id}/weigh")
    async def spools_weigh(spool_id: int, body: dict = Body(...)):
        result = await guard(spools.weigh(spool_id, body))
        return {**result, "spool": spools.book().view(spool_id)}

    # ---- where the spools live (built in, or Spoolman) and the copy-in
    def spoolman_view():
        sm = spools.sm
        copied = db.sm_copy_map()
        return {**sm.status(), "mode": spools.mode(), "builtin_spools": sum(1 for s in db.spools() if s["id"] not in copied)}

    @app.get("/api/spoolman")
    async def spoolman_get():
        if spools.mode() == "spoolman":
            await spools.sm.refresh(max_age=5)
        return spoolman_view()

    @app.post("/api/spoolman/test")
    async def spoolman_test(body: dict = Body(...)):
        return await guard(spools.sm.probe(str(body.get("url", ""))))

    @app.put("/api/spoolman")
    async def spoolman_put(body: dict = Body(...)):
        sm = spools.sm
        mode = body.get("mode", spools.mode())
        if mode not in ("builtin", "spoolman"):
            raise HTTPException(400, "Choose built in or Spoolman")
        url = sm.url()
        if "url" in body:
            url = norm_url(str(body["url"])) if str(body["url"]).strip() else ""
        if mode == "spoolman":
            if not url:
                raise HTTPException(400, "Type the address of your Spoolman first")
            await guard(sm.probe(url))
        if "url" in body:
            db.set_setting("spoolman_url", url)
        if "storage" in body:
            db.set_setting("spoolman_storage", (str(body["storage"]).strip() or "Shelf")[:40])
        if "report" in body:
            db.set_setting("spoolman_report", "1" if body["report"] else "0")
        db.set_setting("spool_mode", mode)
        spools.changed()
        if mode == "spoolman":
            await sm.refresh()
        return spoolman_view()

    @app.post("/api/spoolman/copy-in")
    async def spoolman_copy_in(body: dict = Body(...)):
        result = await guard(spools.sm.copy_in(spools.builtin, bool(body.get("apply"))))
        spools.changed()
        return result

    @app.get("/api/fleet")
    async def fleet_summary(days: int = Query(30, ge=7, le=365)):
        price = prefs()["price_per_kg"]
        jobs = jobs_with_live(None)
        o = build_overview(jobs, days=days, price_per_kg=price)
        rows = db.printers()
        usage = []
        for r in rows:
            mine = [j for j in jobs if j["printer_id"] == r["id"]]
            ov = build_overview(mine, days=days, price_per_kg=price)
            usage.append({"id": r["id"], "name": r["name"], "color": r["color"], "grams": ov["kpis"]["grams"],
                          "success_rate": ov["kpis"]["success_rate"], "finished": ov["kpis"]["finished"]})
        return {"kpis": o["kpis"], "series": o["series"], "usage": usage, "days": days}

    # ---- printer details
    @app.get("/api/advanced")
    async def advanced(printer: int | None = None):
        hub = hub_for(printer)
        try:
            data = await hub.advanced()
        except MoonrakerError as exc:
            raise HTTPException(502, f"Printer unreachable: {exc}")
        prefs_ = {**prefs(), "record": bool(hub.printer["record"])}
        return {**data, "recording": prefs_, "printer": {"id": hub.pid, "name": hub.printer["name"], "address": hub.printer["address"],
                                                         "color": hub.printer["color"]}}

    @app.get("/api/raw")
    async def raw(object: str = Query(..., min_length=1, max_length=80), printer: int | None = None):
        if object in BLOCKED_RAW:
            raise HTTPException(403, "This object is hidden")
        try:
            return {"object": object, "data": await hub_for(printer).raw(object)}
        except MoonrakerError as exc:
            raise HTTPException(502, str(exc))

    # ---- proxies (the browser never needs to reach a printer directly)
    @app.get("/api/thumb")
    async def thumb(path: str = Query(..., min_length=1, max_length=300), printer: int | None = None):
        if ".." in path or path.startswith("/"):
            raise HTTPException(400, "Invalid path")
        data = await hub_for(printer).cached_thumb(path)
        if data is None:
            raise HTTPException(404, "No thumbnail")
        return Response(data, media_type="image/png", headers={"Cache-Control": "private, max-age=86400"})

    @app.get("/api/camera/snapshot")
    async def snapshot(printer: int | None = None):
        hub = hub_for(printer)
        _, snap = await hub.webcam_urls()
        try:
            r = await hub.mr.client.get(snap, timeout=6)
            r.raise_for_status()
        except httpx.HTTPError:
            raise HTTPException(502, "Camera unavailable")
        return Response(r.content, media_type=r.headers.get("content-type", "image/jpeg"), headers={"Cache-Control": "no-store"})

    @app.get("/api/camera/stream")
    async def stream(printer: int | None = None):
        hub = hub_for(printer)
        url, _ = await hub.webcam_urls()
        client = httpx.AsyncClient(timeout=httpx.Timeout(10.0, read=None))
        req = client.build_request("GET", url)
        try:
            upstream = await client.send(req, stream=True)
        except httpx.HTTPError:
            await client.aclose()
            raise HTTPException(502, "Camera unavailable")

        async def body():
            try:
                async for chunk in upstream.aiter_raw():
                    yield chunk
            finally:
                await upstream.aclose()
                await client.aclose()

        return StreamingResponse(body(), media_type=upstream.headers.get("content-type", "multipart/x-mixed-replace"),
                                 headers={"Cache-Control": "no-store"})

    @app.get("/api/timelapse/{name}")
    async def timelapse(name: str, request: Request, printer: int | None = None):
        hub = hub_for(printer)
        if "/" in name or "\\" in name or ".." in name or not name.lower().endswith((".mp4", ".jpg")):
            raise HTTPException(400, "Invalid file name")
        headers = {}
        if request.headers.get("range"):
            headers["Range"] = request.headers["range"]
        client = httpx.AsyncClient(timeout=httpx.Timeout(10.0, read=60.0))
        try:
            upstream = await client.send(client.build_request("GET", hub.mr.file_url("timelapse", quote(name)), headers=headers), stream=True)
        except httpx.HTTPError:
            await client.aclose()
            raise HTTPException(502, "Printer unreachable")
        if upstream.status_code >= 400:
            await upstream.aclose()
            await client.aclose()
            raise HTTPException(404, "No such file")
        keep = {k: v for k, v in upstream.headers.items() if k.lower() in ("content-type", "content-length", "content-range", "accept-ranges")}

        async def body():
            try:
                async for chunk in upstream.aiter_raw():
                    yield chunk
            finally:
                await upstream.aclose()
                await client.aclose()

        return StreamingResponse(body(), status_code=upstream.status_code, headers=keep)

    # ---- dashboard
    app.mount("/assets", StaticFiles(directory=STATIC), name="assets")

    @app.get("/favicon.ico", include_in_schema=False)
    async def favicon():
        # browsers ask for this by name, signed in or not; without it they would be handed the HTML page
        return FileResponse(STATIC / "favicon.ico", media_type="image/x-icon", headers={"Cache-Control": "public, max-age=86400"})

    @app.get("/{full_path:path}")
    async def spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(404)
        return FileResponse(STATIC / "index.html")

    return app
