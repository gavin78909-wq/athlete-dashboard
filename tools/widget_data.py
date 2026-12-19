#!/usr/bin/env python3
"""Turn the dashboard's data.json into the small data.json of the iPhone widget.

Usage: python3 tools/widget_data.py <dashboard data.json> <widget data.json out>
"""
import json, sys

def short_detail(t):
    """The workout's key cue, e.g. 'HR under 148 bpm': the first clause, 34 characters at most."""
    t = (t or "").split("(")[0].split(",")[0].split(";")[0].strip().rstrip(".")
    return t if len(t) <= 34 else t[:34].rsplit(" ", 1)[0]

def short_race(name):
    """A race name that fits a widget line: 14 characters at most, first word + distance when longer."""
    n = (name or "").replace("50M", "50").strip()
    if len(n) <= 14: return n
    w = n.split()
    return (w[0] + " " + w[-1])[:14] if len(w) > 1 else n[:14]
from datetime import datetime, timezone

src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src))
SHORT = {"HRV": "HRV", "Resting HR": "RHR", "Sleep": "Sleep", "Load": "Load", "Easy-run pace": "Pace"}

def short_name(item):
    for k, v in SHORT.items():
        if item.startswith(k):
            return v
    return item.split(",")[0][:5]

def short_value(v):
    v = (v or "").replace(" avg", "").strip()
    return v[:7]

signals = [{"name": short_name(r.get("item", "")), "value": short_value(r.get("value")), "good": r.get("status") == "good"}
           for r in (d.get("readiness") or [])][:5]
tp = (d.get("today_plan") or [None])[0] or {}
if tp.get("miles"):
    today = f"{(tp.get('kind') or 'Run').capitalize()} run {tp['miles']:g} mi"
    if len(today) > 13:
        today = f"{(tp.get('kind') or 'Run').capitalize()} {tp['miles']:g} mi"
elif tp.get("lift"):
    today = "Lift day"
else:
    today = "Rest day"
wk = d.get("week") or {}
days = [round(x.get("run_mi") or 0, 1) for x in (d.get("week_days") or [])][:7]
verdict = ((d.get("verdict") or {}).get("verdict") or "")[:10]
w = {
    "at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "verdict": verdict,
    "today": today[:13],
    "signals": signals,
    "weekStart": wk.get("week_start", ""),
    "weekMi": wk.get("mi", 0),
    "targetLo": wk.get("target_lo", 0),
    "targetHi": wk.get("target_hi", 0),
    "days": days,
    "device": ((d.get("pulled") or {}).get("device") or "")[:14],
}
json.dump(w, open(out, "w"), ensure_ascii=False)
w["race"] = short_race((next((r for r in (d.get("races") or []) if not r.get("done")), {}) or {}).get("name", ""))
w["raceDate"] = (next((r for r in (d.get("races") or []) if not r.get("done")), {}) or {}).get("date", "")
json.dump(w, open(out, "w"), ensure_ascii=False)
print(json.dumps({k: w[k] for k in ("verdict", "today", "weekMi", "race")}))


# ---- Extra widgets for the stack: race, week, lifting, today. Written beside the readiness file.
import os
base = os.path.dirname(os.path.abspath(out))
at = w["at"]
def save(name, obj):
    os.makedirs(os.path.join(base, name), exist_ok=True)
    json.dump({"at": at, **obj}, open(os.path.join(base, name, "data.json"), "w"), ensure_ascii=False)

g = d.get("goal") or {}
race = next((r for r in (d.get("races") or []) if not r.get("done")), {}) or {}
save("race", {
    "name": race.get("title") or g.get("race", ""),
    "short": short_race(race.get("name")),
    "date": race.get("date") or g.get("date", ""),
    "start": race.get("start", ""),
    "place": (race.get("long") or "").split("·")[-1].strip().replace(" Reservation", "")[:20] if "·" in (race.get("long") or "") else "",
    "distanceMi": g.get("distance_mi", 0),
    "longestMi": g.get("longest_12mo_mi", 0),
    "weeks": [{"start": p.get("week_start"), "phase": p.get("phase"), "target": p.get("target"), "long": p.get("long_target")} for p in (d.get("plan") or [])][:12],
    "focus": (g.get("week_focus") or "")[:90],
})
wd = d.get("week_days") or []
save("week", {
    "weekStart": wk.get("week_start", ""), "mi": wk.get("mi", 0), "lo": wk.get("target_lo", 0), "hi": wk.get("target_hi", 0),
    "runs": wk.get("runs", 0), "longMi": wk.get("long_mi", 0), "lifts": wk.get("strength_n", 0), "liftsTarget": wk.get("lifts_target") or 0,
    "days": [{"date": x.get("date"), "mi": round(x.get("run_mi") or 0, 1), "plannedMi": x.get("planned_mi") or 0, "lift": ((x.get("done") or "").split("|")[-1].split("·")[0].strip() if x.get("done") and "·" in (x.get("done") or "") else "")} for x in wd][:7],
})
ll = d.get("last_lift") or {}
def best(sets):
    b = max(sets, key=lambda s: s[0] * (1 + s[1] / 30)) if sets else None
    return f"{b[0]:g} × {b[1]}" if b else ""
lifts = sorted(d.get("lifts") or [], key=lambda x: x.get("last_date") or "", reverse=True)
save("lifting", {
    "date": ll.get("date", ""), "name": ll.get("name", ""), "sets": ll.get("sets", 0), "reps": ll.get("reps", 0), "volumeLb": ll.get("volume_lb", 0),
    "exercises": [{"name": e.get("name", "")[:24], "best": best(e.get("sets") or [])} for e in (ll.get("exercises") or [])][:6],
    "weekLifts": wk.get("strength_n", 0), "weekTarget": wk.get("lifts_target") or 0,
    "top": [{"name": x["exercise"][:24], "e1rm": round(x.get("best_e1rm") or 0), "best": x.get("best_set", ""), "date": x.get("best_date", "")} for x in lifts][:6],
})
wo = d.get("workout") or {}
st = d.get("steps") or {}
sl = (d.get("sleep") or [{}])[-1]
save("today", {
    "date": wo.get("date") or tp.get("date", ""), "title": (wo.get("title") or today)[:28], "detail": short_detail(wo.get("detail")),
    "extra": (wo.get("strength") or "")[:70], "kind": tp.get("kind") or "rest", "miles": tp.get("miles") or 0,
    "stepsGoal": st.get("goal") or 0, "stepsYesterday": st.get("yesterday") or 0,
    "sleepH": sl.get("total_h") or 0, "sleepGoalH": 7,
})
lr = d.get("last_run") or {}
def shape(pts, n=120):
    # route in metres from its own centre (no real coordinates) -> 0..1 square, north up, at most n points
    pts = [p for p in pts if isinstance(p, (list, tuple)) and len(p) == 2]
    if len(pts) < 2: return []
    step = max(1, -(-len(pts) // n)); pts = pts[::step] + ([pts[-1]] if (len(pts) - 1) % step else [])
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys); span = max(x1 - x0, y1 - y0, 1)
    return [[round((x - x0 + (span - (x1 - x0)) / 2) / span, 3), round((y1 - y + (span - (y1 - y0)) / 2) / span, 3)] for x, y in pts]
def world_path(pts, n=120):
    # the route as Web Mercator world fractions (0..1), for the Last run widget's map. Needs the private route_center.json
    try: c = json.load(open(os.path.join(os.path.dirname(os.path.abspath(src)), "route_center.json")))
    except Exception: return []
    import math
    pts = [p for p in pts if isinstance(p, (list, tuple)) and len(p) == 2]
    if len(pts) < 2: return []
    step = max(1, -(-len(pts) // n)); pts = pts[::step] + ([pts[-1]] if (len(pts) - 1) % step else [])
    kx = 111320 * math.cos(math.radians(c["lat"])); out = []
    for x, y in pts:
        lat, lon = c["lat"] + y / 110540, c["lon"] + x / kx; s_ = math.sin(math.radians(lat))
        out.append([round((lon + 180) / 360, 8), round(0.5 - math.log((1 + s_) / (1 - s_)) / (4 * math.pi), 8)])
    return out
runs = [x for x in (d.get("sessions") or []) if x.get("sport") == "Run"][:6]
if not runs:   # no session list (demo data): newest runs from the galaxy list
    runs = [{"date": x.get("d", ""), "mi": x.get("mi"), "min": x.get("min")} for x in reversed(d.get("universe") or []) if x.get("s") == "run"][:6]
save("run", {
    "date": lr.get("date", ""), "time": lr.get("time") or "", "name": (lr.get("name") or "Run")[:28], "kind": lr.get("kind") or "",
    "mi": lr.get("mi") or 0, "min": lr.get("min") or 0, "pace": lr.get("pace") or "", "hr": round(lr.get("hr") or 0), "gainFt": lr.get("gain_ft") or 0,
    "te": lr.get("te") or 0, "zones": [round(z or 0, 1) for z in (lr.get("zones_min") or [])][:5],
    "route": shape(lr.get("route") or []),
    "world": world_path(lr.get("route") or []),
    "recent": [{"date": x.get("date", ""), "mi": round(x.get("mi") or 0, 2), "min": round(x.get("min") or 0)} for x in runs],
    # lifts and other workouts, for the widget's Runs / + Lifts / All switch
    "extra": [{"date": x.get("date", ""), "sport": x.get("sport") or "Workout", "name": (x.get("lift") or x.get("name") or x.get("sport") or "Workout")[:20],
               "mi": round(x.get("mi") or 0, 2), "min": round(x.get("min") or 0), "sets": x.get("sets") or 0, "lb": round(x.get("volume_lb") or 0)}
              for x in (d.get("sessions") or []) if x.get("sport") and x.get("sport") != "Run"][:16],
})
