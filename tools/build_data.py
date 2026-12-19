"""Builds the DATA object for the redesigned dashboard from the refresh outputs + a few extra Garmin reads."""
import json, os, sys, io, zipfile, hashlib, math, urllib.request, urllib.parse, datetime as dt
from collections import Counter, defaultdict
from garmin_fit_sdk import Decoder, Stream
G = os.environ.get("DASH_WORK") or sys.exit("set DASH_WORK to the refresh work folder")
O = lambda n: json.load(open(f"{G}/out/{n}.json"))
CFG = json.load(open(f"{G}/config.json"))
GOALC = CFG["goal"]; PREVR = CFG.get("previous_race")
BASE = "https://personal.connectapi.garmin.com"
key = os.environ["GARMIN_API_KEY"]
TOK = urllib.request.urlopen(urllib.request.Request(BASE + "/personalapitoken-service/personal-api/personal-api-key/token", method="POST", headers={"Authorization": f"ApiKey {key}"}), timeout=60).read().decode().strip()
def get(p, params=None, raw=False):
    u = BASE + p + ("?" + urllib.parse.urlencode(params) if params else "")
    with urllib.request.urlopen(urllib.request.Request(u, headers={"Authorization": f"Bearer {TOK}", "Accept": "*/*" if raw else "application/json"}), timeout=120) as x:
        b = x.read(); return b if raw else (json.loads(b) if b else None)

settings = {r["key"]: r["value"] for r in O("settings")}
TODAY = dt.date.fromisoformat(settings["Data through"])
d = lambda n: str(TODAY - dt.timedelta(days=n))
r1 = lambda x, n=1: None if x is None else round(x, n)

# ---- fresh Garmin reads
acts = get("/activitylist-service/activities/search/activities", {"start": 0, "limit": 60})
sleep = get("/sleep-service/sleep/dailySleepSummariesByDate", {"startDate": d(13), "endDate": str(TODAY)}) or []
sleep = [s for s in sleep if isinstance(s, dict) and s.get("calendarDate")]  # Garmin can return a placeholder with no date
dsum = (get("/usersummary-service/v2/dailysummaries", {"startDate": d(13), "endDate": str(TODAY)}) or {}).get("data", [])
zones = [z for z in get("/biometric-service/heartRateZones/v2") if z["sport"] == "DEFAULT"][0]

# ---- device name + trimmed route from the latest GPS activity
gps = next(a for a in acts if a.get("startLatitude") is not None)
raw = get(f"/download-service/files/activity/{gps['activityId']}", raw=True)
z = zipfile.ZipFile(io.BytesIO(raw)); fit = z.read([n for n in z.namelist() if n.lower().endswith(".fit")][0])
msgs, _ = Decoder(Stream.from_byte_array(bytearray(fit))).read()
PRODUCT = {"fenix_e": "fēnix E", "fenix7": "fēnix 7", "fenix7_pro": "fēnix 7 Pro", "fenix8": "fēnix 8", "epix2": "epix 2", "epix2_pro": "epix Pro",
           "fr965": "Forerunner 965", "fr955": "Forerunner 955", "fr265": "Forerunner 265", "fr255": "Forerunner 255", "fr165": "Forerunner 165", "fr970": "Forerunner 970", "fr570": "Forerunner 570",
           "venu3": "Venu 3", "instinct2": "Instinct 2", "instinct3": "Instinct 3", "enduro3": "Enduro 3", "edge_1040": "Edge 1040"}
gp = msgs["file_id_mesgs"][0].get("garmin_product")
DEVICE = "Garmin " + PRODUCT.get(gp, str(gp).replace("_", " ").title())
pts = [(r["position_lat"] * 180 / 2**31, r["position_long"] * 180 / 2**31, r.get("distance") or 0) for r in msgs["record_mesgs"] if r.get("position_lat") is not None]
total = max(p[2] for p in pts)
keep = [p for p in pts if 500 <= p[2] <= total - 500]             # trim ~500 m at each end
lat0 = sum(p[0] for p in keep) / len(keep); lon0 = sum(p[1] for p in keep) / len(keep)
kx = 111320 * math.cos(math.radians(lat0))
xy = [(round((p[1] - lon0) * kx), round((p[0] - lat0) * 110540)) for p in keep]   # metres from the route's own centre: no absolute coordinates kept
step = max(1, len(xy) // 300); route = xy[::step] + [xy[-1]]
json.dump({"lat": round(lat0, 5), "lon": round(lon0, 5), "activity": str(gps["activityId"])}, open(f"{G}/route_center.json", "w"))   # private, for the Last run widget's map only: never in data.json or the site

# ---- today
runs = O("runs"); lr = runs[-1]
z_s = [round((gps.get(f"hrTimeInZone_{i}") or 0) / 60, 1) for i in range(1, 6)]
try: po = json.load(open(f"{G}/po_workouts.json")).get("items") or []
except (OSError, ValueError): po = []
lw = po[0] if po else None
last_lift = None if not lw else dict(date=lw["date"], name=lw["name"], exercises=[dict(name=e["name"].replace("Pullodown", "Pulldown"), sets=[[s["weight"], s["reps"]] for s in e["sets"] if s.get("label") != "warmup"]) for e in lw["exercises"]])
ls = (O("lift_sessions") or [None])[-1]
if last_lift and ls: last_lift.update(sets=ls["sets"], reps=ls["reps"], volume_lb=ls["volume_lb"])
wk = O("weeks")[-1]; plan = O("plan"); goal = O("goal")[0]
# this week's plan row; before the plan starts use its first week, after the race its last
CURW = next((p for p in plan if p["week_end"] == wk["week_end"]), plan[0] if wk["week_end"] < plan[0]["week_end"] else plan[-1])
cal = {c["date"]: c for c in O("calendar")}
week_days = []
ws = dt.date.fromisoformat(wk["week_start"])
for i in range(7):
    day = ws + dt.timedelta(days=i); c = cal.get(str(day), {})
    week_days.append(dict(date=str(day), done=c.get("done"), run_mi=c.get("run_mi"), planned=c.get("planned"), planned_kind=c.get("planned_kind"), planned_mi=c.get("planned_mi"), lift=c.get("planned_lift")))
wp = O("week_plan"); wo = O("workout")[0]

# ---- health
daily = O("daily")
last30 = [x for x in daily if x["date"] > d(30)]
hr_series = [dict(date=x["date"], hrv=x["hrv"], lo=x["hrv_bl_lo"], hi=x["hrv_bl_hi"], rhr=x["rhr"], rhr_base=r1(x["rhr_base60"]), rhr_sd=r1(x["rhr_sd60"])) for x in last30]
nights = []
for s in sorted(sleep, key=lambda s: s["calendarDate"])[-7:]:
    nights.append(dict(date=s["calendarDate"], total_h=r1((s.get("sleepTimeSeconds") or 0) / 3600, 2), deep=r1((s.get("deepSleepSeconds") or 0) / 3600, 2), light=r1((s.get("lightSleepSeconds") or 0) / 3600, 2),
                       rem=r1((s.get("remSleepSeconds") or 0) / 3600, 2), awake=r1((s.get("awakeSleepSeconds") or 0) / 3600, 2), score=(s.get("sleepScores") or {}).get("overall", {}).get("value"),
                       need_h=r1(((s.get("sleepNeed") or {}).get("actual") or 0) / 60, 2) if isinstance(s.get("sleepNeed"), dict) else None,
                       bed=dt.datetime.utcfromtimestamp(s["sleepStartTimestampLocal"] / 1000).strftime("%H:%M") if s.get("sleepStartTimestampLocal") else None,
                       wake=dt.datetime.utcfromtimestamp(s["sleepEndTimestampLocal"] / 1000).strftime("%H:%M") if s.get("sleepEndTimestampLocal") else None))
bb = [dict(date=x["calendarDate"], stress=(x.get("stress") or {}).get("avgLevel"), bb_hi=(x.get("bodyBattery") or {}).get("maxValue"), bb_lo=(x.get("bodyBattery") or {}).get("minValue"),
           charged=(x.get("bodyBattery") or {}).get("chargedValue"), drained=(x.get("bodyBattery") or {}).get("drainedValue")) for x in sorted(dsum, key=lambda x: x["calendarDate"])]
st = O("steps")[0]

# ---- workouts
TYPE = {"running": "Run", "trail_running": "Run", "treadmill_running": "Run", "strength_training": "Strength", "cycling": "Ride", "indoor_cycling": "Ride", "road_biking": "Ride", "virtual_ride": "Ride",
        "lap_swimming": "Swim", "open_water_swimming": "Swim", "hiking": "Hike", "walking": "Walk"}
sessions = []
for a in acts:
    day = a["startTimeLocal"][:10]
    if day <= d(28): continue
    sessions.append(dict(date=day, time=a["startTimeLocal"][11:16], sport=TYPE.get(a["activityType"]["typeKey"], a["activityType"]["typeKey"].replace("_", " ").title()), src="garmin",
                         name=a.get("activityName"), mi=r1((a.get("distance") or 0) / 1609.344, 2) or None, min=round((a.get("movingDuration") or a.get("duration") or 0) / 60), hr=r1(a.get("averageHR"), 0), load=r1(a.get("activityTrainingLoad"), 0)))
g_strength_days = {s["date"] for s in sessions if s["sport"] == "Strength"}
for w in po:
    if w["date"] <= d(28): break
    lsx = next((x for x in O("lift_sessions") if x["date"] == w["date"]), None)
    if w["date"] in g_strength_days:   # same session recorded on the watch: attach the lift detail
        for s in sessions:
            if s["date"] == w["date"] and s["sport"] == "Strength": s.update(lift=w["name"], sets=lsx and lsx["sets"], volume_lb=lsx and lsx["volume_lb"])
        continue
    sessions.append(dict(date=w["date"], time=None, sport="Strength", src="po", name=w["name"], lift=w["name"], sets=lsx and lsx["sets"], volume_lb=lsx and lsx["volume_lb"]))
sessions.sort(key=lambda s: (s["date"], s["time"] or "99"), reverse=True)
load = [dict(date=x["date"], acute=r1(x["load_7d"], 0), chronic=r1(x["load_28d_wk"], 0)) for x in daily if x["date"] > d(120)]
vo2 = [dict(date=r["date"], v=r["vo2"]) for r in runs if r.get("vo2")]
lift_weekly = O("lift_weekly"); weeks4 = sorted({x["week_end"] for x in lift_weekly})[-4:]
by_group = defaultdict(int)
for x in lift_weekly:
    if x["week_end"] in weeks4: by_group[x["group"]] += x["sets"]
lift_prs = sorted([p for p in O("lift_prs") if p["sessions"] >= 6 and p["group"] not in ("Core",)], key=lambda p: -p["sessions"])[:6]
sets_all = O("lift_sets")
for p in lift_prs:
    p["series"] = [[s["date"], s["e1rm"]] for s in sets_all if s["exercise"] == p["exercise"] and s.get("e1rm")]

DATA = dict(
    pulled=dict(date=str(TODAY), at=settings["Refreshed at"], device=DEVICE),
    verdict=O("verdict")[0], readiness=O("readiness"), today_plan=wp, workout=wo, goal=goal, week=dict(**wk, target_lo=CURW["target_lo"], target_hi=CURW["target_hi"], lifts_target=CURW.get("strength") and goal["strength_target"]),
    week_days=week_days,
    last_run=dict(date=lr["date"], time=gps["startTimeLocal"][11:16], name=gps.get("activityName"), mi=lr["dist_mi"], min=lr["moving_min"], pace=lr["pace"], hr=lr["avg_hr"], load=lr["load"], gain_ft=round(gps.get("elevationGain", 0) * 3.281),
                  kind=lr["kind"], zones_min=z_s, te=r1(gps.get("aerobicTrainingEffect")), route=route, trimmed_m=500, same_activity=str(gps["activityId"]) == lr["id"]),
    last_lift=last_lift, steps=st,
    sleep=nights, sleep_need_h=daily[-1]["sleep_need_h"], hr=hr_series, hrv_now=dict(v3=O("readiness")[0]["value"], base=r1(daily[-1]["hrv_base60"], 0)), stress=bb,
    sessions=sessions, load=load, vo2=vo2, lift_groups=sorted(([g, n] for g, n in by_group.items()), key=lambda x: -x[1]), lift_weeks=weeks4, lifts=lift_prs,
    lift_volume=[[w["week_end"], sum(x["volume_lb"] for x in lift_weekly if x["week_end"] == w["week_end"]), w["strength_n"]] for w in O("weeks")[-12:]],
    plan=plan, races=([dict(PREVR, done=True)] if PREVR else []) + [dict(name=goal["race"], title=GOALC.get("title") or goal["race"], long=GOALC.get("long") or GOALC.get("race_long") or goal["race"], date=goal["date"],
        start=GOALC.get("start"), facts=GOALC.get("facts") or [], facts_source=GOALC.get("facts_source"), done=False)],
    zones=dict(floors=[zones[f"zone{i}Floor"] for i in range(1, 6)], max=zones["maxHeartRateUsed"], lthr=zones["lactateThresholdHeartRateUsed"], rhr=zones["restingHeartRateUsed"], easy_ceiling=CFG.get("easy_ceiling") or round(0.85 * (zones["lactateThresholdHeartRateUsed"] or 0.9 * zones["maxHeartRateUsed"]))),
    prs=O("prs"), score=O("score_now")[0],
)
# ---- universe: every session of the last 12 months
_prd = {p["date"] for p in O("prs")}
uni = []
for r in runs: uni.append(dict(d=r["date"], s="run", t=f'{r["kind"]} run', mi=r["dist_mi"], min=round(r["moving_min"]), pace=r["pace"], hr=r1(r["avg_hr"], 0), load=r1(r["load"], 0), loc=r.get("loc"), pr=r["date"] in _prd))
for r in O("rides"): uni.append(dict(d=r["date"], s="ride", t=f'{r["type"]} ride', mi=r["dist_mi"], min=round(r["moving_min"]), hr=r1(r["avg_hr"], 0), load=r1(r["load"], 0)))
for r in O("swims"): uni.append(dict(d=r["date"], s="swim", t=f'{r["type"]} swim', yd=r["dist_yd"], min=round(r["moving_min"]), pace=r["pace_100yd"], hr=r1(r["avg_hr"], 0), load=r1(r["load"], 0)))
_poex = {w["date"]: [e["name"].replace("Pullodown", "Pulldown") for e in w["exercises"]] for w in po}
for r in O("lift_sessions"): uni.append(dict(d=r["date"], s="lift", t=r["name"], sets=r["sets"], reps=r["reps"], vol=r["volume_lb"], ex=_poex.get(r["date"])))
uni.sort(key=lambda x: x["d"])
for u in uni:
    if PREVR and u["d"] == PREVR["date"] and u["s"] == "run": u["race"] = f'{PREVR["name"]} · {PREVR.get("result", "")}'.strip(" ·")
DATA["universe"] = uni
# ---- sources: days with data in the last 90
d90 = [x for x in daily if x["date"] > d(90)]
cov = lambda k: sum(1 for x in d90 if x.get(k) is not None)
u90 = [u for u in uni if u["d"] > d(90)]
DATA["sources"] = dict(days=len(d90), garmin=dict(hrv=cov("hrv"), rhr=cov("rhr"), sleep=cov("sleep_h"), steps=cov("steps"), stress=cov("stress"),
        workouts=len({u["d"] for u in u90 if u["s"] != "lift"}), acts=sum(1 for u in uni if u["s"] != "lift"), last=acts[0]["startTimeLocal"][:16].replace("T", " ")),
    po=dict(lift_days=len({u["d"] for u in u90 if u["s"] == "lift"}), workouts=len(po), exercises=len({e["name"] for w in po for e in w["exercises"]}), first=po[-1]["date"], last=po[0]["date"]) if po else None)
# ---- 90-day series for card details
DATA["trend"] = [dict(date=x["date"], hrv=x["hrv"], rhr=x["rhr"], sleep=r1(x["sleep_h"], 2), steps=x["steps"], stress=x.get("stress"), load=r1(x["load_7d"], 0)) for x in d90]
DATA["easy"] = [dict(date=r["date"], p=r["pace140_min"]) for r in runs if r.get("pace140_min") and r["date"] > d(120)]
# ---- race estimates from the 10K PR (Riegel). Garmin's own predictions are not available through the personal API.
_k = next((p for p in O("prs") if p["event"] == "10K"), None)
if _k:
    _s = sum(int(v) * 60 ** i for i, v in enumerate(reversed(_k["time"].split(":"))))
    def _f(sec): sec = round(sec); return f"{sec // 3600}:{sec % 3600 // 60:02d}:{sec % 60:02d}" if sec >= 3600 else f"{sec // 60}:{sec % 60:02d}"
    DATA["estimates"] = dict(base=f'10K PR {_k["time"]}', base_date=_k["date"], rows=[[n, _f(_s * (km / 10) ** 1.06)] for n, km in (("5K", 5), ("Half marathon", 21.0975), ("Marathon", 42.195))])
_lift = {x["date"]: x["session"] for x in O("lift_sessions")}
DATA["days"] = [dict(date=c["date"], mi=c.get("run_mi"), done=c.get("done"), lift=_lift.get(c["date"])) for c in sorted((c for c in O("calendar") if c["date"] <= str(TODAY)), key=lambda c: c["date"])[-84:]]
DATA["cfg"] = dict(title=CFG.get("title"), lift_log=CFG.get("lift_log") if po else None, set_on=GOALC.get("set_on"), refresh_time=CFG.get("refresh_time"), gaps=CFG.get("gaps") or [], locked=CFG.get("locked", False))
json.dump(DATA, open(os.path.join(G, "data.json"), "w"), separators=(",", ":"))
print("device", DEVICE, "route pts", len(route), "sessions", len(sessions), "nights", len(nights), "stress days", len(bb), "bytes", os.path.getsize(os.path.join(G, "data.json")))
print(json.dumps(nights[-2:])); print(json.dumps(bb[-2:])); print(json.dumps(sessions[:6])); print(DATA["week"]); print(DATA["lift_groups"]); print([p["exercise"] for p in lift_prs])
