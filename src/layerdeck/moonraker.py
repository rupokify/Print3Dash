"""A small read-only client for the Moonraker HTTP API.

Only GET requests are made. Nothing here can change the printer's state.
"""
from __future__ import annotations

from typing import Any, Iterable

import httpx


class MoonrakerError(Exception):
    """The printer could not be reached or returned something unexpected."""


class Moonraker:
    def __init__(self, moonraker_url: str, web_url: str, client: httpx.AsyncClient | None = None):
        self.base = moonraker_url.rstrip("/")
        self.web = web_url.rstrip("/")
        self.client = client or httpx.AsyncClient(timeout=8.0)

    async def aclose(self) -> None:
        await self.client.aclose()

    async def get(self, path: str, params: Any = None, timeout: float = 8.0) -> Any:
        try:
            r = await self.client.get(self.base + path, params=params, timeout=timeout)
            r.raise_for_status()
            data = r.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise MoonrakerError(f"{path}: {exc}") from exc
        if isinstance(data, dict) and "result" in data:
            return data["result"]
        return data

    async def server_info(self) -> dict:
        return await self.get("/server/info")

    async def spoolman_reports(self) -> bool | None:
        """True when this printer's Moonraker reports filament use to Spoolman itself, False when it has no Spoolman
        support set up, None when we cannot tell (printer unreachable). Still a plain GET."""
        try:
            data = await self.get("/server/spoolman/status")
        except MoonrakerError as exc:
            return False if "404" in str(exc) else None
        return bool(isinstance(data, dict) and data.get("spoolman_connected"))

    async def history_page(self, start: int = 0, limit: int = 100) -> dict:
        return await self.get("/server/history/list", {"start": start, "limit": limit, "order": "desc"})

    async def history_totals(self) -> dict:
        return await self.get("/server/history/totals")

    async def objects_list(self) -> list[str]:
        return (await self.get("/printer/objects/list")).get("objects", [])

    async def query(self, objects: Iterable[str]) -> dict:
        """Query printer objects. Returns the 'status' mapping; objects that don't exist are omitted."""
        params = [(name, "") for name in objects]
        result = await self.get("/printer/objects/query", params)
        return result.get("status", {})

    async def files(self, root: str = "gcodes") -> list[dict]:
        return await self.get("/server/files/list", {"root": root})

    async def webcams(self) -> list[dict]:
        return (await self.get("/server/webcams/list")).get("webcams", [])

    def web_join(self, path: str) -> str:
        if path.startswith("http://") or path.startswith("https://"):
            return path
        return self.web + (path if path.startswith("/") else "/" + path)

    def file_url(self, root: str, relative_path: str) -> str:
        return f"{self.base}/server/files/{root}/{relative_path}"
