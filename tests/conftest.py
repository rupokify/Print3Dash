import httpx
import pytest

from print3dash.config import Settings
from print3dash.db import Database
from print3dash.moonraker import Moonraker, MoonrakerError


@pytest.fixture
def db():
    return Database(":memory:")


@pytest.fixture
def settings(tmp_path):
    return Settings(printer="", data_dir=tmp_path, auth_enabled=False)


class FakeMoonraker(Moonraker):
    """A printer that answers from memory. Set .fail to make it unreachable, .pages to give it history."""

    def __init__(self, address="10.0.0.1"):
        png = httpx.MockTransport(lambda req: httpx.Response(200, content=b"\x89PNG-fake", headers={"content-type": "image/png"}))
        super().__init__(f"http://{address}:7125", f"http://{address}", httpx.AsyncClient(transport=png))
        self.pages: list[dict] = []
        self.fail = False
        self.fail_on_page: int | None = None
        self.page_calls = 0

    def _check(self):
        if self.fail:
            raise MoonrakerError("/x: timed out")

    async def server_info(self):
        self._check()
        return {"klippy_state": "ready", "api_version_string": "1.4.0"}

    async def history_totals(self):
        self._check()
        return {"job_totals": {"total_jobs": len(self.pages)}}

    async def history_page(self, start=0, limit=100):
        self._check()
        self.page_calls += 1
        if self.fail_on_page is not None and self.page_calls == self.fail_on_page:
            raise MoonrakerError("/server/history/list: connection lost")
        return {"count": len(self.pages), "jobs": self.pages[start:start + limit]}

    async def objects_list(self):
        self._check()
        return []

    async def query(self, objects):
        self._check()
        return {}

    async def files(self, root="gcodes"):
        self._check()
        if root == "timelapse":
            return getattr(self, "laps", [{"path": "t1.mp4", "size": 10, "modified": 1}, {"path": "t1.jpg", "size": 1, "modified": 1}])
        return [{"path": "a.gcode", "size": 5, "modified": 1}, {"path": "b.gcode", "size": 6, "modified": 2}]

    async def webcams(self):
        self._check()
        return [{"enabled": True, "stream_url": "/webcam/?action=stream", "snapshot_url": "/webcam/?action=snapshot"}]

    async def get(self, path, params=None, timeout=8.0):
        self._check()
        return {}

    async def aclose(self):
        await self.client.aclose()


@pytest.fixture
def fake_factory():
    """Returns (factory, made): every printer address gets its own FakeMoonraker, kept in `made`."""
    made: dict[str, FakeMoonraker] = {}

    def factory(address):
        made.setdefault(address, FakeMoonraker(address))
        return made[address]

    return factory, made


def history_item(job_id="000001", filename="vase.gcode.3mf", status="completed", start=1_800_000_000.0, used=4398.25,
                 est_len=4200.0, est_w=12.52, ftype="PETG", duration=2204.0, thumb=".thumbs/vase.gcode/plate_1.png"):
    """Shaped like an entry of Moonraker's /server/history/list."""
    return {
        "job_id": job_id, "filename": filename, "status": status,
        "start_time": start, "end_time": start + duration if status != "in_progress" else None,
        "print_duration": duration, "total_duration": duration + 100, "filament_used": used,
        "metadata": {
            "estimated_time": 2613, "filament_weight_total": est_w, "filament_total": est_len, "nozzle_diameter": 0.4,
            "layer_height": "0.2", "filament_type": ftype, "filament_name": f"QIDI {ftype}", "slicer": "QIDIStudio",
            "slicer_version": "02.07.02.73", "size": 266356,
            "thumbnails": [{"width": 512, "height": 512, "relative_path": thumb}] if thumb else [],
        },
    }
