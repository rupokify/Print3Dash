from datetime import datetime

from print3dash.analytics import (actual_grams, build_overview, build_prints, clean_name, downsample, heaviest,
                                  layer_ranges, material, status_group)
from print3dash.db import job_from_history

from conftest import history_item

NOW = datetime(2026, 12, 24, 15, 0).timestamp()


def row(**kw):
    kw.setdefault("start", NOW - 3600)
    start = kw.pop("start")
    return job_from_history(history_item(start=start, **kw))


def test_job_from_history_flattens_metadata():
    r = row()
    assert r["filament_type"] == "PETG" and r["est_weight_g"] == 12.52 and r["thumb"].endswith("plate_1.png")
    assert r["layer_height"] == 0.2


def test_multicolour_filament_type_uses_first_slot():
    item = history_item(ftype="PETG;PLA;ABS")
    assert job_from_history(item)["filament_type"] == "PETG"


def test_actual_grams_uses_slicer_ratio():
    # 4398 mm used of 4200 mm estimated at 12.52 g -> about 13.1 g
    assert round(actual_grams(row()), 1) == 13.1


def test_actual_grams_falls_back_to_density():
    r = row(est_len=None, est_w=None, used=1000.0)
    # 1 m of 1.75 mm PETG: pi * 0.0875^2 * 100 cm * 1.27 g/cm3 = 3.05 g
    assert round(actual_grams(r), 2) == 3.05


def test_zero_filament_is_zero_grams():
    assert actual_grams(row(used=0.0)) == 0.0


def test_status_groups_and_names():
    assert status_group("completed") == "success" and status_group("cancelled") == "cancelled"
    assert status_group("error") == "failed" and status_group("in_progress") == "printing"
    assert clean_name("Phone stand.gcode.3mf") == "Phone stand" and clean_name("a.gcode") == "a"
    assert material({"filament_type": None}) == "Unknown"


def test_overview_counts_and_rates():
    jobs = [row(job_id="1"), row(job_id="2", status="error"), row(job_id="3", status="cancelled"),
            row(job_id="4", status="in_progress", start=NOW - 600)]
    o = build_overview(jobs, days=30, now=NOW)
    k = o["kpis"]
    assert k["finished"] == 3 and k["failed"] == 1 and k["cancelled"] == 1
    assert k["success_rate"] == 33
    assert len(o["series"]["grams"]) == 30 and o["series"]["prints"][-1] == 3
    assert o["materials"][0]["name"] == "PETG"
    assert len(o["heatmap"]) == 35


def test_overview_with_no_jobs():
    o = build_overview([], now=NOW)
    assert o["kpis"]["finished"] == 0 and o["kpis"]["success_rate"] is None and o["materials"] == []


def test_prints_sort_and_filter():
    jobs = [row(job_id="1", used=1000.0, est_len=None, est_w=None), row(job_id="2", used=9000.0, est_len=None, est_w=None, ftype="PLA")]
    by_fil = build_prints(jobs, sort="filament")
    assert [p["id"] for p in by_fil] == ["2", "1"] and by_fil[0]["bar"] == 100
    assert [p["id"] for p in build_prints(jobs, material_filter="pla")] == ["2"]


def test_heaviest_notes():
    jobs = [row(job_id="1"), row(job_id="2", status="error", used=500.0)]
    h = heaviest(jobs)
    assert h[0]["note"].endswith("vs estimate") and h[1]["note"] == "stopped early"


def test_layer_ranges_split_filament_by_layer():
    samples = [{"layer": i, "filament_mm": i * 10.0} for i in range(1, 51)]
    r = layer_ranges(samples, buckets=5)
    assert len(r) == 5 and r[0]["label"] == "Layers 1–10"
    assert all(abs(x["mm"] - 100.0) < 11 for x in r)
    assert layer_ranges([], 5) == []


def test_downsample_keeps_size_bounded():
    assert len(downsample([{"t": i} for i in range(1000)], 300)) == 300


def _lap(name, modified):
    return {"name": name, "modified": modified, "size": 5, "url": f"/x/{name}", "thumb": None}


def test_timelapse_matches_the_print_by_file_name_and_end_time():
    from print3dash.analytics import match_timelapse
    job = {"filename": "vase.gcode.3mf", "end_time": 10_000.0}
    right = _lap("timelapse_vase.gcode.3mf_20261224_1307.mp4", 10_060.0)
    assert match_timelapse(job, [right]) is right
    # another model, the same model printed another time, the wrong extension and a stamp that is not a date: no match
    assert match_timelapse(job, [_lap("timelapse_gear.gcode.3mf_20261224_1307.mp4", 10_060.0)]) is None
    assert match_timelapse(job, [_lap("timelapse_vase.gcode.3mf_20261223_0915.mp4", 4_000.0)]) is None
    assert match_timelapse(job, [_lap("timelapse_vase.gcode.3mf_20261224_1307.jpg", 10_060.0)]) is None
    assert match_timelapse(job, [_lap("timelapse_vase.gcode.3mf_latest.mp4", 10_060.0)]) is None
    # two prints of one model: each gets its own video
    first, second = _lap("timelapse_vase.gcode.3mf_20261224_0900.mp4", 3_660.0), right
    assert match_timelapse({"filename": "vase.gcode.3mf", "end_time": 3_600.0}, [first, second]) is first
    assert match_timelapse(job, [first, second]) is second
    # a print that has not ended, or one with no file name, has none
    assert match_timelapse({"filename": "vase.gcode.3mf", "end_time": None}, [right]) is None
    assert match_timelapse({"end_time": 10_000.0}, [right]) is None
    # a file in a sub-folder matches the plugin's name, which uses only the file's own name
    assert match_timelapse({"filename": "models/vase.gcode.3mf", "end_time": 10_000.0}, [right]) is right
