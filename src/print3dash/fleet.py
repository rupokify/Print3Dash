"""All the printers: one Hub each, created from the database and started together."""
from __future__ import annotations

import asyncio
import logging
import shutil
import time
from typing import Callable

import httpx

from .config import Settings, normalise_printer
from .db import Database
from .hub import Hub
from .moonraker import Moonraker, MoonrakerError

log = logging.getLogger("print3dash")
MAX_PRINTERS = 24


class FleetError(Exception):
    """Something the user can fix, such as a duplicate address."""


class Fleet:
    def __init__(self, settings: Settings, db: Database, mr_factory: Callable[[str], Moonraker] | None = None):
        self.settings, self.db = settings, db
        self.mr_factory = mr_factory
        self.hubs: dict[int, Hub] = {}
        self.running = False

    # ---- lifecycle
    def _new_hub(self, row: dict) -> Hub:
        mr = self.mr_factory(row["address"]) if self.mr_factory else None
        return Hub(self.settings, self.db, row, mr)

    def seed_from_environment(self) -> None:
        """PRINT3DASH_PRINTER sets up the first printer, so Docker users can skip the welcome screen."""
        addr = self.settings.printer.strip()
        if not addr:
            return
        rows = self.db.printers()
        if not rows:
            self.db.add_printer("Printer", addr)
        elif len(rows) == 1 and not rows[0]["address"]:  # a printer carried over from an older version
            self.db.update_printer(rows[0]["id"], address=addr)

    def start(self) -> None:
        self.seed_from_environment()
        self.running = True
        for row in self.db.printers():
            self._start_hub(row)

    def _start_hub(self, row: dict) -> Hub | None:
        if not row["address"]:
            return None
        try:
            hub = self._new_hub(row)
        except ValueError as exc:
            log.warning("printer %s has a bad address: %s", row["name"], exc)
            return None
        self.hubs[row["id"]] = hub
        if self.running:
            hub.start()
        return hub

    async def stop(self) -> None:
        self.running = False
        await asyncio.gather(*(h.stop() for h in self.hubs.values()), return_exceptions=True)

    # ---- access
    def get(self, printer_id: int | None) -> Hub | None:
        if printer_id is None:
            rows = self.db.printers()
            printer_id = rows[0]["id"] if rows else None
        return self.hubs.get(printer_id) if printer_id is not None else None

    def all(self) -> list[Hub]:
        return [self.hubs[r["id"]] for r in self.db.printers() if r["id"] in self.hubs]

    # ---- changes
    def add(self, name: str, address: str, color: str | None, record: bool) -> dict:
        name, address = (name or "").strip(), (address or "").strip()
        if not name or len(name) > 40:
            raise FleetError("Give the printer a name of 1 to 40 characters.")
        try:
            moon, _ = normalise_printer(address)
        except ValueError as exc:
            raise FleetError(str(exc))
        if len(self.db.printers()) >= MAX_PRINTERS:
            raise FleetError(f"This version supports up to {MAX_PRINTERS} printers.")
        for r in self.db.printers():
            if r["address"] and normalise_printer(r["address"])[0] == moon:
                raise FleetError(f"That address is already added as {r['name']}.")
        pid = self.db.add_printer(name, address, color, record)
        row = self.db.printer(pid)
        self._start_hub(row)
        return row

    def update(self, printer_id: int, **fields) -> dict:
        row = self.db.printer(printer_id)
        if not row:
            raise FleetError("Unknown printer")
        if "name" in fields:
            fields["name"] = (fields["name"] or "").strip()
            if not fields["name"] or len(fields["name"]) > 40:
                raise FleetError("Give the printer a name of 1 to 40 characters.")
        address_changed = "address" in fields and fields["address"].strip() != row["address"]
        if address_changed:
            fields["address"] = fields["address"].strip()
            try:
                moon, _ = normalise_printer(fields["address"])
            except ValueError as exc:
                raise FleetError(str(exc))
            for r in self.db.printers():
                if r["id"] != printer_id and r["address"] and normalise_printer(r["address"])[0] == moon:
                    raise FleetError(f"That address is already added as {r['name']}.")
        self.db.update_printer(printer_id, **fields)
        row = self.db.printer(printer_id)
        hub = self.hubs.get(printer_id)
        if address_changed:
            if hub:
                asyncio.ensure_future(hub.stop())
                self.hubs.pop(printer_id, None)
            self._start_hub(row)
        elif hub:
            hub.update_printer(row)
        return row

    async def remove(self, printer_id: int) -> None:
        hub = self.hubs.pop(printer_id, None)
        if hub:
            await hub.stop()
            hub.forget_cache()
        self.db.delete_printer(printer_id)
        shutil.rmtree(self.settings.data_dir / "thumbs" / str(printer_id), ignore_errors=True)

    # ---- try an address before saving it
    async def test(self, address: str) -> dict:
        try:
            moon, web = normalise_printer(address)
        except ValueError as exc:
            raise FleetError(str(exc))
        mr = self.mr_factory(address) if self.mr_factory else Moonraker(moon, web, httpx.AsyncClient(timeout=6.0))
        try:
            info = await mr.server_info()
            result = {"ok": True, "klippy_state": info.get("klippy_state"), "moonraker_api": info.get("api_version_string"),
                      "camera": False, "timelapses": 0, "files": 0, "prints": 0}
            for key, call in (("camera", lambda: mr.webcams()), ("prints", lambda: mr.history_totals()),
                              ("files", lambda: mr.files("gcodes")), ("timelapses", lambda: mr.files("timelapse"))):
                try:
                    data = await call()
                except MoonrakerError:
                    continue
                if key == "camera":
                    result["camera"] = any(c.get("enabled", True) for c in data)
                elif key == "prints":
                    result["prints"] = int((data.get("job_totals") or {}).get("total_jobs") or 0)
                elif key == "files":
                    result["files"] = len(data)
                else:
                    result["timelapses"] = sum(1 for f in data if f.get("path", "").endswith(".mp4"))
            return result
        except MoonrakerError as exc:
            raise FleetError(_friendly(str(exc), moon))
        finally:
            await mr.aclose()


def _friendly(message: str, moonraker_url: str) -> str:
    low = message.lower()
    host = moonraker_url.split("//", 1)[-1]
    if "timed out" in low or "timeout" in low:
        return f"Can't reach {host}. The connection timed out. Check that the printer is on, that the address is right, and that Moonraker answers on port 7125."
    if "refused" in low:
        return f"{host} refused the connection. The printer is reachable, but Moonraker isn't answering on that port. Try adding the port, like 192.168.1.50:7125."
    if "name or service" in low or "nodename" in low or "getaddrinfo" in low:
        return f"Can't find {host}. Check the spelling, or use the printer's IP address."
    return f"Can't reach {host}: {message}"
