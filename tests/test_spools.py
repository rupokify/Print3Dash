import time

import pytest
from fastapi.testclient import TestClient

from print3dash.api import create_app
from print3dash.db import job_from_history
from print3dash.hub import normalise_live
from print3dash.spools import Book, SpoolError, Spools, auto_spool, clean_fields, tone

from conftest import FakeMoonraker, history_item

NOW = 1_800_100_000.0


def fresh(settings, db):
    app = create_app(settings, db=db, mr_factory=FakeMoonraker, run_background=False)
    return app, TestClient(app)


def job(db, pid, jid, end, grams=100.0, status="completed", name=None):
    """A finished job that ended at `end` and used `grams` of PETG (est 12.52 g per 4200 mm, so scale the length)."""
    used = grams / 12.52 * 4200.0
    db.upsert_jobs(pid, [job_from_history(history_item(jid, name or f"{jid}.gcode.3mf", status=status, start=end - 3600, used=used, duration=3600.0))])


def spool_body(**kw):
    return {"brand": "Polymaker", "product": "PolyLite", "material": "petg", "color_name": "Orange", "color_hex": "#f2711c",
            "net_g": 1000, "empty_g": 200, "price": 20, **kw}


# ------------------------------------------------------------------ the rules
def test_a_print_counts_only_if_it_ended_while_the_spool_was_loaded():
    loads = [{"spool_id": 1, "printer_id": 1, "loaded": 100.0, "unloaded": 200.0},
             {"spool_id": 2, "printer_id": 1, "loaded": 200.0, "unloaded": None}]
    mk = lambda end, status="completed": {"status": status, "end_time": end, "start_time": end - 10}
    assert auto_spool(mk(99), loads, 1000) is None            # before any spool was loaded
    assert auto_spool(mk(150), loads, 1000) == 1
    assert auto_spool(mk(200), loads, 1000) == 2              # the moment of the swap belongs to the new spool
    assert auto_spool({"status": "in_progress", "start_time": 150}, loads, 1000) == 2   # running: it is on the printer now


def test_tone_thresholds():
    assert [tone(x) for x in (500, 149, 49, 0, -3)] == ["ok", "low", "crit", "out", "out"]


def test_left_is_start_minus_prints_plus_corrections(db, settings):
    pid = db.add_printer("A", "10.0.0.1")
    sp = Spools(db, lambda: db.jobs(None), lambda: 20.0, now_fn=lambda: NOW)
    sid = sp.add(spool_body(printer_id=pid))
    job(db, pid, "1", NOW + 100, 100.0)       # ends after "now" is fine for the maths, it just has to be after the load
    sp.changed()
    # loaded at NOW, job ended at NOW+100 -> counts
    assert sp.book().view(sid)["left_g"] == 900.0
    job(db, pid, "0", NOW - 500, 50.0)         # ended before the spool was loaded -> ignored
    sp.changed()
    assert sp.book().view(sid)["left_g"] == 900.0
    res = sp.weigh(sid, {"scale_g": 1068})     # 868 g of filament really left
    assert res == {"counted_g": 900.0, "actual_g": 868.0, "delta_g": -32.0}
    assert sp.book().view(sid)["left_g"] == 868.0 and sp.book().view(sid)["last_weighed"] == NOW


def test_unloading_stops_counting_and_loading_moves_the_spool(db):
    a, b = db.add_printer("A", "10.0.0.1"), db.add_printer("B", "10.0.0.2")
    t = [NOW]
    sp = Spools(db, lambda: db.jobs(None), lambda: 20.0, now_fn=lambda: t[0])
    s1, s2 = sp.add(spool_body(printer_id=a)), sp.add(spool_body(brand="Sunlu"))
    t[0] = NOW + 1000
    job(db, a, "1", NOW + 500, 100.0)
    sp.load(s1, b)                                       # moved to the other printer
    assert sp.book().on_printer == {b: s1}
    job(db, a, "2", NOW + 1500, 40.0)                    # printer A has no spool now
    sp.changed()
    assert sp.book().view(s1)["left_g"] == 900.0 and sp.book().view(s2)["left_g"] == 1000.0
    sp.load(s2, b)                                       # replaces s1 on printer B
    assert sp.book().on_printer == {b: s2} and sp.book().view(s1)["printer"] is None


def test_hand_picked_spool_beats_the_automatic_one(db):
    pid = db.add_printer("A", "10.0.0.1")
    sp = Spools(db, lambda: db.jobs(None), lambda: 20.0, now_fn=lambda: NOW)
    s1, s2 = sp.add(spool_body(printer_id=pid)), sp.add(spool_body(brand="Sunlu"))
    job(db, pid, "1", NOW + 100, 100.0)
    sp.set_print_spool(pid, "1", {"spool_id": s2})
    assert sp.book().view(s1)["left_g"] == 1000.0 and sp.book().view(s2)["left_g"] == 900.0 and (pid, "1") in sp.book().manual
    sp.set_print_spool(pid, "1", {"spool_id": None})     # explicitly no spool
    assert sp.book().view(s2)["left_g"] == 1000.0 and sp.book().by_job[(pid, "1")] is None
    sp.set_print_spool(pid, "1", {"auto": True})
    assert sp.book().view(s1)["left_g"] == 900.0


def test_validation():
    with pytest.raises(SpoolError):
        clean_fields({})                                   # nothing to tell it apart
    with pytest.raises(SpoolError):
        clean_fields({"brand": "x", "color_hex": "orange"})
    with pytest.raises(SpoolError):
        clean_fields({"brand": "x", "net_g": 5})
    f = clean_fields({"brand": " Sunlu ", "material": "pla", "color_hex": "#abcdef", "price": "19.99", "bought": "2026-12-22"})
    assert f["brand"] == "Sunlu" and f["material"] == "PLA" and f["color_hex"] == "#ABCDEF" and f["price"] == 19.99 and f["bought"] > 0


def test_weighing_rejects_a_reading_below_the_empty_spool(db):
    sp = Spools(db, lambda: [], lambda: 20.0, now_fn=lambda: NOW)
    sid = sp.add(spool_body())
    with pytest.raises(SpoolError):
        sp.weigh(sid, {"scale_g": 150})
    with pytest.raises(SpoolError):
        sp.weigh(sid, {})
    assert sp.weigh(sid, {"left_g": 640})["delta_g"] == -360.0     # typed straight in, no scale needed


# ------------------------------------------------------------------ the API
def test_add_list_edit_archive_delete(settings, db):
    pid = db.add_printer("Workshop", "10.0.0.1")
    app, c = fresh(settings, db)
    r = c.post("/api/spools", json=spool_body(printer_id=pid, left_g=700))
    assert r.status_code == 200
    sp = r.json()
    assert sp["name"] == "Polymaker PolyLite" and sp["left_g"] == 700 and sp["printer"]["name"] == "Workshop" and sp["per_kg"] == 20.0
    data = c.get("/api/spools").json()
    assert data["totals"]["left_g"] == 700 and data["totals"]["loaded"] == 1 and data["totals"]["by_material"] == [{"name": "PETG", "grams": 700.0}]
    assert c.patch(f"/api/spools/{sp['id']}", json={"color_name": "Green", "price": 25}).json()["per_kg"] == 25.0
    assert c.patch(f"/api/spools/{sp['id']}", json={"archived": True}).json()["printer"] is None     # archiving takes it off the printer
    assert c.get("/api/spools").json()["totals"]["count"] == 0
    assert c.post(f"/api/spools/{sp['id']}/load", json={"printer_id": pid}).status_code == 400     # archived: restore first
    assert c.patch(f"/api/spools/{sp['id']}", json={"archived": False}).status_code == 200
    assert c.post(f"/api/spools/{sp['id']}/load", json={"printer_id": pid}).json()["printer"]["id"] == pid
    assert c.delete(f"/api/spools/{sp['id']}").json() == {"ok": True}
    assert c.get(f"/api/spools/{sp['id']}").status_code == 404
    assert c.post("/api/spools", json={"material": "PLA"}).status_code == 400
    assert c.post("/api/spools/999/load", json={"printer_id": pid}).status_code == 404
    assert c.post("/api/spools/1/load", json={}).status_code == 400


def test_a_finished_print_comes_off_the_loaded_spool_and_is_costed_from_it(settings, db):
    pid = db.add_printer("Workshop", "10.0.0.1")
    app, c = fresh(settings, db)
    sid = c.post("/api/spools", json=spool_body(price=30, printer_id=pid)).json()["id"]
    job(db, pid, "000001", time.time() + 60, 100.0)
    app.state.spools.changed()
    d = c.get("/api/spools/%d" % sid).json()
    assert d["spool"]["left_g"] == 900.0 and d["spool"]["prints"] == 1 and d["prints"][0]["grams"] == 100.0
    assert d["series"][0]["left"] == 1000.0 and d["series"][-1]["left"] == 900.0
    pd = c.get(f"/api/prints/000001?printer={pid}").json()
    assert pd["spool"]["used"]["id"] == sid and pd["spool"]["used"]["after_g"] == 900.0 and pd["spool"]["manual"] is False
    assert pd["print"]["cost"] == 3.0 and pd["print"]["per_kg"] == 30.0 and pd["print"]["cost_from_spool"] is True    # 100 g at 30 per kg
    # move it to another spool by hand
    other = c.post("/api/spools", json=spool_body(brand="Sunlu", price=10)).json()["id"]
    assert c.put(f"/api/prints/000001/spool?printer={pid}", json={"spool_id": other}).json() == {"ok": True}
    pd = c.get(f"/api/prints/000001?printer={pid}").json()
    assert pd["spool"]["used"]["id"] == other and pd["spool"]["manual"] is True and pd["print"]["cost"] == 1.0
    assert c.get(f"/api/spools/{sid}").json()["spool"]["left_g"] == 1000.0
    assert c.put(f"/api/prints/000001/spool?printer={pid}", json={"spool_id": 404}).status_code == 400
    assert c.put(f"/api/prints/nope/spool?printer={pid}", json={"auto": True}).status_code == 404
    # with no spool at all the default price per kg is used
    c.put(f"/api/prints/000001/spool?printer={pid}", json={"spool_id": None})
    pd = c.get(f"/api/prints/000001?printer={pid}").json()
    assert pd["spool"]["used"] is None and pd["print"]["cost_from_spool"] is False and pd["print"]["per_kg"] == 20.0


def test_live_card_warns_when_the_spool_cannot_finish_the_print(settings, db):
    pid = db.add_printer("Workshop", "10.0.0.1")
    now = time.time()
    db.upsert_jobs(pid, [job_from_history(history_item("000009", "big.gcode.3mf", status="in_progress", start=now - 1800, used=0.0,
                                                          est_len=10000.0, est_w=30.0))])
    app, c = fresh(settings, db)
    sid = c.post("/api/spools", json=spool_body(left_g=20, printer_id=pid)).json()["id"]
    hub = app.state.fleet.hubs[pid]
    hub.connected, hub.live_ts = True, now
    hub.live = normalise_live({
        "print_stats": {"state": "printing", "filename": "big.gcode.3mf", "print_duration": 1800, "filament_used": 5000.0,
                        "info": {"current_layer": 10, "total_layer": 100}},
        "virtual_sdcard": {"progress": 0.5}, "extruder": {"temperature": 250, "target": 250}, "heater_bed": {"temperature": 80, "target": 80},
    })
    app.state.spools.changed()
    sp = c.get("/api/live").json()["spool"]
    # 15 g extruded so far is already off the 20 g; 15 g more are needed but only 5 g remain
    assert sp["id"] == sid and sp["left_g"] == 5.0 and sp["need_g"] == 15.0 and sp["short_g"] == 10.0
    assert c.get("/api/printers").json()["printers"][0]["spool"]["id"] == sid


def test_removing_a_printer_unloads_its_spool(settings, db):
    pid = db.add_printer("Workshop", "10.0.0.1")
    app, c = fresh(settings, db)
    sid = c.post("/api/spools", json=spool_body(printer_id=pid)).json()["id"]
    assert c.delete(f"/api/printers/{pid}").json() == {"ok": True}
    sp = c.get(f"/api/spools/{sid}").json()["spool"]
    assert sp["printer"] is None and sp["left_g"] == 1000.0
