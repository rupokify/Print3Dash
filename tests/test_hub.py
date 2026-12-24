import asyncio
import time

from print3dash.db import job_from_history
from print3dash.hub import Hub, normalise_live

from conftest import FakeMoonraker, history_item

PRINTING = {"print_stats": {"state": "printing", "filament_used": 120.0, "info": {"current_layer": 3, "total_layer": 50}},
            "extruder": {"temperature": 249.0, "target": 250.0}, "heater_bed": {"temperature": 80.0, "target": 80.0},
            "heater_generic chamber": {"temperature": 35.0}, "gcode_move": {"speed": 3000, "speed_factor": 1.0}}


def hub_for(settings, db, record=False, mr=None):
    pid = db.add_printer("Test", "10.0.0.1", record=record)
    return Hub(settings, db, db.printer(pid), mr or FakeMoonraker())


def test_normalise_live_handles_missing_objects():
    lv = normalise_live({})
    assert lv["state"] == "standby" and lv["nozzle"]["temp"] is None


def test_normalise_live_speed():
    assert normalise_live(PRINTING)["speed_mms"] == 50.0


async def test_sync_pages_through_full_history(settings, db):
    mr = FakeMoonraker()
    mr.pages = [history_item(f"{i:06d}", f"p{i}.gcode") for i in range(1, 251)]
    hub = hub_for(settings, db, mr=mr)
    assert await hub.sync_history(full=True) == 250
    assert db.job_count(hub.pid) == 250


async def test_first_import_walks_every_stage(settings, db):
    mr = FakeMoonraker()
    mr.pages = [history_item(f"{i:06d}", f"p{i}.gcode.3mf", start=1_800_000_000.0 + i * 100, thumb=f".thumbs/p{i % 7}/plate.png") for i in range(1, 61)]
    hub = hub_for(settings, db, mr=mr)
    await hub._first_import()
    p = hub.import_view()
    assert p["state"] == "done" and p["pct"] == 100 and p["found"] == 60 and p["total"] == 60
    assert [s["status"] for s in p["stages"]] == ["done"] * 6
    assert "60 prints" in p["stages"][2]["detail"] and "7 previews" in p["stages"][3]["detail"] and "1 video" in p["stages"][4]["detail"]
    assert len(p["feed"]) == 5 and p["feed"][0]["name"].startswith("p")
    assert p["oldest"] < p["newest"] and p["grams"] > 0 and p["hours"] > 0
    assert db.printer(hub.pid)["import_done"] == 1
    assert len(list((settings.data_dir / "thumbs" / str(hub.pid)).glob("*.png"))) == 7


async def test_import_survives_a_lost_connection_and_resumes(settings, db):
    mr = FakeMoonraker()
    mr.pages = [history_item(f"{i:06d}", f"p{i}.gcode.3mf", thumb=None) for i in range(1, 91)]
    mr.fail_on_page = 3                                   # dies after 50 of 90 prints
    hub = hub_for(settings, db, mr=mr)
    task = asyncio.create_task(hub._first_import())
    for _ in range(100):
        await asyncio.sleep(0.02)
        if hub.progress["state"] == "error":
            break
    p = hub.import_view()
    assert p["state"] == "error" and "connection lost" in p["error"]
    assert p["stages"][2]["status"] == "warn" and p["found"] == 50 and db.printer(hub.pid)["import_done"] == 0
    hub.retry_import()
    await asyncio.wait_for(task, 5)
    p = hub.import_view()
    assert p["state"] == "done" and p["found"] == 90 and db.job_count(hub.pid) == 90


async def test_import_error_when_printer_is_unreachable(settings, db):
    mr = FakeMoonraker()
    mr.fail = True
    hub = hub_for(settings, db, mr=mr)
    task = asyncio.create_task(hub._first_import())
    await asyncio.sleep(0.2)
    assert hub.progress["state"] == "error" and hub.progress["stages"][0]["status"] == "warn"
    mr.fail = False
    hub.retry_import()
    await asyncio.wait_for(task, 5)
    assert hub.progress["state"] == "done"


async def test_recorder_is_off_by_default_and_on_when_enabled(settings, db):
    hub = hub_for(settings, db)
    db.upsert_jobs(hub.pid, [job_from_history(history_item("000001", status="in_progress", start=time.time() - 60))])
    hub.live = normalise_live(PRINTING)
    await hub._maybe_record()
    assert db.samples(hub.pid, "000001") == []             # history-only is the default
    hub.update_printer({**hub.printer, "record": 1})
    await hub._maybe_record()
    s = db.samples(hub.pid, "000001")
    assert len(s) == 1 and s[0]["layer"] == 3 and s[0]["nozzle"] == 249.0
    await hub._maybe_record()                               # too soon after the last sample
    assert len(db.samples(hub.pid, "000001")) == 1


async def test_recorder_ignores_idle_printer(settings, db):
    hub = hub_for(settings, db, record=True)
    db.upsert_jobs(hub.pid, [job_from_history(history_item("000001", status="in_progress", start=time.time() - 60))])
    hub.live = normalise_live({"print_stats": {"state": "standby"}})
    await hub._maybe_record()
    assert db.samples(hub.pid, "000001") == []


async def test_recording_belongs_to_each_printer(settings, db):
    a = hub_for(settings, db, record=True)
    b = hub_for(settings, db, record=False)
    for h in (a, b):
        db.upsert_jobs(h.pid, [job_from_history(history_item("000001", status="in_progress", start=time.time() - 60))])
        h.live = normalise_live(PRINTING)
        await h._maybe_record()
    assert len(db.samples(a.pid, "000001")) == 1 and db.samples(b.pid, "000001") == []
