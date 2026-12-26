import time

from fastapi.testclient import TestClient

from print3dash.api import create_app
from print3dash.db import job_from_history
from print3dash.hub import normalise_live

from conftest import FakeMoonraker, history_item


def make(settings, db, factory=None):
    app = create_app(settings, db=db, mr_factory=factory or FakeMoonraker, run_background=False)
    return app, TestClient(app)


def seed(db, pid=None):
    pid = pid or db.add_printer("Workshop", "10.0.0.1")
    now = time.time()
    db.upsert_jobs(pid, [
        job_from_history(history_item("000001", "vase.gcode.3mf", start=now - 7200)),
        job_from_history(history_item("000002", "gear.gcode.3mf", status="error", start=now - 3600, used=800.0)),
    ])
    return pid


def test_health_and_global_settings(settings, db):
    _, c = make(settings, db)
    assert c.get("/api/health").json()["ok"] is True
    r = c.put("/api/settings", json={"price_per_kg": 25, "currency": "€"}).json()
    assert r["price_per_kg"] == 25 and r["currency"] == "€" and r["read_only"] is True
    assert c.put("/api/settings", json={"price_per_kg": -1}).status_code == 400
    assert c.put("/api/settings", json={"currency": " Mex$ "}).json()["currency"] == "Mex$"      # symbols up to five characters
    assert c.put("/api/settings", json={"currency": "   "}).json()["currency"] == "$"            # blank falls back to the dollar sign


def test_no_printers_yet(settings, db):
    _, c = make(settings, db)
    assert c.get("/api/printers").json() == {"printers": []}
    assert c.get("/api/overview").status_code == 404      # the page sends people to the welcome screen


def test_overview_and_prints(settings, db):
    seed(db)
    _, c = make(settings, db)
    o = c.get("/api/overview").json()
    assert o["kpis"]["finished"] == 2 and o["kpis"]["failed"] == 1
    p = c.get("/api/prints?sort=filament").json()
    assert p["prints"][0]["name"] == "vase" and p["materials"] == ["PETG"] and p["prints"][0]["printer"] == "Workshop"


def test_printers_are_kept_apart(settings, db):
    a = seed(db)
    b = db.add_printer("Desk", "10.0.0.2")
    db.upsert_jobs(b, [job_from_history(history_item("000001", "other.gcode.3mf", ftype="PLA", start=time.time() - 600))])
    _, c = make(settings, db)
    assert c.get(f"/api/overview?printer={a}").json()["kpis"]["finished"] == 2
    assert c.get(f"/api/overview?printer={b}").json()["kpis"]["finished"] == 1
    names = [p["name"] for p in c.get("/api/prints?printer=all").json()["prints"]]
    assert sorted(names) == ["gear", "other", "vase"]           # the same job id 000001 exists on both printers
    assert c.get(f"/api/prints/000001?printer={b}").json()["print"]["name"] == "other"
    assert c.get(f"/api/prints/000001?printer={a}").json()["print"]["name"] == "vase"
    assert c.get("/api/prints/000001?printer=99").status_code == 404


def test_print_detail_unrecorded_then_recorded(settings, db):
    pid = seed(db)
    _, c = make(settings, db)
    d = c.get("/api/prints/000001").json()
    assert d["recorded"] is False and d["samples"] == [] and d["events"][0]["source"] == "history"
    for i in range(1, 41):
        db.add_sample(pid, "000001", {"t": i * 5.0, "nozzle": 255.0, "nozzle_target": 255.0, "bed": 80.0, "bed_target": 80.0,
                                      "chamber": 35.0, "layer": i, "filament_mm": i * 100.0, "speed": 50.0})
    d = c.get("/api/prints/000001").json()
    assert d["recorded"] is True and len(d["samples"]) == 40 and len(d["layer_ranges"]) == 5
    assert any("Nozzle reached" in e["text"] for e in d["events"])
    assert c.get("/api/prints/nope").status_code == 404
    assert any(p["recorded"] for p in c.get("/api/prints").json()["prints"])


def test_live_uses_running_job_and_card_status(settings, db):
    pid = db.add_printer("Workshop", "10.0.0.1")
    now = time.time()
    db.upsert_jobs(pid, [job_from_history(history_item("000009", "big.gcode.3mf", status="in_progress", start=now - 1800, used=0.0,
                                                          est_len=10000.0, est_w=30.0))])
    app, c = make(settings, db)
    hub = app.state.fleet.hubs[pid]
    hub.connected, hub.live_ts = True, now
    hub.live = normalise_live({
        "print_stats": {"state": "printing", "filename": "big.gcode.3mf", "print_duration": 1800, "filament_used": 5000.0,
                        "info": {"current_layer": 10, "total_layer": 100}},
        "virtual_sdcard": {"progress": 0.5}, "extruder": {"temperature": 250, "target": 250}, "heater_bed": {"temperature": 80, "target": 80},
    })
    lv = c.get("/api/live").json()
    assert lv["job"]["extruded_grams"] == 15.0 and lv["job"]["remaining"] == 1800 and lv["layer"] == 10 and lv["name"] == "Workshop"
    assert c.get("/api/prints").json()["prints"][0]["grams"] == 15.0
    card = c.get("/api/printers").json()["printers"][0]
    assert card["status"] == "printing" and card["progress"] == 50 and card["job"]["remaining"] == 1800


def test_live_shows_printing_even_without_a_history_record(settings, db):
    """The printer says it is printing but its job isn't in our history yet (or history is off)."""
    pid = db.add_printer("Workshop", "10.0.0.1")
    app, c = make(settings, db)
    hub = app.state.fleet.hubs[pid]
    hub.connected, hub.live_ts = True, time.time()
    hub.live = normalise_live({
        "print_stats": {"state": "printing", "filename": "new.gcode.3mf", "print_duration": 600, "filament_used": 1000.0,
                        "info": {"current_layer": 5, "total_layer": 50}},
        "virtual_sdcard": {"progress": 0.25}, "extruder": {"temperature": 250, "target": 250}, "heater_bed": {"temperature": 80, "target": 80},
    })
    lv = c.get("/api/live").json()
    j = lv["job"]
    assert lv["state"] == "printing" and j["partial"] is True and j["id"] is None
    assert j["remaining"] == 1800 and j["material"] is None and j["extruded_grams"] is None
    card = c.get("/api/printers").json()["printers"][0]
    assert card["status"] == "printing" and card["progress"] == 25 and card["job"]["remaining"] == 1800
    # right at the start there is not enough progress to estimate a time
    hub.live = normalise_live({"print_stats": {"state": "printing", "filename": "new.gcode.3mf", "print_duration": 20}, "virtual_sdcard": {"progress": 0.01}})
    assert c.get("/api/live").json()["job"]["remaining"] is None


def test_print_detail_includes_its_timelapse(settings, db):
    pid = db.add_printer("Workshop", "10.0.0.1")
    now = time.time()
    db.upsert_jobs(pid, [job_from_history(history_item("000001", "vase.gcode.3mf", start=now - 7200, duration=1800.0)),
                         job_from_history(history_item("000002", "gear.gcode.3mf", start=now - 3600, duration=1800.0))])
    app, c = make(settings, db)
    hub = app.state.fleet.hubs[pid]
    end = now - 7200 + 1800
    hub.mr.laps = [{"path": "timelapse_vase.gcode.3mf_20261224_0915.mp4", "size": 8_000_000, "modified": end + 60},
                   {"path": "timelapse_vase.gcode.3mf_20261224_0915.jpg", "size": 20_000, "modified": end + 60}]
    d = c.get("/api/prints/000001").json()
    lap = d["timelapse"]
    assert lap["name"].startswith("timelapse_vase") and lap["size"] == 8_000_000
    assert lap["url"].startswith("/api/timelapse/timelapse_vase.gcode.3mf_20261224_0915.mp4") and lap["thumb"].endswith("0915.jpg?printer=%d" % pid)
    assert c.get("/api/prints/000002").json()["timelapse"] is None   # a different print has no video


def test_print_detail_without_a_reachable_printer_just_has_no_timelapse(settings, db):
    pid = seed(db)
    app, c = make(settings, db)
    app.state.fleet.hubs[pid].mr.fail = True
    assert c.get("/api/prints/000001").json()["timelapse"] is None


def test_favicon_is_served_to_everyone_and_is_not_the_html_page(settings, db):
    _, c = make(settings, db)   # login is on, and nobody is signed in
    ico = c.get("/favicon.ico")
    assert ico.status_code == 200 and ico.headers["content-type"] == "image/x-icon" and ico.content[:4] == b"\x00\x00\x01\x00"
    assert c.get("/assets/favicon.svg").headers["content-type"].startswith("image/svg+xml")
    assert c.get("/assets/apple-touch-icon.png").content[:4] == b"\x89PNG"
    html = c.get("/").text
    assert 'rel="icon"' in html and "/assets/favicon.svg" in html and 'rel="apple-touch-icon"' in html


def test_card_statuses(settings, db):
    pid = db.add_printer("Workshop", "10.0.0.1")
    app, c = make(settings, db)
    hub = app.state.fleet.hubs[pid]
    assert c.get("/api/printers").json()["printers"][0]["status"] == "connecting"
    hub.error, hub.live_ts = "timed out", time.time()
    assert c.get("/api/printers").json()["printers"][0]["status"] == "offline"
    hub.connected, hub.error = True, None
    hub.live = normalise_live({"print_stats": {"state": "standby"}})
    assert c.get("/api/printers").json()["printers"][0]["status"] == "idle"


def test_add_test_edit_and_remove_a_printer(settings, db, fake_factory):
    factory, made = fake_factory
    _, c = make(settings, db, factory)
    ok = c.post("/api/printers/test", json={"address": "10.0.0.5"}).json()
    assert ok["ok"] and ok["moonraker_api"] == "1.4.0" and ok["camera"] is True and ok["timelapses"] == 1 and ok["files"] == 2
    made["10.0.0.6"] = FakeMoonraker("10.0.0.6")
    made["10.0.0.6"].fail = True
    bad = c.post("/api/printers/test", json={"address": "10.0.0.6"})
    assert bad.status_code == 400 and "timed out" in bad.json()["detail"] and "10.0.0.6" in bad.json()["detail"]
    assert c.post("/api/printers/test", json={"address": ""}).status_code == 400

    p = c.post("/api/printers", json={"name": "Garage", "address": "10.0.0.5", "color": "#12B5A2", "record": True}).json()
    assert p["name"] == "Garage" and p["record"] is True and p["color"] == "#12B5A2"
    assert c.post("/api/printers", json={"name": "Again", "address": "10.0.0.5"}).status_code == 400      # same address
    assert c.post("/api/printers", json={"name": "", "address": "10.0.0.9"}).status_code == 400
    r = c.patch(f"/api/printers/{p['id']}", json={"name": "Garage K1", "record": False, "color": "#4361EE"}).json()
    assert r["name"] == "Garage K1" and r["record"] is False
    assert c.patch(f"/api/printers/{p['id']}", json={"color": "red"}).status_code == 400
    assert c.delete(f"/api/printers/{p['id']}").status_code == 200
    assert c.get("/api/printers").json() == {"printers": []}
    assert c.delete("/api/printers/77").status_code == 404


def test_removing_a_printer_removes_its_data(settings, db):
    a = seed(db)
    b = db.add_printer("Desk", "10.0.0.2")
    db.upsert_jobs(b, [job_from_history(history_item("000001", "other.gcode.3mf"))])
    _, c = make(settings, db)
    c.delete(f"/api/printers/{a}")
    assert db.job_count(a) == 0 and db.job_count(b) == 1


def test_fleet_summary(settings, db):
    a = seed(db)
    b = db.add_printer("Desk", "10.0.0.2")
    db.upsert_jobs(b, [job_from_history(history_item("000001", "other.gcode.3mf", start=time.time() - 600))])
    _, c = make(settings, db)
    f = c.get("/api/fleet").json()
    assert f["kpis"]["finished"] == 3 and [u["name"] for u in f["usage"]] == ["Workshop", "Desk"]
    assert f["usage"][0]["success_rate"] == 50 and f["usage"][1]["success_rate"] == 100


def test_thumbnails_are_cached_on_disk(settings, db):
    pid = seed(db)
    app, c = make(settings, db)
    r = c.get("/api/thumb?path=.thumbs/vase.gcode/plate_1.png")
    assert r.status_code == 200 and r.content.startswith(b"\x89PNG")
    assert list((settings.data_dir / "thumbs" / str(pid)).glob("*.png"))
    app.state.fleet.hubs[pid].mr.fail = True           # served from disk even when the printer is away
    assert c.get("/api/thumb?path=.thumbs/vase.gcode/plate_1.png").status_code == 200


def test_blocked_and_unsafe_requests(settings, db):
    seed(db)
    _, c = make(settings, db)
    assert c.get("/api/raw?object=configfile").status_code == 403
    assert c.get("/api/thumb?path=../../etc/passwd").status_code == 400
    assert c.get("/api/nothing").status_code == 404
    assert c.get("/").status_code == 200  # dashboard page


def test_import_progress_endpoint(settings, db):
    pid = db.add_printer("Workshop", "10.0.0.1")
    _, c = make(settings, db)
    p = c.get(f"/api/printers/{pid}/import").json()
    assert p["state"] == "running" and p["pct"] == 0 and len(p["stages"]) == 6 and p["printer_id"] == pid
    assert c.post(f"/api/printers/{pid}/import/retry").json() == {"ok": True}
    assert c.get("/api/printers/99/import").status_code == 404
    card = c.get("/api/printers").json()["printers"][0]
    assert card["import"]["state"] == "running"


def test_a_printer_that_finished_importing_reports_done(settings, db):
    pid = db.add_printer("Workshop", "10.0.0.1")
    db.update_printer(pid, import_done=1)
    app, c = make(settings, db)
    assert c.get("/api/printers").json()["printers"][0]["import"] == {"state": "done", "pct": 100}
