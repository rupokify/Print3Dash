import sqlite3

import pytest

from print3dash.config import Settings
from print3dash.db import Database, job_from_history
from print3dash.fleet import Fleet, FleetError

from conftest import FakeMoonraker, history_item


def test_environment_printer_seeds_the_first_printer_only(settings, db):
    s = Settings(printer="10.0.0.9", data_dir=settings.data_dir, auth_enabled=False)
    f = Fleet(s, db, FakeMoonraker)
    f.seed_from_environment()
    f.seed_from_environment()
    assert [(p["name"], p["address"]) for p in db.printers()] == [("Printer", "10.0.0.9")]
    db.add_printer("Other", "10.0.0.10")
    db.delete_printer(1)
    f.seed_from_environment()                      # the user has their own printers now: leave them alone
    assert [p["name"] for p in db.printers()] == ["Other"]


def test_add_validates_and_rejects_duplicates(settings, db):
    f = Fleet(settings, db, FakeMoonraker)
    f.add("Workshop", "10.0.0.1", None, False)
    with pytest.raises(FleetError, match="already added as Workshop"):
        f.add("Copy", "http://10.0.0.1:7125", None, False)
    with pytest.raises(FleetError):
        f.add("", "10.0.0.2", None, False)
    with pytest.raises(FleetError):
        f.add("x" * 41, "10.0.0.2", None, False)
    with pytest.raises(FleetError):
        f.add("Bad", "  ", None, False)


def test_colours_rotate_so_printers_look_different(settings, db):
    f = Fleet(settings, db, FakeMoonraker)
    colours = [f.add(f"P{i}", f"10.0.0.{i}", None, False)["color"] for i in range(1, 5)]
    assert len(set(colours)) == 4


def test_printer_limit(settings, db):
    f = Fleet(settings, db, FakeMoonraker)
    for i in range(24):
        f.add(f"P{i}", f"10.0.1.{i}", None, False)
    with pytest.raises(FleetError, match="up to 24"):
        f.add("one too many", "10.0.2.1", None, False)


async def test_test_reports_what_it_found_or_a_plain_reason(settings, db):
    made = {}
    def factory(addr):
        made.setdefault(addr, FakeMoonraker(addr))
        return made[addr]
    f = Fleet(settings, db, factory)
    r = await f.test("10.0.0.1")
    assert r["ok"] and r["files"] == 2 and r["timelapses"] == 1 and r["camera"] is True
    made["10.0.0.2"] = FakeMoonraker("10.0.0.2")
    made["10.0.0.2"].fail = True
    with pytest.raises(FleetError, match="Can't reach 10.0.0.2"):
        await f.test("10.0.0.2")


async def test_changing_the_address_restarts_the_printer(settings, db):
    f = Fleet(settings, db, FakeMoonraker)
    row = f.add("Workshop", "10.0.0.1", None, False)
    old = f.hubs[row["id"]]
    f.update(row["id"], address="10.0.0.77")
    assert f.hubs[row["id"]] is not old and f.hubs[row["id"]].printer["address"] == "10.0.0.77"
    f.update(row["id"], name="Renamed", color="#4361EE")
    assert f.hubs[row["id"]].printer["name"] == "Renamed"
    with pytest.raises(FleetError):
        f.update(row["id"], name="  ")


def test_upgrading_a_single_printer_database(tmp_path):
    """A database made by the first version (jobs without printer_id) keeps its history under printer 1."""
    path = tmp_path / "old.sqlite3"
    c = sqlite3.connect(path)
    c.executescript("""
      CREATE TABLE jobs (job_id TEXT PRIMARY KEY, filename TEXT, status TEXT, start_time REAL, end_time REAL, print_duration REAL,
        total_duration REAL, filament_used_mm REAL, est_weight_g REAL, est_length_mm REAL, est_time_s REAL, filament_type TEXT,
        filament_name TEXT, layer_height REAL, nozzle REAL, slicer TEXT, slicer_version TEXT, thumb TEXT, size INTEGER, updated REAL);
      CREATE TABLE samples (job_id TEXT NOT NULL, t REAL NOT NULL, nozzle REAL, nozzle_target REAL, bed REAL, bed_target REAL,
        chamber REAL, layer INTEGER, filament_mm REAL, speed REAL);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
      INSERT INTO settings VALUES ('record', '1'), ('price_per_kg', '31');
      INSERT INTO jobs (job_id, filename, status, start_time, filament_used_mm) VALUES ('000001', 'a.gcode', 'completed', 1800000000, 1000);
      INSERT INTO samples (job_id, t, nozzle) VALUES ('000001', 5, 250);
    """)
    c.commit(); c.close()
    db = Database(path)
    assert db.job_count(1) == 1 and db.job(1, "000001")["filename"] == "a.gcode"
    assert len(db.samples(1, "000001")) == 1
    p = db.printers()[0]
    assert p["id"] == 1 and p["record"] == 1 and p["import_done"] == 1 and p["address"] == ""
    assert db.settings()["price_per_kg"] == "31"
    s = Settings(printer="10.0.0.5", data_dir=tmp_path, auth_enabled=False)
    Fleet(s, db, FakeMoonraker).seed_from_environment()       # the address comes from the environment
    assert db.printers()[0]["address"] == "10.0.0.5"
    Database(path)                                             # opening it again is harmless


def test_cannot_change_an_address_to_another_printers(settings, db):
    f = Fleet(settings, db, FakeMoonraker)
    a = f.add("Workshop", "10.0.0.1", None, False)
    f.add("Desk", "10.0.0.2", None, False)
    with pytest.raises(FleetError, match="already added as Desk"):
        f.update(a["id"], address="http://10.0.0.2:7125")
    f.update(a["id"], address="10.0.0.1")           # keeping its own address is fine
    assert db.printer(a["id"])["address"] == "10.0.0.1"
