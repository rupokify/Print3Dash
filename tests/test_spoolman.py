import asyncio
import json
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from print3dash.api import create_app
from print3dash.db import job_from_history
from print3dash.spoolman import norm_url

from conftest import FakeMoonraker, history_item


class FakeSpoolman:
    """Enough of Spoolman's API (v1) to test against, with state, and a log of what was asked."""

    def __init__(self):
        self.spools: dict[int, dict] = {}
        self.filaments: dict[int, dict] = {}
        self.vendors: dict[int, dict] = {}
        self.calls: list[tuple[str, str, object]] = []
        self.down = False
        self._n = 100

    def add_spool(self, name="Qidi PETG Translucent", material="PETG", hex="E0E0E0", remaining=1000.0, initial=1000.0, location="Office Room",
                  vendor=None, price=None, archived=False):
        fid = self._n = self._n + 1
        vid = None
        if vendor:
            vid = self._n = self._n + 1
            self.vendors[vid] = {"id": vid, "name": vendor}
        self.filaments[fid] = {"id": fid, "name": name, "material": material, "color_hex": hex, "density": 1.27, "diameter": 1.75, "weight": initial,
                               "spool_weight": 193.0, "vendor": self.vendors.get(vid)}
        sid = self._n = self._n + 1
        self.spools[sid] = {"id": sid, "registered": "2026-12-01T10:00:00Z", "filament": self.filaments[fid], "initial_weight": initial, "spool_weight": 193.0,
                            "remaining_weight": remaining, "used_weight": initial - remaining, "price": price, "location": location, "archived": archived, "comment": None}
        return sid

    def handler(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("refused")
        path = request.url.path.removeprefix("/api/v1")
        method = request.method
        body = json.loads(request.content) if request.content else None
        self.calls.append((method, path, body))
        if path == "/info":
            return httpx.Response(200, json={"version": "0.27.1"})
        if path == "/spool" and method == "GET":
            rows = [s for s in self.spools.values() if request.url.params.get("allow_archived") == "true" or not s["archived"]]
            return httpx.Response(200, json=rows, headers={"x-total-count": str(len(rows))})
        if path == "/spool" and method == "POST":
            f = self.filaments[body["filament_id"]]
            sid = self._n = self._n + 1
            rem = body.get("remaining_weight", body["initial_weight"])
            self.spools[sid] = {"id": sid, "registered": "2026-12-26T10:00:00Z", "filament": f, "initial_weight": body["initial_weight"], "spool_weight": body.get("spool_weight"),
                                "remaining_weight": rem, "used_weight": body["initial_weight"] - rem, "price": body.get("price"), "location": body.get("location"),
                                "archived": body.get("archived", False), "comment": body.get("comment")}
            return httpx.Response(200, json=self.spools[sid])
        if path == "/vendor":
            if method == "POST":
                vid = self._n = self._n + 1
                self.vendors[vid] = {"id": vid, "name": body["name"]}
                return httpx.Response(200, json=self.vendors[vid])
            return httpx.Response(200, json=list(self.vendors.values()))
        if path == "/filament":
            if method == "POST":
                fid = self._n = self._n + 1
                self.filaments[fid] = {**{k: v for k, v in body.items() if k != "vendor_id"}, "id": fid, "vendor": self.vendors.get(body.get("vendor_id"))}
                return httpx.Response(200, json=self.filaments[fid])
            return httpx.Response(200, json=list(self.filaments.values()))
        parts = path.strip("/").split("/")
        if parts[0] == "spool" and len(parts) >= 2:
            sid = int(parts[1])
            s = self.spools.get(sid)
            if s is None:
                return httpx.Response(404, json={"message": "no such spool"})
            if len(parts) == 2 and method == "GET":
                return httpx.Response(200, json=s)
            if len(parts) == 2 and method == "PATCH":
                s.update(body)
                return httpx.Response(200, json=s)
            if len(parts) == 3 and parts[2] == "use" and method == "PUT":
                s["remaining_weight"] -= body["use_weight"]
                s["used_weight"] += body["use_weight"]
                return httpx.Response(200, json=s)
        return httpx.Response(404, json={"message": "not found"})


def run(coro):
    return asyncio.run(coro)


def make(settings, db, sm, mode=True, printers=("Workshop",)):
    ids = [db.add_printer(n, f"10.0.0.{i + 1}") for i, n in enumerate(printers)]
    app = create_app(settings, db=db, mr_factory=FakeMoonraker, run_background=False, sm_transport=httpx.MockTransport(sm.handler))
    c = TestClient(app)
    if mode:
        r = c.put("/api/spoolman", json={"mode": "spoolman", "url": "http://10.0.0.100:7912", "storage": "Shelf"})
        assert r.status_code == 200, r.text
    return app, c, ids


def finished(db, pid, jid, end, grams, name=None):
    used = grams / 12.52 * 4200.0
    db.upsert_jobs(pid, [job_from_history(history_item(jid, name or f"{jid}.gcode.3mf", start=end - 3600, used=used, duration=3600.0))])


def uses(sm):
    return [(p, b["use_weight"]) for m, p, b in sm.calls if m == "PUT" and p.endswith("/use")]


def test_norm_url():
    assert norm_url("10.0.0.100:7912/") == "http://10.0.0.100:7912"
    assert norm_url("https://spool.example.com/api/v1") == "https://spool.example.com"
    with pytest.raises(ValueError):
        norm_url("  ")


def test_connecting_and_switching_mode(settings, db):
    sm = FakeSpoolman()
    sm.add_spool()
    app, c, _ = make(settings, db, sm, mode=False)
    assert c.post("/api/spoolman/test", json={"url": "10.0.0.100:7912"}).json() == {"url": "http://10.0.0.100:7912", "version": "0.27.1", "spools": 1}
    sm.down = True
    r = c.put("/api/spoolman", json={"mode": "spoolman", "url": "http://10.0.0.100:7912"})
    assert r.status_code == 502 and "Can't reach Spoolman" in r.json()["detail"]
    assert c.get("/api/settings").json()["spool_mode"] == "builtin"        # a failed test does not switch anything
    sm.down = False
    v = c.put("/api/spoolman", json={"mode": "spoolman", "url": "http://10.0.0.100:7912", "storage": " Shelf "}).json()
    assert v["mode"] == "spoolman" and v["connected"] is True and v["version"] == "0.27.1" and v["spools"] == 1 and v["storage"] == "Shelf"
    assert c.put("/api/spoolman", json={"mode": "nonsense"}).status_code == 400
    assert c.put("/api/spoolman", json={"mode": "builtin"}).json()["mode"] == "builtin"


def test_spools_come_from_spoolman_and_cannot_be_changed_here(settings, db):
    sm = FakeSpoolman()
    sid = sm.add_spool(name="PolyLite PETG", hex="f2711c", remaining=612.0, vendor="Polymaker", price=22.0)
    sm.add_spool(name="Old", archived=True, remaining=0.0)
    app, c, _ = make(settings, db, sm)
    data = c.get("/api/spools").json()
    assert data["mode"] == "spoolman" and len(data["spools"]) == 2
    s = next(x for x in data["spools"] if x["id"] == sid)
    assert s["name"] == "Polymaker PolyLite PETG" and s["color_hex"] == "#F2711C" and s["left_g"] == 612.0 and s["net_g"] == 1000.0
    assert s["price"] == 22.0 and s["per_kg"] == 22.0 and s["location"] == "Office Room" and s["url"] == f"http://10.0.0.100:7912/spool/show/{sid}"
    assert data["totals"]["left_g"] == 612.0 and data["totals"]["count"] == 1        # the archived one is left out of the totals
    assert c.get("/api/settings").json()["spools"] == 1
    for call in (c.post("/api/spools", json={"brand": "x"}), c.patch(f"/api/spools/{sid}", json={"brand": "y"}), c.delete(f"/api/spools/{sid}"),
                 c.post(f"/api/spools/{sid}/weigh", json={"left_g": 5})):
        assert call.status_code == 409 and "Spoolman" in call.json()["detail"]
    assert not [x for x in sm.calls if x[0] in ("DELETE",)]


def test_a_spool_whose_location_is_a_printer_name_is_loaded_on_it(settings, db):
    sm = FakeSpoolman()
    a, b = sm.add_spool(location="workshop"), sm.add_spool(location="Shelf")
    app, c, (pid,) = make(settings, db, sm)
    assert c.get("/api/spools").json()["printers"][0]["spool"] == a              # case does not matter
    sm.spools[a]["location"] = "Shelf"                                            # moved away in Spoolman -> unloaded here
    sm.spools[b]["location"] = "Workshop"
    c.get("/api/spoolman")
    app.state.spools.sm.changed()
    run(app.state.spools.sm.refresh())
    assert app.state.spools.book().on_printer == {pid: b}
    sm.spools[a]["location"] = "Workshop"                                         # two spools claim one printer
    run(app.state.spools.sm.refresh())
    assert app.state.spools.sm.conflicts == ["Workshop"] and app.state.spools.book().on_printer == {pid: max(a, b)}
    sm.spools[a]["archived"] = True                                               # an archived spool never counts as loaded
    sm.spools[b]["archived"] = True
    run(app.state.spools.sm.refresh())
    assert app.state.spools.book().on_printer == {}


def test_loading_and_unloading_writes_the_location_and_restores_it(settings, db):
    sm = FakeSpoolman()
    a, b = sm.add_spool(location="Office Room"), sm.add_spool(location="Drawer 2")
    app, c, (pid,) = make(settings, db, sm)
    assert c.post(f"/api/spools/{a}/load", json={"printer_id": pid}).json()["printer"]["name"] == "Workshop"
    assert sm.spools[a]["location"] == "Workshop"
    c.post(f"/api/spools/{b}/load", json={"printer_id": pid})                     # replaces a: a goes back where it was
    assert sm.spools[b]["location"] == "Workshop" and sm.spools[a]["location"] == "Office Room"
    v = c.post(f"/api/spools/{b}/unload").json()
    assert v["printer"] is None and sm.spools[b]["location"] == "Drawer 2"
    run(app.state.spools.sm.refresh())
    assert app.state.spools.book().on_printer == {}                              # our own write does not bounce back as a load
    # a spool that was found already on the printer has no remembered place: it goes to the shelf
    sm.spools[a]["location"] = "Workshop"
    run(app.state.spools.sm.refresh())
    c.post(f"/api/spools/{a}/unload")
    assert sm.spools[a]["location"] == "Shelf"
    assert c.post("/api/spools/999/load", json={"printer_id": pid}).status_code == 404
    sm.spools[b]["archived"] = True
    assert c.post(f"/api/spools/{b}/load", json={"printer_id": pid}).status_code == 400


def test_renaming_and_removing_a_printer_keeps_spoolman_in_step(settings, db):
    sm = FakeSpoolman()
    a = sm.add_spool(location="Shelf")
    app, c, (pid,) = make(settings, db, sm)
    c.post(f"/api/spools/{a}/load", json={"printer_id": pid})
    assert c.patch(f"/api/printers/{pid}", json={"name": "Big boy"}).status_code == 200
    assert sm.spools[a]["location"] == "Big boy"
    assert c.delete(f"/api/printers/{pid}").status_code == 200
    assert sm.spools[a]["location"] == "Shelf"


def test_a_finished_print_is_reported_once(settings, db):
    sm = FakeSpoolman()
    a = sm.add_spool(remaining=1000.0)
    app, c, (pid,) = make(settings, db, sm)
    c.post(f"/api/spools/{a}/load", json={"printer_id": pid})
    finished(db, pid, "000001", time.time() + 30, 100.0)
    sc = app.state.spools
    sc.changed()
    assert c.get("/api/spools").json()["spools"][0]["left_g"] == 900.0          # shown straight away, before it is sent
    assert sc.sm.pending_count() == 1
    assert run(sc.sm.report()) == 1
    assert uses(sm) == [(f"/spool/{a}/use", 100.0)] and sm.spools[a]["remaining_weight"] == 900.0
    assert sc.sm.pending_count() == 0
    assert run(sc.sm.report()) == 0 and len(uses(sm)) == 1                       # nothing is sent twice
    assert c.get("/api/spools").json()["spools"][0]["left_g"] == 900.0          # and it is not subtracted twice on screen
    # moving the print to another spool gives the grams back and takes them off the other one
    b = sm.add_spool(remaining=500.0)
    assert c.put(f"/api/prints/000001/spool?printer={pid}", json={"spool_id": b}).status_code == 200
    assert sm.spools[a]["remaining_weight"] == 1000.0 and sm.spools[b]["remaining_weight"] == 400.0
    assert c.put(f"/api/prints/000001/spool?printer={pid}", json={"spool_id": None}).status_code == 200
    assert sm.spools[b]["remaining_weight"] == 500.0
    assert c.put(f"/api/prints/000001/spool?printer={pid}", json={"auto": True}).status_code == 200
    assert sm.spools[a]["remaining_weight"] == 900.0
    assert c.put(f"/api/prints/000001/spool?printer={pid}", json={"spool_id": 12345}).status_code == 400


def test_the_running_print_is_taken_off_on_screen_but_not_sent_until_it_ends(settings, db):
    sm = FakeSpoolman()
    a = sm.add_spool(remaining=100.0)
    app, c, (pid,) = make(settings, db, sm)
    c.post(f"/api/spools/{a}/load", json={"printer_id": pid})
    db.upsert_jobs(pid, [job_from_history(history_item("000009", "big.gcode.3mf", status="in_progress", start=time.time() - 600, used=1000.0, est_len=4200.0, est_w=12.52))])
    app.state.spools.changed()
    hub = app.state.fleet.hubs[pid]
    from print3dash.hub import normalise_live
    hub.connected, hub.live_ts = True, time.time()
    hub.live = normalise_live({"print_stats": {"state": "printing", "filename": "big.gcode.3mf", "print_duration": 600, "filament_used": 1000.0, "info": {"current_layer": 5, "total_layer": 50}},
                               "virtual_sdcard": {"progress": 0.1}, "extruder": {"temperature": 250, "target": 250}, "heater_bed": {"temperature": 80, "target": 80}})
    s = c.get("/api/spools").json()["spools"][0]
    assert s["left_g"] == pytest.approx(97.0, abs=0.1)                          # 1000 mm of 4200 mm is 2.98 g so far
    assert run(app.state.spools.sm.report()) == 0 and uses(sm) == []


def test_a_printer_that_reports_to_spoolman_itself_is_not_double_counted(settings, db):
    sm = FakeSpoolman()
    a = sm.add_spool()
    app, c, (pid,) = make(settings, db, sm)
    c.post(f"/api/spools/{a}/load", json={"printer_id": pid})
    hub = app.state.fleet.hubs[pid]

    async def theirs():
        return True
    hub.mr.spoolman_reports = theirs
    finished(db, pid, "000001", time.time() + 30, 50.0)
    sc = app.state.spools
    sc.changed()
    assert run(sc.sm.report()) == 0 and uses(sm) == []                          # Moonraker does it
    assert db.sm_reported()[(pid, "000001")]["by_moonraker"] == 1
    assert sc.sm.pending_count() == 0

    async def unknown():
        return None
    hub.mr.spoolman_reports = unknown                                            # printer not answering: wait and try again
    sc.sm._moon.clear()                                                          # (the earlier answer is remembered for five minutes)
    finished(db, pid, "000002", time.time() + 60, 20.0)
    sc.changed()
    run(sc.sm.report())
    assert uses(sm) == [] and (pid, "000002") not in db.sm_reported() and sc.sm.pending_count() == 1


def test_usage_waits_while_spoolman_is_unreachable(settings, db):
    sm = FakeSpoolman()
    a = sm.add_spool(remaining=1000.0)
    app, c, (pid,) = make(settings, db, sm)
    c.post(f"/api/spools/{a}/load", json={"printer_id": pid})
    sc = app.state.spools
    sm.down = True
    assert run(sc.sm.refresh()) is False and sc.sm.status()["connected"] is False and "Can't reach" in sc.sm.status()["error"]
    assert c.get("/api/spools").json()["spools"][0]["left_g"] == 1000.0          # the last known amounts are still shown
    finished(db, pid, "000001", time.time() + 30, 100.0)
    sc.changed()
    assert sc.sm.pending_count() == 1
    sm.down = False
    assert run(sc.sm.refresh()) is True and run(sc.sm.report()) == 1
    assert sm.spools[a]["remaining_weight"] == 900.0 and sc.sm.pending_count() == 0


def test_reporting_can_be_switched_off(settings, db):
    sm = FakeSpoolman()
    a = sm.add_spool()
    app, c, (pid,) = make(settings, db, sm)
    c.post(f"/api/spools/{a}/load", json={"printer_id": pid})
    assert c.put("/api/spoolman", json={"report": False}).json()["report"] is False
    finished(db, pid, "000001", time.time() + 30, 100.0)
    app.state.spools.changed()
    assert run(app.state.spools.sm.report()) == 0 and uses(sm) == []
    c.put("/api/spoolman", json={"report": True})
    assert run(app.state.spools.sm.report()) == 1


def test_copy_in(settings, db):
    sm = FakeSpoolman()
    ids = {}
    app, c, (pid,) = make(settings, db, sm, mode=False)
    base = {"material": "PETG", "color_name": "Orange", "color_hex": "#F2711C", "net_g": 1000, "empty_g": 200, "price": 21.99}
    ids["a"] = c.post("/api/spools", json={**base, "brand": "Polymaker", "product": "PolyLite", "left_g": 600, "printer_id": pid}).json()["id"]
    ids["b"] = c.post("/api/spools", json={**base, "brand": "Polymaker", "product": "PolyLite"}).json()["id"]           # same filament, second spool
    ids["c"] = c.post("/api/spools", json={"brand": "eSUN", "product": "PLA+", "material": "PLA", "color_name": "Black", "color_hex": "#26262A", "net_g": 1000}).json()["id"]
    c.put("/api/spoolman", json={"url": "http://10.0.0.100:7912"})
    before = len(sm.calls)
    plan = c.post("/api/spoolman/copy-in", json={"apply": False}).json()
    assert plan["applied"] is False and plan["copied"] == 3 and [p["location"] for p in plan["plan"]] == ["Workshop", "Shelf", "Shelf"]
    assert not [x for x in sm.calls[before:] if x[0] in ("POST", "PATCH", "PUT")]          # looking at the plan writes nothing
    done = c.post("/api/spoolman/copy-in", json={"apply": True}).json()
    assert done["copied"] == 3 and len(sm.spools) == 3 and len(sm.filaments) == 2 and len(sm.vendors) == 2     # two spools share one filament
    first = next(s for s in sm.spools.values() if s["location"] == "Workshop")
    assert first["remaining_weight"] == 600.0 and first["initial_weight"] == 1000.0 and first["spool_weight"] == 200.0 and first["price"] == 21.99
    assert first["filament"]["color_hex"] == "f2711c" and first["filament"]["material"] == "PETG" and first["filament"]["vendor"]["name"] == "Polymaker"
    again = c.post("/api/spoolman/copy-in", json={"apply": True}).json()
    assert again["copied"] == 0 and again["skipped"] == 3 and len(sm.spools) == 3            # running it twice copies nothing twice
    # once Spoolman is the home, the copied spool on Workshop is loaded there
    c.put("/api/spoolman", json={"mode": "spoolman"})
    assert next(iter(app.state.spools.book().on_printer.values())) == first["id"]
    assert c.get("/api/spoolman").json()["builtin_spools"] == 0


def test_copy_in_adds_back_a_print_that_is_running_so_it_is_not_counted_twice(settings, db):
    sm = FakeSpoolman()
    app, c, (pid,) = make(settings, db, sm, mode=False)
    sid = c.post("/api/spools", json={"brand": "X", "material": "PETG", "color_hex": "#112233", "net_g": 1000, "printer_id": pid}).json()["id"]
    db.upsert_jobs(pid, [job_from_history(history_item("000009", "big.gcode.3mf", status="in_progress", start=time.time() - 600, used=4200.0, est_len=4200.0, est_w=12.52))])
    app.state.spools.changed()
    assert c.get(f"/api/spools/{sid}").json()["spool"]["left_g"] == pytest.approx(987.5, abs=0.1)         # 12.5 g are off already
    c.put("/api/spoolman", json={"url": "http://10.0.0.100:7912"})
    c.post("/api/spoolman/copy-in", json={"apply": True})
    assert next(iter(sm.spools.values()))["remaining_weight"] == 1000.0                                  # the whole print is still to be reported
