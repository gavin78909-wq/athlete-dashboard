#!/usr/bin/env python3
"""Daily refresh for the Endurance Training Dashboard.

Pulls ~13 months of data from the Garmin Connect Personal API using the
GARMIN_API_KEY environment variable, parses every run/ride/swim FIT file,
computes all metrics, the readiness call and the insights, and writes one
JSON file per dashboard dataset into ./out/.

Usage:  python3 garmin_refresh.py [workdir]      (needs: pip install garmin-fit-sdk numpy pandas)
Nothing is invented: a metric without data is left null and said so.
"""
import datetime as dt, hashlib, io, json, os, sys, time, urllib.error, urllib.parse, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo
import numpy as np, pandas as pd
from garmin_fit_sdk import Decoder, Stream

WORK = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
CACHE, SERIES, OUT = (os.path.join(WORK, d) for d in ("cache", "series", "out"))
for d in (CACHE, SERIES, OUT): os.makedirs(d, exist_ok=True)
def _tz():
    try: return json.load(open(os.path.join(WORK, "config.json"))).get("timezone")
    except (OSError, ValueError): return None
TZ = ZoneInfo(os.environ.get("TRAINING_TZ") or _tz() or "America/New_York")
TODAY = dt.datetime.now(TZ).date()
START = TODAY - dt.timedelta(days=395)          # 12 months shown + a year-ago window + baseline warm-up
SHOW_FROM = TODAY - dt.timedelta(days=365)
# ---- goal and plan: fixed references the athlete set, read from config.json in the work folder (see config.example.json)
try: CFG = json.load(open(os.path.join(WORK, "config.json")))
except (OSError, ValueError) as e: sys.exit(f"config.json missing or unreadable in {WORK}: {e}")
GOAL = CFG["goal"]; PLAN = CFG["plan"]
PLAN_NOTE = GOAL.get("plan_note") or f"{len(PLAN)}-week build to the {GOAL['race']}"
# Run Score's long-run scale. Kept fixed so score history doesn't shift when the goal changes.
SCORE_LONG_REF_MI = CFG.get("score_long_ref_mi") or max(13.1, min(GOAL["distance_mi"], 31.07))
BASE = "https://personal.connectapi.garmin.com"
# -------------------------------------------------------------------- API
def token():
    key = os.environ.get("GARMIN_API_KEY") or sys.exit("GARMIN_API_KEY is not set: add your Garmin Connect personal API key to this environment.")
    req = urllib.request.Request(BASE + "/personalapitoken-service/personal-api/personal-api-key/token", method="POST", headers={"Authorization": f"ApiKey {key}"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.read().decode().strip()
    except urllib.error.HTTPError as e:
        if e.code in (401, 403): sys.exit(f"Garmin refused the API key (HTTP {e.code}): it is wrong or expired. Create a new one on connect.garmin.com.")
        raise
TOKEN = token()
def get(path, params=None, raw=False, cache=True):
    url = BASE + path + ("?" + urllib.parse.urlencode(params) if params else "")
    f = os.path.join(CACHE, hashlib.sha1(url.encode()).hexdigest() + (".bin" if raw else ".json"))
    if cache and os.path.exists(f): return open(f, "rb").read() if raw else json.load(open(f))
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {TOKEN}", "Accept": "*/*" if raw else "application/json"})
    for i in range(5):
        try:
            with urllib.request.urlopen(req, timeout=90) as r: body = r.read(); break
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503) and i < 4: time.sleep(5 * 2 ** i); continue
            raise RuntimeError(f"HTTP {e.code} {path}: {e.read()[:200]!r}")
        except (urllib.error.URLError, ConnectionError, TimeoutError):   # a dropped connection, not an answer from Garmin
            if i == 4: raise
            time.sleep(5 * 2 ** i)
    if raw: open(f, "wb").write(body); return body
    data = json.loads(body) if body else None
    json.dump(data, open(f, "w")); return data

def ranged(fn, chunk=28):
    out, d = [], START
    while d <= TODAY:
        e = min(d + dt.timedelta(days=chunk - 1), TODAY)
        recent = e >= TODAY - dt.timedelta(days=3)   # recent days change as the watch syncs: never cache them
        out.append(fn(d, e, not recent)); d = e + dt.timedelta(days=1)
    return out

def fetch():
    acts, s = [], 0
    while True:
        page = get("/activitylist-service/activities/search/activities", {"start": s, "limit": 99}, cache=False)
        if not page: break
        acts += page; s += len(page)
        if page[-1]["startTimeLocal"][:10] < str(START): break
    acts = [a for a in acts if a["startTimeLocal"][:10] >= str(START)]
    hrv = [x for p in ranged(lambda a, b, c: get(f"/hrv-service/hrv/daily/{a}/{b}", cache=c)) for x in (p or {}).get("hrvSummaries", [])]
    daily = [x for p in ranged(lambda a, b, c: get("/usersummary-service/v2/dailysummaries", {"startDate": str(a), "endDate": str(b)}, cache=c)) for x in (p or {}).get("data", [])]
    sleep = [x for p in ranged(lambda a, b, c: get("/sleep-service/sleep/dailySleepSummariesByDate", {"startDate": str(a), "endDate": str(b)}, cache=c)) for x in (p or []) if x.get("calendarDate")]
    zones = get("/biometric-service/heartRateZones/v2", cache=False)
    return acts, hrv, daily, sleep, zones

# -------------------------------------------------------------------- FIT files
RUN_TYPES = {"running", "treadmill_running", "trail_running", "track_running", "street_running", "indoor_running", "virtual_run", "ultra_run"}
RIDE_TYPES = {"cycling", "indoor_cycling", "road_biking", "virtual_ride", "gravel_cycling", "mountain_biking", "cyclocross", "track_cycling"}
FIT_TYPES = RUN_TYPES | RIDE_TYPES | {"lap_swimming", "open_water_swimming"}
COLS = ["timestamp", "distance", "enhanced_speed", "heart_rate", "enhanced_altitude", "power", "temperature"]
def fit_one(a):
    """Saves one activity's records. Some activities have no readable FIT file (typed in by hand, imported): they keep their summary numbers only."""
    try: _fit_one(a)
    except (RuntimeError, zipfile.BadZipFile, IndexError, KeyError, ValueError) as e: print(f"activity {a['activityId']}: no FIT detail ({e.__class__.__name__}: {str(e)[:80]})", file=sys.stderr)
def _fit_one(a):
    aid = a["activityId"]; out = os.path.join(SERIES, f"{aid}.json")
    if os.path.exists(out): return
    raw = get(f"/download-service/files/activity/{aid}", raw=True)
    z = zipfile.ZipFile(io.BytesIO(raw)); fit = z.read([n for n in z.namelist() if n.lower().endswith(".fit")][0])
    msgs, _ = Decoder(Stream.from_byte_array(bytearray(fit))).read()
    recs = msgs.get("record_mesgs", []); t0 = recs[0]["timestamp"].timestamp() if recs else 0
    cols = {k: [] for k in COLS}
    for r in recs:
        for k in COLS:
            v = r.get(k); cols[k].append(round(v.timestamp() - t0) if k == "timestamp" and v else v)
    m140 = msgs.get("140"); vo2 = None
    if m140 and isinstance(m140[0].get(7), int) and m140[0][7] > 0: vo2 = round(m140[0][7] * 3.5 / 65536, 1)   # undocumented: Garmin VO2 max
    json.dump({"vo2": vo2, "cols": {k: v for k, v in cols.items() if any(x is not None for x in v)}}, open(out, "w"))
def series(aid):
    p = os.path.join(SERIES, f"{aid}.json"); return json.load(open(p)) if os.path.exists(p) else None

# -------------------------------------------------------------------- per-activity metrics
def grade_adjust(spd, g):
    g = np.clip(g, -0.25, 0.25); c = 155.4*g**5 - 30.4*g**4 - 43.3*g**3 + 46.3*g**2 + 19.5*g + 3.6   # Minetti cost curve, flat = 3.6
    return spd * c / 3.6
def miles(a): return a["distance"]/1609.344 if a.get("distance") else None
def run_metrics(a, EASY, HARD):
    r = dict(id=a["activityId"], date=a["startTimeLocal"][:10], start=a["startTimeLocal"], type=a["activityType"]["typeKey"],
        dist_mi=miles(a), moving_min=(a.get("movingDuration") or a.get("duration") or 0)/60, avg_hr=a.get("averageHR"),
        gain_ft=(a.get("elevationGain") or 0)*3.28084, load=a.get("activityTrainingLoad"), te_ana=a.get("anaerobicTrainingEffect"),
        gap_mps=a.get("avgGradeAdjustedSpeed"), spd_mps=a.get("averageSpeed"), lat=a.get("startLatitude"), lon=a.get("startLongitude"))
    s = series(a["activityId"]); r["vo2"] = s.get("vo2") if s else None
    if not s or "heart_rate" not in s["cols"] or "timestamp" not in s["cols"]: return r
    c = s["cols"]
    df = pd.DataFrame({k: c.get(k) for k in ("timestamp", "distance", "enhanced_speed", "heart_rate", "enhanced_altitude", "temperature")}).astype(float).dropna(subset=["timestamp"])
    df = df.set_index("timestamp"); df = df[~df.index.duplicated()]
    df = df.reindex(np.arange(df.index.min(), df.index.max() + 1)).interpolate(limit=5); df["t"] = df.index - df.index.min()
    if df["enhanced_altitude"].notna().any() and df["distance"].notna().any():
        dd, da = df["distance"].diff(30), df["enhanced_altitude"].diff(30); df["grade"] = (da/dd).where(dd > 30).fillna(0)
    else: df["grade"] = 0.0
    df["spd"] = df["enhanced_speed"].rolling(15, center=True, min_periods=5).median(); df["gspd"] = grade_adjust(df["spd"], df["grade"])
    moving = (df["spd"] > 1.6) & df["heart_rate"].notna(); hr = df.loc[moving, "heart_rate"]
    r["temp_watch_c"] = float(df["temperature"].median()) if df["temperature"].notna().any() else None
    r["easy_min"], r["mod_min"], r["hard_min"] = float((hr < EASY).sum()/60), float(((hr >= EASY) & (hr < HARD)).sum()/60), float((hr >= HARD).sum()/60)
    band = moving & (df["t"] > 600) & (df["grade"].abs() < 0.03) & df["heart_rate"].between(135, 145)
    r["gspd_at_140"] = float(df.loc[band, "gspd"].median()) if band.sum() >= 300 else None
    st = df.loc[moving & (df["t"] > 600)]
    if len(st) >= 50*60:
        h = len(st)//2; a1, a2 = st.iloc[:h], st.iloc[h:]
        e1, e2 = a1["gspd"].mean()/a1["heart_rate"].mean(), a2["gspd"].mean()/a2["heart_rate"].mean()
        r["decoupling_pct"] = float((e1 - e2)/e1*100); r["hr_drift_bpm"] = float(a2["heart_rate"].mean() - a1["heart_rate"].mean())
        bins = (st["t"]//300).astype(int)
        r["curve"] = [[int(k*5), round(float(g["heart_rate"].mean()), 1), round(float(26.8224/g["gspd"].mean()), 2)] for k, g in st.groupby(bins) if len(g) > 120]
    return r
def ride_metrics(a):
    r = dict(id=a["activityId"], date=a["startTimeLocal"][:10], type=a["activityType"]["typeKey"], dist_mi=miles(a),
        moving_min=(a.get("movingDuration") or a.get("duration") or 0)/60, avg_hr=a.get("averageHR"), avg_power=a.get("avgPower"), np_=a.get("normPower"),
        spd_mph=(a.get("averageSpeed") or 0)*2.23694, gain_ft=(a.get("elevationGain") or 0)*3.28084, load=a.get("activityTrainingLoad"))
    s = series(a["activityId"])
    if s and "power" in s["cols"] and "heart_rate" in s["cols"]:
        df = pd.DataFrame({k: s["cols"][k] for k in ("power", "heart_rate")}).astype(float).dropna()
        df = df.iloc[600:] if len(df) > 1800 else df
        if len(df) > 1200: r["pw_hr"] = float(df["power"].mean()/df["heart_rate"].mean())
    return r
def swim_metrics(a):
    m, mv = a.get("distance"), a.get("movingDuration") or a.get("duration") or 0
    return dict(id=a["activityId"], date=a["startTimeLocal"][:10], type=a["activityType"]["typeKey"], dist_yd=m*1.09361 if m else None, moving_min=mv/60,
        pace_100yd_s=(mv/(m*1.09361)*100) if m else None, swolf=a.get("averageSwolf"), avg_hr=a.get("averageHR"), load=a.get("activityTrainingLoad"))

# -------------------------------------------------------------------- helpers
def mmss(m):
    if m is None or not np.isfinite(m): return None
    s = int(round(m*60)); return f"{s//60}:{s%60:02d}"
def rd(x, n=2):
    if x is None: return None
    try: x = float(x)
    except (TypeError, ValueError): return None
    return round(x, n) if np.isfinite(x) else None
def nice_date(d): d = pd.Timestamp(d); return f"{d:%b} {d.day}, {d.year}"
def short_date(d): d = pd.Timestamp(d); return f"{d:%b} {d.day}"
LIFT_CATS = {"Push": {"BENCH_PRESS", "PUSH_UP", "SHOULDER_PRESS", "TRICEPS_EXTENSION", "LATERAL_RAISE", "FLYE", "CHEST_FLY"},
             "Pull": {"PULL_UP", "ROW", "CURL", "SHRUG", "LAT_PULLDOWN", "CHIN_UP"},
             "Legs": {"SQUAT", "LUNGE", "DEADLIFT", "HIP_RAISE", "CALF_RAISE", "LEG_CURL", "LEG_PRESS", "STEP_UP", "HIP_STABILITY"},
             "Recovery": {"CORE", "CRUNCH", "PLANK", "SIT_UP", "HIP_SWING", "CARDIO"}}
# corrections you gave for strength sessions Garmin mislabels: {"lifts": {"<activity id or YYYY-MM-DD>": "Push|Pull|Legs|Recovery"}}
try: _OV = json.load(open(os.path.join(WORK, "overrides.json")))
except (OSError, ValueError): _OV = {}
OVERRIDES = _OV.get("lifts", {}) or {}
AVAIL = _OV.get("availability", {}) or {}   # busy days you told me about: one_session (one workout, morning) or off
PO_URL = "https://progressiveoverloadapp.com/api/v1/workouts"
PO_CAT = {"Push": {"chest", "shoulders", "triceps"}, "Pull": {"back", "biceps", "lats", "forearms"},
          "Legs": {"legs", "quads", "quadriceps", "hamstrings", "glutes", "calves"}}
def po_kind(w):
    nm = (w.get("name") or "").lower()
    for k, words in (("Push", ("push",)), ("Pull", ("pull",)), ("Legs", ("leg", "lower"))):
        if any(x in nm for x in words): return k
    score = {k: 0 for k in PO_CAT}
    for e in w.get("exercises") or []:
        for k, cats in PO_CAT.items():
            if (e.get("category") or "").lower() in cats: score[k] += len(e.get("sets") or []) or 1
    best = max(score, key=score.get); return best if score[best] else "Lift"
PO_STORE = os.path.join(WORK, "po_workouts.json")   # snapshot from the Progressive Overload connector; Claude appends new workouts before each refresh
def po_workouts():
    """Your lifting log. Primary: the connector snapshot in work/po_workouts.json. Fallback: the app's REST API
    (key added by the session's network proxy). Empty only if both are unavailable."""
    try:
        items = json.load(open(PO_STORE)).get("items") or []
        if items: return items
    except (OSError, ValueError): pass
    out, off = [], 0
    if (CFG.get("lift_log") or {}).get("api") != "progressiveoverload": return out
    try:
        while True:
            req = urllib.request.Request(f"{PO_URL}?limit=100&offset={off}", headers={"Authorization": "Bearer proxy-injected", "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=30) as r: d = json.load(r)["data"]
            page = d.get("items") or []; out += page; off += len(page)
            if not page or off >= (d.get("total") or 0): break
    except Exception as e:
        print(f"progressive overload: skipped ({e.__class__.__name__})", file=sys.stderr); return []
    return out
PO = po_workouts()
PO_KIND = {}
for _w in PO:
    _k = po_kind(_w)
    if _k != "Lift": PO_KIND[(_w.get("date") or "")[:10]] = _k
GROUP = {"Chest": "Chest", "Back": "Back", "Shoulders": "Shoulders", "Biceps": "Arms", "Triceps": "Arms", "Forearms": "Arms",
         "Legs": "Legs", "Glutes": "Legs", "Calves": "Legs", "Hamstrings": "Legs", "Quads": "Legs", "Core": "Core"}
def lift_outputs(T):
    """Your Progressive Overload log as dashboard tables. Work sets only (warm-ups left out); est. 1RM = weight x (1 + reps/30), as in the app."""
    sess, sets_out, wk = [], [], {}
    e1 = lambda w, r: w * (1 + r / 30)
    for w in sorted(PO, key=lambda x: x.get("date") or ""):
        d = (w.get("date") or "")[:10]
        if not d: continue
        n_sets = reps_t = 0; vol = 0.0; n_ex = 0
        for e in w.get("exercises") or []:
            work = [x for x in (e.get("sets") or []) if x.get("label") != "warmup" and (x.get("reps") or 0) > 0]
            if not work: continue
            n_ex += 1
            ws = [x for x in work if (x.get("weight") or 0) > 1]   # a weight of 0 or 1 means bodyweight
            v = sum((x.get("weight") or 0) * x["reps"] for x in work)
            best = max(ws, key=lambda x: e1(x["weight"], min(x["reps"], 15)), default=None)
            sets_out.append(dict(date=d, session=po_kind(w), exercise=e.get("name"), group=GROUP.get(e.get("category") or "", "Other"),
                equipment=e.get("equipment") or "Other", sets=len(work), reps=sum(x["reps"] for x in work), volume_lb=round(v),
                top_set=f"{best['weight']:g} × {best['reps']}" if best else f"BW × {max(x['reps'] for x in work)}",
                e1rm=round(e1(best["weight"], min(best["reps"], 15)), 1) if best else None))
            n_sets += len(work); reps_t += sum(x["reps"] for x in work); vol += v
            we = (pd.Timestamp(d) + pd.offsets.Week(weekday=5)).strftime("%Y-%m-%d") if pd.Timestamp(d).dayofweek != 5 else d
            g = GROUP.get(e.get("category") or "", "Other"); k_ = (we, g)
            wk.setdefault(k_, [0, 0.0]); wk[k_][0] += len(work); wk[k_][1] += v
        if n_ex: sess.append(dict(date=d, session=po_kind(w), name=w.get("name") or "", exercises=n_ex, sets=n_sets, reps=reps_t, volume_lb=round(vol)))
    weekly = [dict(week_end=a, group=b, sets=c[0], volume_lb=round(c[1])) for (a, b), c in sorted(wk.items())]
    by_ex = {}
    for r in sets_out: by_ex.setdefault(r["exercise"], []).append(r)
    prs = []
    for ex, rows in by_ex.items():
        rr = [r for r in rows if r["e1rm"]]
        if not rr: continue
        b = max(rr, key=lambda r: r["e1rm"]); f = rr[0]; l = rr[-1]
        prs.append(dict(exercise=ex, group=rows[-1]["group"], sessions=len(rows), best_e1rm=b["e1rm"], best_set=b["top_set"], best_date=b["date"],
            first_e1rm=f["e1rm"], last_e1rm=l["e1rm"], last_date=l["date"], change_pct=round((b["e1rm"] / f["e1rm"] - 1) * 100, 1) if f["e1rm"] else None))
    prs.sort(key=lambda r: (-r["sessions"], r["exercise"]))
    return dict(lift_sessions=sess, lift_sets=sets_out, lift_prs=prs, lift_weekly=weekly)

def lift_kind(a):
    """Your correction first, then the Progressive Overload log for that day, then the activity name, then the logged exercise sets."""
    ov = OVERRIDES.get(str(a.get("activityId"))) or OVERRIDES.get((a.get("startTimeLocal") or "")[:10])
    if ov in ("Push", "Pull", "Legs", "Recovery"): return ov
    if (a.get("startTimeLocal") or "")[:10] in PO_KIND: return PO_KIND[(a.get("startTimeLocal") or "")[:10]]
    nm = (a.get("activityName") or "").lower()
    for k, words in (("Push", ("push",)), ("Pull", ("pull", "back")), ("Legs", ("leg", "lower")), ("Recovery", ("recovery", "abs", "core", "mobility", "stretch"))):
        if any(w in nm for w in words): return k
    score = {k: 0 for k in LIFT_CATS}
    for x in a.get("summarizedExerciseSets") or []:
        for k, cats in LIFT_CATS.items():
            if x.get("category") in cats: score[k] += x.get("sets") or 1
    best = max(score, key=score.get)
    return best if score[best] > 0 and list(score.values()).count(score[best]) == 1 else "Lift"

def where(lat):
    if not lat or lat != lat: return "Indoor"
    for lo, hi, name in CFG.get("places") or []:
        if lo < lat < hi: return name
    return "Outdoor"

def latest():
    """Quick check: print the 10 most recent activities as JSON and exit (no other downloads)."""
    page = get("/activitylist-service/activities/search/activities", {"start": 0, "limit": 10}, cache=False)
    print(json.dumps([dict(id=str(a["activityId"]), type=a["activityType"]["typeKey"], start=a["startTimeLocal"], name=a.get("activityName"),
        miles=round(a["distance"] / 1609.344, 2) if a.get("distance") else None, minutes=round((a.get("movingDuration") or a.get("duration") or 0) / 60, 1),
        avg_hr=a.get("averageHR")) for a in page or []]))

def main():
    if "--latest" in sys.argv: return latest()
    acts, hrv, daily, sleep, zones = fetch()
    if not acts: sys.exit("No activities found on this Garmin account in the last 13 months, so there is nothing to build a dashboard from yet. Record or sync a workout, then run this again.")
    with ThreadPoolExecutor(4) as ex: list(ex.map(fit_one, [a for a in acts if a["activityType"]["typeKey"] in FIT_TYPES]))
    z = next((z for z in zones or [] if z.get("sport") == "DEFAULT"), (zones or [{}])[0])
    LTHR, HRMAX = z.get("lactateThresholdHeartRateUsed"), z.get("maxHeartRateUsed")
    if not HRMAX: sys.exit("Garmin has no max heart rate for this account, so effort can't be scored. Set it in Garmin Connect under heart rate zones, then run this again.")
    lt_known = bool(LTHR); LTHR = LTHR or round(0.9 * HRMAX)   # no lactate threshold on Garmin yet: 90% of max HR, labeled as an estimate
    EASY, HARD = round(0.85 * LTHR), LTHR
    T = pd.Timestamp(TODAY)
    # ---------------- runs
    run_types = RUN_TYPES
    R = pd.DataFrame([run_metrics(a, EASY, HARD) for a in acts if a["activityType"]["typeKey"] in run_types])
    for col in ("id", "date", "start", "type", "curve"):
        if col not in R: R[col] = None
    for col in ("dist_mi", "moving_min", "avg_hr", "gain_ft", "load", "te_ana", "gap_mps", "spd_mps", "lat", "lon", "vo2", "gspd_at_140", "decoupling_pct", "hr_drift_bpm", "temp_watch_c", "easy_min", "mod_min", "hard_min"):
        R[col] = R[col].astype(float) if col in R else np.nan   # a column can be empty: no runs, no HR strap, no temperature sensor
    R["d"] = pd.to_datetime(R["date"]); R = R.sort_values("start").reset_index(drop=True)
    R["loc"] = R["lat"].map(where); R.loc[R.type == "treadmill_running", "loc"] = "Indoor"
    R["pace_min"] = 26.8224 / R["spd_mps"]; R["gap_min"] = 26.8224 / R["gap_mps"]
    R["pace140_min"] = 26.8224 / R["gspd_at_140"].astype(float); R["pace140"] = R["pace140_min"].map(mmss)
    R["gain_ft_mi"] = R["gain_ft"] / R["dist_mi"]
    R[["easy_min", "mod_min", "hard_min"]] = R[["easy_min", "mod_min", "hard_min"]].astype(float).fillna(0)
    R["steady_long"] = R["decoupling_pct"].notna() & (R["hard_min"] / R["moving_min"] < 0.05) & (R["type"] != "treadmill_running")
    R["kind"] = np.select([R.type == "treadmill_running", R.dist_mi >= 10, (R.hard_min >= 8) | (R.te_ana.fillna(0) >= 2), R.avg_hr < EASY], ["Treadmill", "Long", "Hard/tempo", "Easy"], np.where(R.avg_hr.isna(), "Outdoor", "Moderate"))   # no HR: effort unknown
    Rs = R[R.d >= pd.Timestamp(SHOW_FROM)]
    runs_out = [dict(id=str(x.id), date=x.date, kind=x.kind, loc=x.loc, dist_mi=rd(x.dist_mi), moving_min=rd(x.moving_min, 1), pace=mmss(x.pace_min), pace_min=rd(x.pace_min, 3),
        gap_min=rd(x.gap_min, 3), avg_hr=rd(x.avg_hr, 0), gain_ft_mi=rd(x.gain_ft_mi, 1), temp_watch_c=rd(x.temp_watch_c, 0), pace140_min=rd(x.pace140_min, 3), pace140=mmss(x.pace140_min),
        decoupling_pct=rd(x.decoupling_pct, 1) if x.steady_long else None, hr_drift_bpm=rd(x.hr_drift_bpm, 1) if x.steady_long else None,
        easy_min=rd(x.easy_min, 1), mod_min=rd(x.mod_min, 1), hard_min=rd(x.hard_min, 1), load=rd(x.load, 0), vo2=rd(x.vo2, 1)) for x in Rs.itertuples()]
    curves = [dict(id=str(x.id), date=x.date, minute=c[0] + 10, hr=c[1], pace_min=c[2]) for x in Rs[Rs.steady_long].itertuples() for c in (x.curve or [])]
    # ---------------- weeks (Sun–Sat)
    wend = lambda d: d + pd.offsets.Week(weekday=5) if d.weekday() != 5 else d
    wk = Rs.groupby(pd.Grouper(key="d", freq="W-SAT")).agg(mi=("dist_mi", "sum"), runs=("dist_mi", "size"), long_mi=("dist_mi", "max"), gain_ft=("gain_ft", "sum"),
        easy_min=("easy_min", "sum"), mod_min=("mod_min", "sum"), hard_min=("hard_min", "sum"))
    wk = wk.reindex(pd.date_range(wend(pd.Timestamp(SHOW_FROM)), wend(T), freq="W-SAT"), fill_value=0); wk["long_mi"] = wk["long_mi"].fillna(0)
    wk["prior4_avg"] = wk["mi"].shift(1).rolling(4).mean(); wk["acwr"] = wk["mi"] / wk["prior4_avg"]
    wk["long_share"] = np.where(wk["mi"] > 0, wk["long_mi"] / wk["mi"].replace(0, np.nan), np.nan); wk["partial"] = wk.index > T
    ST = pd.DataFrame([{"d": pd.Timestamp(a["startTimeLocal"][:10]), "min": (a.get("movingDuration") or a.get("duration") or 0) / 60, "kind": lift_kind(a), "start": a["startTimeLocal"]}
                       for a in acts if a["activityType"]["typeKey"] == "strength_training"])
    _gdays = set(ST.d.dt.strftime("%Y-%m-%d")) if len(ST) else set()
    _po_only = [dict(d=pd.Timestamp(w["date"][:10]), min=max(20.0, 2.5 * sum(len(e.get("sets") or []) for e in w.get("exercises") or [])), kind=po_kind(w), start=w["date"][:10] + "T12:00:00")
                for w in PO if (w.get("date") or "")[:10] not in _gdays and po_kind(w) != "Lift"]
    if _po_only: ST = pd.concat([ST, pd.DataFrame(_po_only)], ignore_index=True) if len(ST) else pd.DataFrame(_po_only)
    if len(ST):
        sw = ST[ST.kind != "Recovery"].groupby(pd.Grouper(key="d", freq="W-SAT")).agg(strength_n=("min", "size"), strength_min=("min", "sum"))
        wk = wk.join(sw); wk[["strength_n", "strength_min"]] = wk[["strength_n", "strength_min"]].fillna(0)
    else: wk["strength_n"] = 0; wk["strength_min"] = 0.0
    weeks_out = [dict(week_end=f"{i:%Y-%m-%d}", week_start=f"{i - pd.Timedelta(days=6):%Y-%m-%d}", mi=rd(x.mi, 1), runs=int(x.runs), long_mi=rd(x.long_mi, 1), gain_ft=rd(x.gain_ft, 0),
        easy_min=rd(x.easy_min, 0), mod_min=rd(x.mod_min, 0), hard_min=rd(x.hard_min, 0), prior4_avg=rd(x.prior4_avg, 1), acwr=rd(x.acwr, 2), long_share=rd(x.long_share, 2), partial=bool(x.partial), strength_n=int(x.strength_n), strength_min=rd(x.strength_min, 0)) for i, x in wk.iterrows()]
    # ---------------- daily recovery
    days = pd.date_range(START, T)
    H = pd.DataFrame(hrv).drop_duplicates("calendarDate") if hrv else pd.DataFrame(columns=["calendarDate"])
    H.index = pd.to_datetime(H["calendarDate"]); H = H.reindex(days)
    Y = pd.DataFrame([{"date": x["calendarDate"], "rhr": (x.get("heartRate") or {}).get("restingValue"), "stress": (x.get("stress") or {}).get("avgLevel"),
        "steps": ((x.get("movement") or {}).get("steps") or {}).get("value"), "steps_goal": ((x.get("movement") or {}).get("steps") or {}).get("goal")} for x in daily], columns=["date", "rhr", "stress", "steps", "steps_goal"]).drop_duplicates("date")
    Y.index = pd.to_datetime(Y["date"]); Y = Y.reindex(days)
    S = pd.DataFrame(sleep, columns=["calendarDate", "sleepTimeSeconds", "sleepStartTimestampLocal", "sleepScores", "sleepNeed"]).drop_duplicates("calendarDate"); S.index = pd.to_datetime(S["calendarDate"]); S = S.reindex(days)
    st_ = pd.to_datetime(S["sleepStartTimestampLocal"].astype(float), unit="ms"); bed = st_.dt.hour + st_.dt.minute / 60; bed = bed.where(bed >= 12, bed + 24)
    L = pd.DataFrame([{"date": a["startTimeLocal"][:10], "load": a.get("activityTrainingLoad") or 0} for a in acts])
    load = L.groupby(pd.to_datetime(L["date"]))["load"].sum().reindex(days, fill_value=0)
    if not any(a.get("activityTrainingLoad") for a in acts): load = load * np.nan   # this watch doesn't compute training load
    D = pd.DataFrame(index=days); g = lambda col, f: col.map(lambda x: f(x) if isinstance(x, dict) else None)
    D["hrv"] = H.get("lastNightAvg"); D["hrv_bl_lo"] = g(H.get("baseline", pd.Series(index=days, dtype=object)), lambda x: x.get("balancedLow")); D["hrv_bl_hi"] = g(H.get("baseline", pd.Series(index=days, dtype=object)), lambda x: x.get("balancedUpper"))
    D = D.astype(float)
    D["hrv_7d"] = D.hrv.rolling(7, min_periods=4).mean(); D["hrv_base60"] = D.hrv.shift(1).rolling(60, min_periods=30).mean(); D["hrv_sd60"] = D.hrv.shift(1).rolling(60, min_periods=30).std()
    D["rhr"] = Y["rhr"].astype(float); D["rhr_7d"] = D.rhr.rolling(7, min_periods=4).mean(); D["rhr_base60"] = D.rhr.shift(1).rolling(60, min_periods=30).mean(); D["rhr_sd60"] = D.rhr.shift(1).rolling(60, min_periods=30).std()
    D["sleep_h"] = S["sleepTimeSeconds"].astype(float) / 3600; D["sleep_7d"] = D.sleep_h.rolling(7, min_periods=4).mean()
    D["sleep_score"] = g(S["sleepScores"], lambda x: (x.get("overall") or {}).get("value")).astype(float)
    D["sleep_need_h"] = g(S["sleepNeed"], lambda x: x.get("actual") / 60 if x.get("actual") else None).astype(float)
    D["bedtime_h"] = bed; D["bedtime_sd14"] = bed.rolling(14, min_periods=7).std()
    D["load"] = load; D["load_7d"] = load.rolling(7).sum(); D["load_28d_wk"] = load.rolling(28).sum() / 4; D["load_ratio"] = D.load_7d / D.load_28d_wk
    D["stress"] = Y["stress"].astype(float)
    D["steps"] = Y["steps"].astype(float); D["steps_goal"] = Y["steps_goal"].astype(float); D["steps_7d"] = D.steps.shift(1).rolling(7, min_periods=4).mean()   # 7 full days before today
    Ds = D[D.index >= pd.Timestamp(SHOW_FROM)]
    daily_out = [{"date": f"{i:%Y-%m-%d}", **{k: rd(v, 2) for k, v in row.items()}} for i, row in Ds.iterrows()]
    # ---------------- rides / swims
    ride_types = RIDE_TYPES; swim_types = {"lap_swimming", "open_water_swimming"}
    RI = pd.DataFrame([ride_metrics(a) for a in acts if a["activityType"]["typeKey"] in ride_types and a["startTimeLocal"][:10] >= str(SHOW_FROM)])
    SW = pd.DataFrame([swim_metrics(a) for a in acts if a["activityType"]["typeKey"] in swim_types and a["startTimeLocal"][:10] >= str(SHOW_FROM)])
    rides_out = [dict(id=str(x.id), date=x.date, type="Indoor" if x.type in ("indoor_cycling", "virtual_ride") else "Outdoor", dist_mi=rd(x.dist_mi, 1), moving_min=rd(x.moving_min, 0),
        avg_hr=rd(x.avg_hr, 0), avg_power=rd(x.avg_power, 0), np_w=rd(x.np_, 0), spd_mph=rd(x.spd_mph, 1) if x.type in ("cycling", "road_biking") else None,
        w_per_bpm=rd(getattr(x, "pw_hr", None), 2), load=rd(x.load, 0), gain_ft=rd(x.gain_ft, 0)) for x in RI.sort_values("date").itertuples()] if len(RI) else []
    swims_out = [dict(id=str(x.id), date=x.date, type="Pool" if x.type == "lap_swimming" else "Open water", dist_yd=rd(x.dist_yd, 0), moving_min=rd(x.moving_min, 0),
        pace_100yd_s=rd(x.pace_100yd_s, 1), pace_100yd=mmss(x.pace_100yd_s / 60) if x.pace_100yd_s else None, swolf=rd(x.swolf, 0), avg_hr=rd(x.avg_hr, 0), load=rd(x.load, 0)) for x in SW.sort_values("date").itertuples()] if len(SW) else []
    # ---------------- quarterly pace at fixed HR (estimate)
    o = Rs[(Rs.type != "treadmill_running") & (Rs.moving_min >= 20) & Rs.gap_mps.notna() & Rs.avg_hr.notna()].copy(); o["q"] = o.d.dt.to_period("Q")
    quarters = []
    for q, gq in o.groupby("q"):
        if len(gq) >= 6 and gq.avg_hr.nunique() > 1:
            k = np.polyfit(gq.avg_hr, gq.gap_mps, 1); p150, p165 = 26.8224 / np.polyval(k, 150), 26.8224 / np.polyval(k, 165)
            if not (0 < p150 < 30 and 0 < p165 < 30): continue   # not a usable fit
            quarters.append(dict(quarter=f"{q.year} Q{q.quarter}", runs=len(gq), pace150_min=rd(p150, 3), pace150=mmss(p150), pace165_min=rd(p165, 3), pace165=mmss(p165), median_temp_c=rd(gq.temp_watch_c.median(), 0)))

    # ================= readiness (rule documented on the Method tab)
    last = D.dropna(subset=["hrv"]).index.max(); t = D.loc[T]
    l3 = D.loc[T - pd.Timedelta(days=2):T]
    hrv3, rhr3, sl3 = l3.hrv.mean(), l3.rhr.mean(), l3.sleep_h.mean()
    def latest_of(col, default=np.nan): v_ = col.loc[:T].dropna(); return v_.iloc[-1] if len(v_) else default   # NaN: no baseline yet (new watch, or not worn at night)
    bl_lo, bl_hi = latest_of(D.hrv_bl_lo), latest_of(D.hrv_bl_hi)
    base_hrv, sd_hrv = latest_of(D.hrv_base60), latest_of(D.hrv_sd60)
    base_rhr, sd_rhr = latest_of(D.rhr_base60), latest_of(D.rhr_sd60)
    need_known = D.sleep_need_h.loc[:T].notna().any(); need = latest_of(D.sleep_need_h, 8.0)
    below = 0
    for v in D.hrv.loc[:T].dropna()[::-1]:
        if v < bl_lo: below += 1
        else: break
    sig, body = [], 0   # body: recovery signals (HRV, resting HR, sleep) that could be scored
    if np.isfinite(hrv3):
        hz = (hrv3 - base_hrv) / sd_hrv
        h_last = D.hrv.get(T); rebound = h_last is not None and np.isfinite(h_last) and h_last >= bl_lo and not (h_last - base_hrv) / sd_hrv < -1
        s = "caution" if (hrv3 < bl_lo or hz < -1) and not rebound else ("good" if hz >= -0.5 else "neutral")
        body += bool(np.isfinite(hz) or np.isfinite(bl_lo))
        sig.append(dict(item="HRV, 3 nights", value=f"{hrv3:.0f} ms", status=s, basis="Measured",
            baseline=" · ".join(([f"avg {base_hrv:.0f}"] if np.isfinite(base_hrv) else []) + ([f"normal {bl_lo:.0f}–{bl_hi:.0f}"] if np.isfinite(bl_lo) else [])) or "no baseline yet",
            note="; ".join(([f"{hz:+.1f} SD vs your 60-day baseline"] if np.isfinite(hz) else [f"{int(D.hrv.notna().sum())} nights recorded so far, 30 needed for your own baseline"])
                + ([f"{'inside' if bl_lo <= hrv3 <= bl_hi else 'below' if hrv3 < bl_lo else 'above'} Garmin's balanced band"] if np.isfinite(bl_lo) else [])) + "." + (f" {below} nights in a row below the band." if below >= 2 else "")))
    elif pd.notna(last): sig.append(dict(item="HRV, 3 nights", value="No data", baseline=f"{base_hrv:.0f} ms 60-day mean" if np.isfinite(base_hrv) else "no baseline yet", status="neutral", basis="Measured", note=f"No HRV recorded in the last 3 nights; last reading {nice_date(last)}."))
    if np.isfinite(rhr3):
        rz = (rhr3 - base_rhr) / sd_rhr
        r_last = D.rhr.get(T); r_ok = r_last is not None and np.isfinite(r_last) and r_last - base_rhr < 3
        s = "caution" if (rz > 1.5 or rhr3 - base_rhr >= 3) and not r_ok else ("good" if rz <= 0.5 else "neutral")
        body += bool(np.isfinite(rz))
        sig.append(dict(item="Resting HR, 3 days", value=f"{rhr3:.0f} bpm", baseline=f"avg {base_rhr:.0f}" if np.isfinite(rz) else "no baseline yet", status=s, basis="Measured",
            note=f"{rhr3 - base_rhr:+.1f} bpm vs baseline ({rz:+.1f} SD). Lower is fresher." if np.isfinite(rz) else f"{int(D.rhr.notna().sum())} days recorded so far, 30 needed for your own baseline."))
    nights = [f"{v:.1f} h" for v in l3.sleep_h if np.isfinite(v)]
    if nights:
        s_last = D.sleep_h.get(T); slept = s_last is not None and np.isfinite(s_last) and s_last >= need - 1.5
        s = "caution" if sl3 < need - 1.5 and not slept else ("neutral" if sl3 < need - 0.5 else "good")
        body += bool(need_known)
        sig.append(dict(item="Sleep, 3 nights", value=f"{sl3:.1f} h avg", baseline=f"need {need:.1f} h" if need_known else f"{need:.0f} h guideline", status=s, basis="Measured",
            note=f"Nights: {', '.join(nights)}." + (f" Bedtime varied by {t.bedtime_sd14:.1f} h (SD) over 14 days." if np.isfinite(t.bedtime_sd14) else "")))
    ratio = t.load_ratio; last_run = R.iloc[-1] if len(R) else None; since = (T - last_run.d).days if len(R) else None
    s = "good" if ratio < 1.3 else ("caution" if ratio > 1.5 else "neutral")
    if np.isfinite(ratio) and (T - pd.Timestamp(L["date"].min())).days >= 27:   # the 4-week average needs 4 weeks of history
        sig.append(dict(item="Load, 7 days", value=f"{t.load_7d:.0f}", baseline=f"avg {t.load_28d_wk:.0f}/wk", status=s, basis="Garmin metric",
            note=f"Ratio {ratio:.2f}." + ("" if last_run is None else f" Last run {nice_date(last_run.d)} ({since} days ago)." if since >= 2 else f" Last run {nice_date(last_run.d)}.")))
    c = R.dropna(subset=["pace140_min"])
    if len(c):
        lc = c.iloc[-1]; prior = c[(c.d < lc.d) & (c.d >= lc.d - pd.Timedelta(days=60))]
        similar = prior[(prior.temp_watch_c - lc.temp_watch_c).abs() <= 4] if pd.notna(lc.temp_watch_c) else prior.iloc[0:0]
        if len(similar) >= 2:
            diff = (lc.pace140_min - similar.pace140_min.median()) * 60
            s = "caution" if diff > 20 else ("good" if diff < -10 else "neutral")
            note = f"{abs(diff):.0f} s/mi {'slower' if diff > 0 else 'faster'} than the median of {len(similar)} comparable runs in similar temperatures (±4°C) over the prior 60 days."
            base = f"avg {mmss(similar.pace140_min.median())} (similar temp)"
        else:
            s = "neutral"; base = f"avg {mmss(prior.pace140_min.median()) if len(prior) else '—'}"
            note = f"Last comparable run {nice_date(lc.d)}{f' at {lc.temp_watch_c:.0f}°C watch temperature' if pd.notna(lc.temp_watch_c) else ''}, with too few similar-temperature runs to compare, so it isn't scored."
        sig.append(dict(item="Easy-run pace", value=f"{lc.pace140}/mi", baseline=base, status=s, basis="Estimate", note=note))
    cautions = [x["item"] for x in sig if x["status"] == "caution"]; phys = [x for x in cautions if x.startswith(("HRV", "Resting"))]
    if len(cautions) >= 3 or below >= 5: verdict = "Rest"
    elif len(cautions) == 2: verdict = "Train easy"
    elif len(phys) == 1: verdict = "Maintain"
    else: verdict = "Push"
    lines = {"Push": "Quality session OK today.", "Maintain": "Train as planned; no extra intensity.",
             "Train easy": "Easy day: short, below your easy ceiling.", "Rest": "Rest or very light movement."}
    goodies = [x["item"].split(",")[0] for x in sig if x["status"] == "good"]
    detail = f"Good: {', '.join(goodies) or 'none'} · Caution: {', '.join(c.split(',')[0] for c in cautions) or 'none'}"
    headline = lines[verdict] + (" Sleep is short, so keep it controlled." if verdict == "Push" and any(c.startswith("Sleep") for c in cautions) else "")
    if not body and verdict == "Push":   # no recovery signal has a baseline or recent data: don't call it a green light
        verdict = "Maintain"; headline = "Train as planned. Not enough recovery data yet to score readiness."
    verdict_out = [dict(date=f"{T:%Y-%m-%d}", verdict=verdict, good=len(goodies), caution=len(cautions), headline=headline, detail=detail)]

    # ================= insights (every number computed here)
    ins = []
    if len(quarters) >= 2:
        q0, q1 = quarters[0], quarters[-1]; delta = (q0["pace150_min"] - q1["pace150_min"]) * 60
        mono = all(quarters[i]["pace150_min"] >= quarters[i + 1]["pace150_min"] for i in range(len(quarters) - 1))
        ins.append(dict(id="fit1", q="1", area="Running fitness", basis="Estimate",
            headline=(f"Yes: {abs(delta):.0f} s/mi faster at 150 bpm than {q0['quarter']}" if delta > 10 else ("Flat: pace at 150 bpm unchanged" if abs(delta) <= 10 else f"Slower: {abs(delta):.0f} s/mi at 150 bpm")),
            measured=f"Pace at 150 bpm (fitted across outdoor runs of 20+ min): {q0['pace150']}/mi in {q0['quarter']}, {q1['pace150']}/mi in {q1['quarter']}.",
            comparison=f"Quarter by quarter, {min(q['runs'] for q in quarters)}–{max(q['runs'] for q in quarters)} runs per quarter.",
            change=f"{abs(delta):.0f} s/mi {'faster' if delta > 0 else 'slower'} at 150 bpm" + (", improving every quarter." if mono and delta > 0 else "."),
            interpretation="This is a regression estimate that mixes run types, so read the direction more than the exact seconds.",
            action="Keep going." if delta > 0 else "Fix intensity and sleep before adding volume."))
    if len(c) >= 6:
        win = c[c.d > T - pd.Timedelta(days=60)]; yago = c[(c.d > T - pd.Timedelta(days=425)) & (c.d <= T - pd.Timedelta(days=305))]
        best = c.loc[c.pace140_min.idxmin()]
        if len(win) >= 3 and len(yago) >= 3:
            dd = (yago.pace140_min.median() - win.pace140_min.median()) * 60
            ins.append(dict(id="fit2", q="1", area="Aerobic efficiency", basis="Measured",
                headline=f"Easy pace vs a year ago: {abs(dd):.0f} s/mi {'faster' if dd > 0 else 'slower'}",
                measured=f"Grade-adjusted pace while HR held at 135–145 bpm (flat, after warm-up): {mmss(yago.pace140_min.median())}/mi a year ago (n={len(yago)}, median watch temp {yago.temp_watch_c.median():.0f}°C) vs {mmss(win.pace140_min.median())}/mi in the last 60 days (n={len(win)}, {win.temp_watch_c.median():.0f}°C).",
                comparison="Last 60 days vs the same weeks a year earlier.", change=f"{abs(dd):.0f} s/mi {'faster' if dd > 0 else 'slower'}. Best of the year: {best.pace140}/mi on {nice_date(best.d)}.",
                interpretation="Under about 10 s/mi is within normal run-to-run variation. Heat slows this metric by tens of seconds, so compare only similar temperatures.",
                action="Compare only similar temperatures."))
    v = Rs.dropna(subset=["vo2"]).copy()
    if len(v) >= 5:
        v["m"] = v.date.str[:7]; vm = v.groupby("m").vo2.mean()
        ins.append(dict(id="fit3", q="1", area="VO2 max", basis="Estimate", headline=f"VO2 max {vm.iloc[0]:.0f} → {vm.iloc[-1]:.0f}",
            measured=f"Monthly mean {vm.iloc[0]:.1f} ({vm.index[0]}), peak {vm.max():.1f} ({vm.idxmax()}), {vm.iloc[-1]:.1f} ({vm.index[-1]}).",
            comparison="First vs latest month on record.", change=f"{vm.iloc[-1] - vm.iloc[0]:+.1f} ml/kg/min.",
            interpretation="Read from an undocumented FIT field. Garmin's own estimate drops in heat, so use it only as supporting evidence.", action="None."))
    a_now, a_ago = D.loc[T - pd.Timedelta(days=14):T], D.loc[T - pd.Timedelta(days=379):T - pd.Timedelta(days=365)]
    if a_ago.hrv.notna().sum() >= 7:
        dh = a_now.hrv.mean() - a_ago.hrv.mean()
        ins.append(dict(id="fit4", q="1", area="Recovery baseline", basis="Measured", headline=f"HRV {dh:+.0f} ms vs a year ago",
            measured=f"Mean overnight HRV {a_ago.hrv.mean():.0f} ms a year ago vs {a_now.hrv.mean():.0f} ms in the last 15 days. Resting HR {a_ago.rhr.mean():.1f} vs {a_now.rhr.mean():.1f} bpm.",
            comparison="Same 15-day window a year apart.", change=f"{dh:+.0f} ms HRV, {a_now.rhr.mean() - a_ago.rhr.mean():+.1f} bpm resting HR.",
            interpretation="Higher HRV at similar or lower resting HR points to better fitness and recovery." if dh > 3 else "No meaningful change in recovery baseline.",
            action="Back off if HRV stays below normal range."))
    def share(gx):
        s_ = gx[["easy_min", "mod_min", "hard_min"]].sum(); return s_ / s_.sum()
    s12, s90 = share(Rs), share(R[R.d > T - pd.Timedelta(days=90)])
    mid = Rs[Rs.dist_mi.between(4, 7.5)]; hot = int((mid.avg_hr >= EASY + 8).sum())
    easyruns = Rs[(Rs.dist_mi >= 6) & (Rs.avg_hr < EASY) & Rs.pace140_min.notna()]
    proof = f" Your best low-HR run: {easyruns.loc[easyruns.pace140_min.idxmin()].dist_mi:.0f} mi on {nice_date(easyruns.loc[easyruns.pace140_min.idxmin()].d)} at {easyruns.loc[easyruns.pace140_min.idxmin()].avg_hr:.0f} bpm average, which posted {easyruns.loc[easyruns.pace140_min.idxmin()].pace140}/mi at 135–145 bpm." if len(easyruns) else ""
    if np.isfinite(s90.easy_min): ins.append(dict(id="int1", q="3", area="Intensity distribution", basis="Estimate",
        headline=f"Make easy runs easy: only {s90.easy_min:.0%} of run time is easy" if s90.easy_min < 0.65 else "Intensity balance is on target",
        measured=f"Run time by HR, 12 months: {s12.easy_min:.0%} easy (<{EASY} bpm), {s12.mod_min:.0%} moderate ({EASY}–{HARD - 1}), {s12.hard_min:.0%} hard (≥{HARD}). Last 90 days: {s90.easy_min:.0%} / {s90.mod_min:.0%} / {s90.hard_min:.0%}. {hot} of {len(mid)} runs of 4–7.5 mi averaged ≥{EASY + 8} bpm.",
        comparison="12 months vs last 90 days, against the roughly 75–80% easy that endurance programs commonly target.",
        change=f"{(s90.easy_min - s12.easy_min) * 100:+.0f} points of easy share in the last 90 days.",
        interpretation="Runs pile up in the middle zone: too hard to recover from quickly and too easy to drive top-end gains." + proof if s90.easy_min < 0.65 else "Most of your running is easy, which supports aerobic gains.",
        action=f"3 of 4 runs under {EASY} bpm; 1 hard session."))
    full = wk[~wk.partial]; last4 = full.tail(4).mi.mean(); spikes = wk[(wk.acwr > 1.5) & (wk.prior4_avg >= 10)]
    ex = "; ".join(f"{x.mi:.1f} mi vs {x.prior4_avg:.1f} avg in the week ending {short_date(i)}" for i, x in spikes.tail(2).iterrows())
    zero = full[full.mi == 0]
    cur = wk.iloc[-1]
    ins.append(dict(id="vol1", q="2", area="Volume consistency", basis="Measured",
        headline=f"{len(spikes)} mileage spikes this year" if len(spikes) else "Mileage is building smoothly",
        measured=(f"{len(spikes)} weeks in 12 months ran more than 1.5× the prior 4-week average ({ex})." if len(spikes) else "No week ran more than 1.5× the prior 4-week average.")
                 + (f" {len(zero)} weeks had no runs, most recently the week ending {short_date(zero.index[-1])}." if len(zero) else ""),
        comparison="Each week vs the 4 weeks before it.", change=f"Last 4 full weeks averaged {last4:.1f} mi/week. This week so far: {cur.mi:.1f} mi in {int(cur.runs)} runs.",
        interpretation="Big jumps after light weeks are the workload pattern most often linked to breakdowns.",
        action=f"Follow the {GOAL['race']} plan; don't cram missed days."))
    r12 = full.tail(12); heavy = r12[r12.long_share > 0.5]
    if len(r12):
        exl = "; ".join(f"week ending {short_date(i)}: {x.long_mi:.1f} of {x.mi:.1f} mi" for i, x in heavy.sort_values("long_share", ascending=False).head(2).iterrows())
        ins.append(dict(id="vol2", q="3", area="Long-run share", basis="Measured",
            headline=f"Long run is {r12.long_share.median():.0%} of weekly miles" if len(heavy) >= 4 else "Long-run share is reasonable",
            measured=f"In {len(heavy)} of the last {len(r12)} full weeks the longest run was more than half the week's miles" + (f" ({exl})." if exl else "."),
            comparison=f"Last {len(r12)} full weeks.", change=f"Median long-run share {r12.long_share.median():.0%}.",
            interpretation="One very long run in a light week concentrates stress in a single day. Spreading miles builds the same endurance at lower cost.",
            action=f"During the {GOAL['race']} build big long runs are intended; add volume with easy runs, not longer long runs."))
    lr = Rs[Rs.steady_long]
    if len(lr) >= 3:
        hi = lr[lr.decoupling_pct > 5]; cool_hi = hi[hi.temp_watch_c < 20]
        ins.append(dict(id="drift1", q="1", area="Heart-rate drift", basis="Measured",
            headline=f"Long-run HR drift {lr.decoupling_pct.median():.1f}%: good endurance" if lr.decoupling_pct.median() < 5 else f"Long-run HR drift {lr.decoupling_pct.median():.1f}%: high",
            measured=f"Pace:HR decoupling on {len(lr)} steady runs of 60+ min (grade-adjusted, first 10 min excluded): median {lr.decoupling_pct.median():.1f}%. {len(hi)} over 5%" + (": " + ", ".join(f"{short_date(x.d)} ({x.decoupling_pct:.1f}%, {x.temp_watch_c:.0f}°C)" for x in hi.itertuples()) if len(hi) else "") + ".",
            comparison="All steady long runs in the last 12 months.", change=f"Latest: {lr.iloc[-1].decoupling_pct:.1f}% on {nice_date(lr.iloc[-1].d)}.",
            interpretation="Under 5% is the usual marker of solid aerobic endurance. Heat and hills raise drift without meaning fatigue." + (" Some high-drift runs were in cool conditions, which points more toward fatigue or fueling." if len(cool_hi) else ""),
            action="Watch for >5% in cool weather."))
    dd_ = D.copy(); dd_["prev"] = dd_.load.shift(1); big = dd_.prev > dd_.prev.quantile(0.9)
    if Ds.sleep_h.notna().any(): ins.append(dict(id="rec1", q="2", area="Sleep", basis="Measured",
        headline=f"Sleep {Ds.sleep_h.mean():.1f} h vs {Ds.sleep_need_h.mean():.1f} h need: your biggest limiter" if Ds.sleep_h.mean() < need - 1 else "Sleep is close to your need",
        measured=f"12-month average {Ds.sleep_h.mean():.1f} h/night vs Garmin's computed need of {Ds.sleep_need_h.mean():.1f} h. {(Ds.sleep_h < 6).mean():.0%} of nights under 6 h. HRV averaged {dd_.hrv[dd_.sleep_h < 6].mean():.0f} ms after <6 h nights vs {dd_.hrv[dd_.sleep_h >= 7].mean():.0f} ms after ≥7 h nights.",
        comparison="All nights in the last 12 months.", change=f"Last 28 nights averaged {D.sleep_h.iloc[-28:].mean():.1f} h.",
        interpretation=f"In your data HRV tracks sleep (correlation {dd_.sleep_h.corr(dd_.hrv):.2f}) more than the previous day's load ({dd_.prev.corr(dd_.hrv):.2f}). After your top 10% load days HRV averaged {dd_.hrv[big].mean():.0f} vs {dd_.hrv[~big].mean():.0f} ms.",
        action="Fixed bedtime, +45 min a night."))
    warns = []
    h7 = D.hrv_7d.loc[:T].dropna()
    if len(h7) and h7.iloc[-1] < bl_lo: warns.append(f"7-day HRV {h7.iloc[-1]:.0f} ms is below Garmin's balanced floor of {bl_lo:.0f}")
    r7 = D.rhr_7d.loc[:T].dropna()
    if len(r7) and r7.iloc[-1] - base_rhr >= 3: warns.append(f"7-day resting HR is {r7.iloc[-1] - base_rhr:+.1f} bpm vs baseline")
    if len(lr) >= 2 and (lr.tail(2).decoupling_pct > 5).all() and (lr.tail(2).temp_watch_c < 20).all(): warns.append("the last two steady long runs drifted over 5% in cool conditions")
    if len(quarters) >= 2 and quarters[-1]["pace150_min"] - quarters[-2]["pace150_min"] > 0.25: warns.append("pace at 150 bpm slowed by over 15 s/mi vs last quarter")
    ins.append(dict(id="warn1", q="2", area="Warning", basis="Measured",
        headline="No warning signs" if not warns else "Fatigue building",
        measured=("No metric shows a sustained drop: pace at fixed HR, decoupling, HRV and resting HR are flat or improving." if not warns else "; ".join(warns).capitalize() + "."),
        comparison="Latest 7 days and quarter vs personal baselines.", change="—" if not warns else f"{len(warns)} warning signal(s).",
        interpretation="Nothing argues for an extended recovery block." if not warns else "Several signals agree. This is a pattern, not one bad night.",
        action="Train as planned." if not warns else "Easy runs only until HRV and resting HR recover."))
    # ================= Run Score (0-10,000): fixed anchors so the number only moves when running changes
    SC = dict(engine=5500, base=2500, longrun=1000, durability=1000)   # fitness only: days off barely move it
    lin = lambda v, lo, hi, pts: float(np.clip((v - lo) / (hi - lo), 0, 1) * pts) if v is not None and np.isfinite(v) else None
    ro = R[(R.type != "treadmill_running")]
    reg = ro[(ro.moving_min >= 20) & ro.gap_mps.notna() & ro.avg_hr.notna()]
    # aerobic base: daily miles smoothed with a 42-day time constant (like a fitness curve), as miles/week
    dmi = R.groupby("d").dist_mi.sum().reindex(pd.date_range(START, T), fill_value=0)
    base_mpw = dmi.ewm(alpha=1 - np.exp(-1 / 42), adjust=False).mean() * 7
    rows, last_eng = [], None
    for day in pd.date_range(SHOW_FROM, T):
        w42 = reg[(reg.d > day - pd.Timedelta(days=42)) & (reg.d <= day)]
        if len(w42) >= 5 and w42.avg_hr.max() - w42.avg_hr.min() >= 10:
            k = np.polyfit(w42.avg_hr, w42.gap_mps, 1); s150 = float(np.polyval(k, 150))
            last_eng = s150 if 1.5 < s150 < 6 else last_eng
        r56 = R[(R.d > day - pd.Timedelta(days=56)) & (R.d <= day)]
        lr90 = R[R.steady_long & (R.d > day - pd.Timedelta(days=365)) & (R.d <= day)]
        mpw = float(base_mpw.get(day, 0)); long42 = r56.dist_mi.max() if len(r56) else 0.0
        if len(lr90):   # weighted by recency (60-day half-life) so old runs fade out instead of dropping off a cliff
            w_ = 0.5 ** ((day - lr90.d).dt.days / 60); dec = float((w_ * lr90.decoupling_pct.clip(-2, 10)).sum() / w_.sum())
        else: dec = None
        rows.append(dict(date=day, s150=last_eng, mpw=mpw, long42=long42, dec=dec))
    SCd = pd.DataFrame(rows).set_index("date")
    SCd["engine"] = SCd.s150.map(lambda v: lin(v, 2.0, 4.0, SC["engine"])).astype(float).rolling(7, min_periods=1).mean()   # 13:25/mi -> 0, 6:42/mi -> max
    SCd["base"] = SCd.mpw.map(lambda v: lin(v, 0, 50, SC["base"]))
    SCd["longrun"] = SCd.long42.map(lambda v: lin(v, 0, SCORE_LONG_REF_MI, SC["longrun"]))
    SCd["durability"] = SCd.dec.map(lambda v: lin(-v, -10, 0, SC["durability"]) if v is not None and np.isfinite(v) else None).astype(float).ffill()
    parts = list(SC)
    SCd["score"] = SCd[parts].sum(axis=1, min_count=len(parts)).round()
    score_out = [dict(date=f"{i:%Y-%m-%d}", score=int(x.score) if np.isfinite(x.score) else None, **{k: rd(x[k], 0) for k in parts},
        pace150=mmss(26.8224 / x.s150) if x.s150 else None, mpw=rd(x.mpw, 1), long42=rd(x.long42, 1), dec=rd(x.dec, 1)) for i, x in SCd.iterrows()]
    valid = SCd.dropna(subset=["score"]); score_now, parts_out = [], []   # stay empty until all four parts have data (outdoor runs with HR, and a steady run of 60+ min)
    if len(valid):
        now = valid.iloc[-1]
        ago = lambda n: valid.score.asof(T - pd.Timedelta(days=n)) if len(valid) else np.nan
        def gain(k):  # points for a realistic next step on each part
            x = now
            if k == "engine": return lin(x.s150 * 1.02, 2.0, 4.0, SC[k]) - x.engine, "about 10 s/mi faster at 150 bpm"
            if k == "base": return lin(x.mpw + 5, 0, 50, SC[k]) - x.base, "+5 mi/week, sustained"
            if k == "longrun": return lin(x.long42 + 3, 0, SCORE_LONG_REF_MI, SC[k]) - x.longrun, "+3 mi on the long run"
            return (lin(-(x.dec - 2), -10, 0, SC[k]) - x.durability) if np.isfinite(x.dec) else 0, "2 points less HR drift"
        names = dict(engine="Engine", base="Aerobic base", longrun="Long run", durability="Durability")
        raw = dict(engine=f"{mmss(26.8224 / now.s150)}/mi at 150 bpm" if now.s150 else "—", base=f"{now.mpw:.1f} mi/week (fitness avg)", longrun=f"{now.long42:.1f} mi (8 wk)",
                   durability=f"{now.dec:.1f}% drift (recent-weighted)" if np.isfinite(now.dec) else "—")
        parts_out = []
        for k in parts:
            g_, how = gain(k)
            parts_out.append(dict(part=names[k], points=int(round(now[k])), max=SC[k], value=raw[k], next_step=how, next_gain=int(round(g_ or 0))))
        best = max(parts_out, key=lambda p_: p_["next_gain"])
        score_now = [dict(date=f"{T:%Y-%m-%d}", score=int(now.score), max=sum(SC.values()), d7=rd(now.score - ago(7), 0), d28=rd(now.score - ago(28), 0), d365=rd(now.score - valid.score.iloc[0], 0),
            first_date=f"{valid.index[0]:%Y-%m-%d}", first=int(valid.score.iloc[0]), best=int(valid.score.max()), best_date=f"{valid.score.idxmax():%Y-%m-%d}",
            tip=f"Fastest gain: {best['part'].lower()}, {best['next_step']} (≈+{best['next_gain']})")]
        ins.append(dict(id="score1", q="1", area="Run Score", basis="Estimate",
            headline=f"Run Score {int(now.score):,} ({score_now[0]['d365']:+,.0f} since {short_date(valid.index[0])})",
            measured="; ".join(f"{p_['part']} {p_['points']:,}/{p_['max']:,}" for p_ in parts_out) + ".",
            comparison=f"{nice_date(valid.index[0])} vs today.", change=f"{score_now[0]['d28']:+,.0f} in 28 days.",
            interpretation="Fitness only: pace at 150 bpm, slowly-fading aerobic base, long-run capacity and HR drift. A few rest days barely move it. Not Garmin's Endurance Score.",
            action=score_now[0]["tip"] + "."))

    # ================= goal: race + strength
    race = pd.Timestamp(GOAL["date"]); days_to = (race - T).days
    allw = {f"{i:%Y-%m-%d}": x for i, x in wk.iterrows()}
    plan_out = []
    for pw in PLAN:
        we = pd.Timestamp(pw["week_end"]); ws = we - pd.Timedelta(days=6); x = allw.get(pw["week_end"])
        act_mi = rd(x.mi, 1) if x is not None else None; act_long = rd(x.long_mi, 1) if x is not None else None; act_str = int(x.strength_n) if x is not None else None
        if ws > T: status = "Upcoming"; act_mi = act_long = act_str = None
        elif we >= T: status = "In progress"
        elif act_mi is None: status = "No data"
        elif act_mi < pw["lo"] * 0.85 or (act_long or 0) < pw["long_lo"] * 0.85: status = "Under"
        elif act_mi > pw["hi"] * 1.1: status = "Over"
        else: status = "On track"
        plan_out.append(dict(week_end=pw["week_end"], week_start=f"{ws:%Y-%m-%d}", phase=pw["phase"], target=f"{pw['lo']}–{pw['hi']} mi", target_lo=pw["lo"], target_hi=pw["hi"],
            long_target=(f"{GOAL['race']} race" if pw["phase"] == "Race week" else ("No long run" if pw["long_hi"] == 0 else f"{pw['long_lo']}–{pw['long_hi']} mi")), long_lo=pw["long_lo"], long_hi=pw["long_hi"],
            strength=pw["strength"], focus=pw["focus"], actual_mi=act_mi, actual_long=act_long, strength_done=act_str, status=status))
    cur = next((p for p in plan_out if pd.Timestamp(p["week_start"]) <= T <= pd.Timestamp(p["week_end"])), None)
    six = Rs[Rs.d > T - pd.Timedelta(days=42)]; longest6 = six.dist_mi.max() if six.dist_mi.notna().any() else 0.0
    longest12 = Rs.dist_mi.max() if Rs.dist_mi.notna().any() else 0.0; peakwk = full.mi.max() if len(full) else 0.0
    str4 = wk[~wk.partial].tail(4).strength_n.mean() if len(wk[~wk.partial]) else 0.0
    done = [p for p in plan_out if p["status"] in ("On track", "Under", "Over")]; under = [p for p in done if p["status"] == "Under"]
    if days_to < 0: headline = "Race done. Recover, then pick the next goal."
    elif cur: headline = f"{cur['phase']}: {cur['target']}" + (", no long run." if cur["long_hi"] == 0 else f", long run {cur['long_target']}.")
    else: headline = f"{days_to} days to go."
    build = [x for x in PLAN if x["phase"] != "Race week"] or PLAN   # a plan can be race week alone
    pk = max(build, key=lambda x: x["long_hi"])
    tip = (f"Ahead of you: the peak long run of {pk['long_lo']}–{pk['long_hi']} mi (week ending {short_date(pk['week_end'])}), the biggest jump in the plan."
           if longest6 < max(pk["long_lo"] - 4, pk["long_lo"] * 0.75) else f"Your {longest6:.0f} mi run in the last 6 weeks already covers the peak long run; the new load is weekly volume (peak {max(x['hi'] for x in build)} mi vs your biggest {peakwk:.0f}).")
    if under: tip = f"{len(under)} planned week(s) came in under target. Don't make up the miles; drop the extra and keep the long-run progression." 
    goal_out = [dict(race=GOAL["race"], date=GOAL["date"], date_label=nice_date(race), distance_mi=GOAL["distance_mi"], days_to_go=days_to, weeks_to_go=rd(days_to / 7, 1),
        phase=cur["phase"] if cur else ("Recovery" if days_to < 0 else "Pre-plan"), week_target=cur["target"] if cur else None, week_long=cur["long_target"] if cur else None,
        week_actual_mi=cur["actual_mi"] if cur else None, week_focus=cur["focus"] if cur else None, week_strength=cur["strength"] if cur else None,
        longest_6wk_mi=rd(longest6, 1), longest_12mo_mi=rd(longest12, 1), peak_week_12mo_mi=rd(peakwk, 1), long_pct_of_race=rd(longest6 / GOAL["distance_mi"], 2) if GOAL["distance_mi"] else None,
        strength_per_week_4wk=rd(str4, 1), strength_target=GOAL["strength_per_week"], headline=headline, note=tip)]
    of_race = f" ({longest6 / GOAL['distance_mi']:.0%} of race distance)" if GOAL["distance_mi"] else ""
    pkw = max(build, key=lambda x: x["hi"])
    ins.append(dict(id="goal1", q="3", area=f"{GOAL['race']} goal", basis="Measured",
        headline=(f"{GOAL['race']}: longest recent run {longest6:.0f} mi; peak week {pkw['lo']}–{pkw['hi']} mi, long run {pk['long_lo']}–{pk['long_hi']}"
                  if days_to >= 0 else f"{GOAL['race']} complete"),
        measured=f"Longest run in the last 6 weeks {longest6:.1f} mi{of_race}. Longest in 12 months {longest12:.1f} mi; biggest week {peakwk:.1f} mi. Strength: {str4:.1f} sessions/week over the last 4 weeks (target {GOAL['strength_per_week']}).",
        comparison=f"Against the plan set on {nice_date(GOAL.get('set_on') or T)}: {len(done)} planned weeks completed, {len(under)} under target.",
        change=f"{days_to} days to go." + (f" This week: {cur['phase']}, {cur['target']}." if cur else ""),
        interpretation=f"{PLAN_NOTE}, with a peak week above your biggest so far ({peakwk:.0f} mi). The top of each range is only used on Push days; HRV, resting HR and sleep pull it back automatically.",
        action=(cur["focus"] if cur else "Recover, then pick the next goal.")))
    # ================= adaptive planner: re-plans every day from what you actually did
    is_hard = (R.hard_min >= 8) | (R.te_ana.fillna(0) >= 2)
    race_day = pd.Timestamp(GOAL["date"])
    STd = ST.copy() if len(ST) else pd.DataFrame(columns=["d", "min", "kind", "start"])
    LIFTS = STd[STd.kind != "Recovery"] if len(STd) else STd
    known = LIFTS[LIFTS.kind.isin(["Push", "Pull", "Legs"])].sort_values("start") if len(LIFTS) else LIFTS
    uppers = known[known.kind.isin(["Push", "Pull"])] if len(known) else known
    last_upper = uppers.kind.iloc[-1] if len(uppers) else "Pull"
    run_mi_day = R.groupby("d").dist_mi.sum(); long_day = R.groupby("d").dist_mi.max()
    hard_days = set(R[is_hard].d); lift_day = LIFTS.groupby("d").kind.last().to_dict() if len(LIFTS) else {}
    ran_today = T in run_mi_day.index; today_mi = float(run_mi_day.get(T, 0.0)); str_today = T in lift_day
    typical = D.load.loc[T - pd.Timedelta(days=28):T - pd.Timedelta(days=1)]; typical = typical[typical > 0].mean() if (typical > 0).any() else 0
    y_load = float(D.load.get(T - pd.Timedelta(days=1), 0) or 0)
    overload = typical > 0 and y_load >= max(150, 1.6 * typical)
    w42 = reg[reg.d > T - pd.Timedelta(days=42)]
    if len(w42) >= 5 and w42.avg_hr.max() - w42.avg_hr.min() >= 10:
        k = np.polyfit(w42.avg_hr, w42.gap_mps, 1); easy_band = f"{mmss(26.8224 / np.polyval(k, EASY - 2))}–{mmss(26.8224 / np.polyval(k, 135))}/mi"
    else: easy_band = "conversational pace"
    push = {"Push": "hi", "Maintain": "mid", "Train easy": "lo", "Rest": "lo"}[verdict]
    def tgt(lo, hi, level): return hi if level == "hi" else ((lo + hi) / 2 if level == "mid" else lo)
    ULTRA = GOAL["distance_mi"] > 26.3   # trail ultra advice only for races past a marathon
    QUAL = {"Build": [f"Hills: 2 mi easy, 6×90 s uphill hard (≥{HARD} bpm), jog down, 2 mi easy", f"Tempo: 2 mi easy, 3×10 min at {HARD - 12}–{HARD - 3} bpm, 2 mi easy"],
            "Peak": [f"Hills: 2 mi easy, 30 min of hill repeats at {EASY}–{EASY + 8} bpm ({'race effort; power-hike the steep parts' if ULTRA else 'steady, controlled effort'}), 2 mi easy"],
            "Absorb": [f"Race effort: 2 mi easy, 2×2 mi at {EASY}–{EASY + 8} bpm, 1 mi easy"]}
    build_wk = [x["week_end"] for x in PLAN if x["phase"] == "Build"]
    TAPER_T = {6: "easy", 0: "rest", 1: "long", 2: "easy", 3: "easy", 4: "rest", 5: "shakeout"}   # taper week right before a Sunday race: last long run Tuesday, shakeout the day before
    RACE_WK_PRE = {6: ("easy", 6), 5: ("rest", 0), 4: ("easy", 5), 3: ("easy", 4), 2: ("rest", 0), 1: ("shakeout", 3)}   # days before a race late in its week
    if not ULTRA:   # shorter race: scale the last runs to the miles the plan leaves around the race
        _rw = next((x for x in PLAN if x["phase"] == "Race week"), None); _f = min(1, max(.4, ((_rw["hi"] if _rw else 0) - GOAL["distance_mi"]) / 18))
        RACE_WK_PRE = {k: (t, max(2, round(m * _f)) if m else 0) for k, (t, m) in RACE_WK_PRE.items()}
    def week_of(d): return next((x for x in PLAN if pd.Timestamp(x["week_end"]) - pd.Timedelta(days=6) <= d <= pd.Timestamp(x["week_end"])), None)
    pw = week_of(T)
    # history state up to yesterday
    consec, dd_ = 0, T - pd.Timedelta(days=1)
    while dd_ in run_mi_day.index: consec += 1; dd_ -= pd.Timedelta(days=1)
    last_hard = max(hard_days) if hard_days else None; days_since_hard = (T - last_hard).days if last_hard is not None and last_hard < T else (0 if last_hard == T else 99)
    big_long = [d_ for d_, m_ in long_day.items() if m_ >= 15 and d_ < T]
    days_since_long = (T - max(big_long)).days if big_long else 99
    def actual_kind(d):
        if d not in run_mi_day.index: return "rest"
        return "long" if long_day[d] >= 10 else ("quality" if d in hard_days else "easy")
    def new_week(ws, level, carry_long=False, carry_mi=0.0):
        """Counters for one Sunday-Saturday week, seeded with what you actually did before today.
        A long run carried from last week to this Sunday does not count as this week's long run."""
        p = week_of(ws); st = dict(p=p, level=level, mi=0.0, long_done=False, qual_done=False, lifts=0, legs=0, rests=0, carry_long=carry_long, carry_mi=carry_mi)
        for i in range(7):
            d = ws + pd.Timedelta(days=i)
            if d > T: break
            if d == T:   # today: only lifts already logged count here; today's run is added by the planner as "done"
                if d in lift_day: st["lifts"] += 1; st["legs"] += lift_day[d] == "Legs"
                break
            if carry_long and i == 0 and long_day.get(d, 0) >= 10: st["carry_long"] = False   # the carried long run is done (its miles belong to last week)
            else:
                st["mi"] += float(run_mi_day.get(d, 0.0)); st["long_done"] |= (p is not None and long_day.get(d, 0) >= p["long_lo"] * 0.85)
            st["qual_done"] |= d in hard_days; st["rests"] += d not in run_mi_day.index
            if d in lift_day: st["lifts"] += 1; st["legs"] += lift_day[d] == "Legs"
        return st
    names = {0: "Mon", 1: "Tue", 2: "Wed", 3: "Thu", 4: "Fri", 5: "Sat", 6: "Sun"}
    planned, plan_days, prev = {}, [], {"kind": actual_kind(T - pd.Timedelta(days=1))}
    wk_start = T - pd.Timedelta(days=(T.dayofweek + 1) % 7)
    def carry_from(prev_ws, level):
        pst = new_week(prev_ws, level); pp = pst["p"]
        miss = pp is not None and pp["phase"] not in ("Taper", "Race week") and pp["long_lo"] > 0 and not pst["long_done"]
        return miss, (tgt(pp["long_lo"], pp["long_hi"], level) if miss else 0.0)
    _cl, _cm = carry_from(wk_start - pd.Timedelta(days=7), push)
    wst = new_week(wk_start, push, carry_long=_cl, carry_mi=_cm)
    longest_4wk = float(run_mi_day[run_mi_day.index > T - pd.Timedelta(days=28)].max() or 0) if (run_mi_day.index > T - pd.Timedelta(days=28)).any() else 0.0
    up = last_upper; plan_end = pd.Timestamp(PLAN[-1]["week_end"]); end = max(plan_end, wk_start + pd.Timedelta(days=6)); d = T
    _ld = [k_ for k_, v_ in lift_day.items() if v_ == "Legs"]; last_legs = max(_ld) if _ld else pd.Timestamp("2000-01-01")
    while d <= end:
        if d.dayofweek == 6 and d != T:   # new week; a long run missed last week carries to Sunday
            pp = wst["p"]; miss = pp is not None and pp["phase"] not in ("Taper", "Race week") and pp["long_lo"] > 0 and not wst["long_done"]
            wst = new_week(d, "mid", carry_long=miss, carry_mi=tgt(pp["long_lo"], pp["long_hi"], wst["level"]) if miss else 0.0)
        avail = AVAIL.get(f"{d:%Y-%m-%d}")
        fixed_mi = None   # "long:21" pins the long run's distance
        if isinstance(avail, str) and avail.startswith("long:"):
            try: fixed_mi = float(avail.split(":", 1)[1])
            except ValueError: pass
            avail = "long"
        p = wst["p"]; ph = p["phase"] if p else None; we = pd.Timestamp(p["week_end"]) if p else d; left = (we - d).days + 1
        today = d == T; after_long = prev["kind"] in ("long", "race")
        wk_target = tgt(p["lo"], p["hi"], wst["level"]) if p else 0; long_mi = tgt(p["long_lo"], p["long_hi"], wst["level"]) if p else 0
        carried = wst["carry_long"] and d.dayofweek == 6 and avail != "off"
        need_long = p is not None and ph not in ("Race week",) and p["long_lo"] > 0 and (not wst["long_done"] or carried)
        lift, recov, note = None, False, None
        # ---- run decision
        if d == race_day: kind, mi = "race", GOAL["distance_mi"]
        elif d > plan_end: kind, mi, note = "rest", 0, "Your plan has ended: set the next goal."
        elif p is not None and p["hi"] == 0: kind, mi = "rest", 0   # no running in this week's plan
        elif ph == "Race week" and d < race_day:   # days before a race at the end of the week, counted back from race day
            kind, mi = RACE_WK_PRE.get((race_day - d).days, ("easy", 4))
        elif ph == "Race week": kind, mi = ("rest", 0) if d <= race_day + pd.Timedelta(days=3) else ("easy", 3)
        elif ph == "Taper" and (race_day - d).days <= 6: kind = TAPER_T[d.dayofweek]; mi = {"long": long_mi, "shakeout": 3}.get(kind, 3 if kind == "easy" else 0)
        else:
            want_qual = ph in ("Build", "Peak", "Absorb") and not wst["qual_done"] and (not today or verdict == "Push")
            if today and verdict == "Rest": kind, note = "rest", "Readiness says rest."
            elif today and overload: kind, note = "rest", f"Yesterday's load ({y_load:.0f}) was {y_load / typical:.1f}× a usual day: recover today."
            elif avail == "long" and need_long and not after_long:   # you picked this day for the long run
                kind, note = "long", "Long run moved to fit your schedule."
            elif need_long and (carried or d.dayofweek == 5 or left == 1) and not after_long and not (today and verdict == "Train easy") and avail != "off" \
                    and (carried or days_since_long >= 7 or ph == "Absorb"):   # keep 15+ mi long runs a week apart
                kind = "long"; note = "Long run moved from Saturday." if carried else None
            elif consec >= 4: kind, note = "rest", f"{consec} run days in a row: day off."
            elif after_long: kind = "easy"
            elif need_long and d.dayofweek == 4 and (wst["rests"] == 0 or consec >= 3): kind = "rest"
            elif want_qual and days_since_hard >= 2 and days_since_long >= 3 and d.dayofweek not in (4,) and left > 2: kind = "quality"
            elif wst["rests"] == 0 and left <= (2 if need_long else 1): kind = "rest"
            else: kind = "easy"
            if kind == "long" and fixed_mi: mi = fixed_mi
            elif kind == "long": mi = (wst["carry_mi"] if carried else long_mi) if not (today and verdict == "Maintain") else (wst["carry_mi"] * 0.9 if carried else p["long_lo"])
            elif kind in ("easy", "quality"):
                rest_left = max(0, 1 - wst["rests"]); run_days = max(1, left - (1 if need_long else 0) - rest_left)
                per = (wk_target - wst["mi"] - (long_mi if need_long else 0)) / run_days
                if per < 2.5 and kind == "easy" and not today and prev["kind"] != "rest": kind, per = "rest", 0
                mi = (max(float(np.clip(per, 3, 10)) + 1, 5) if kind == "quality" else float(np.clip(per, 3, 10))) if kind != "rest" else 0
                if after_long: mi = min(mi, 4 if ph != "Peak" else 8)
                mi = min(mi, max(2.0, round(1.2 * longest_4wk)))   # never a big jump on your longest run of the last 4 weeks
                if today and verdict == "Train easy": mi = max(3, mi * 0.7)
            else: mi = 0
        if avail == "off" and kind not in ("race",): kind, mi, note = "rest", 0, "Busy day: no training planned."
        if avail == "no_run" and kind not in ("race",): kind, mi, note = "rest", 0, "No run today (your call)."
        if avail == "one_session" and kind == "quality": kind = "easy"; note = "Busy day: one easy session only."
        if kind == "quality" and any(str(AVAIL.get(f"{d + pd.Timedelta(days=k):%Y-%m-%d}", "")).startswith("long") for k in (1, 2)):
            kind = "easy"; note = "Easy: your long run is within 2 days."
        # ---- lift decision: push -> pull -> legs rotation continues from what you actually did
        lifts_target = p["lifts"] if p else 0
        if -3 < (race_day - d).days <= 5: lifts_target = 0   # none in the 5 days before the race or the 2 days after
        if ph == "Race week" and d < race_day + pd.Timedelta(days=3) and d >= race_day: lifts_target = 0
        lifts_left = max(0, lifts_target - wst["lifts"])
        legs_need = (ph in ("Rebuild", "Build") and lifts_target >= 3 and wst["legs"] == 0) or (ph in ("Base", "Build") and lifts_target == 2 and wst["legs"] == 0) \
                    or (ph == "Strength" and wst["legs"] < (1 if lifts_target < 4 else 2))
        one_only = avail == "one_session" and kind in ("easy", "quality", "long", "shakeout")
        if lifts_left and kind in ("easy", "rest", "quality") and avail not in ("off", "run_only") and not one_only and not (today and (str_today or verdict == "Rest")):
            days_to_long = (5 - d.dayofweek) % 7 if need_long and kind != "long" else 9
            legs_ok = legs_need and kind != "quality" and not after_long and days_to_long >= 2 and (d - last_legs).days >= 3
            if legs_ok: lift = "Legs"
            elif legs_need and lifts_left <= 1 and days_to_long >= 3: lift = None   # hold the last slot for legs later this week
            else: lift = "Push" if up == "Pull" else "Pull"
            if lift: wst["lifts"] += 1; wst["legs"] += lift == "Legs"; up = lift if lift != "Legs" else up
            if lift == "Legs": last_legs = d
        recov = kind in ("rest", "long", "race") or after_long
        if today and ran_today: kind, mi = "done", today_mi
        if today and str_today:
            k_ = lift_day[T]; up = k_ if k_ in ("Push", "Pull") else up
        if avail and not note: note = {"one_session": "Busy day: one session only.", "run_only": "No gym access: run only.", "long": None}.get(avail, "Busy day.")
        entry = dict(date=f"{d:%Y-%m-%d}", day=names[d.dayofweek], kind=kind, miles=rd(round(mi * 2) / 2, 1) if mi else None, lift=lift, recovery=recov, phase=ph, note=note)
        planned[entry["date"]] = entry
        if d <= wk_start + pd.Timedelta(days=6): plan_days.append(entry)
        # ---- advance the simulated state (assumes the plan is followed)
        ran = kind in ("easy", "quality", "long", "race", "shakeout", "done")
        wst["mi"] += mi if ran and not carried else 0; wst["long_done"] |= (kind == "long" or (kind == "done" and p is not None and today_mi >= p["long_lo"] * 0.85)) and not carried
        if carried: wst["carry_long"] = False
        wst["qual_done"] |= kind == "quality"; wst["rests"] += not ran
        consec = consec + 1 if ran else 0; days_since_hard = 1 if kind in ("quality", "race") else days_since_hard + 1
        days_since_long = 1 if (kind in ("long", "race") and mi >= 15) or (kind == "done" and today_mi >= 15) else days_since_long + 1
        prev = {"kind": kind}; d += pd.Timedelta(days=1)
    # ---- today's card
    td = planned[f"{T:%Y-%m-%d}"]; s = td["kind"]; mi = td["miles"]; lift = td["lift"]; recov = td["recovery"]
    why, guard = [f"Readiness: {verdict.lower()}."], [td["note"]] if td["note"] else []
    w0 = new_week(wk_start, push)
    if pw: why.append(f"Week: {w0['mi']:.1f} of {tgt(pw['lo'], pw['hi'], push):.0f} mi, long run {'done' if w0['long_done'] else 'to do'}, lifts {w0['lifts']} of {pw['lifts']}.")
    if overload and s != "rest": guard.append("Big day yesterday: keep it easy.")
    LIFT_TXT = {"Push": "Push: bench or push-ups, overhead press, dips, lateral raises, triceps.",
                "Pull": "Pull: pull-ups, rows, face pulls, curls, shrugs.",
                "Legs": "Legs: squats, Romanian deadlifts, lunges or step-ups, hip thrusts, calf raises.",
                "Recovery": "Recovery: abs, stretching, mobility, small accessories."}
    light_legs = pw is not None and (pw["phase"] in ("Peak", "Absorb", "Taper") or pw["week_end"] in build_wk[1:])
    if s == "quality":
        bi = build_wk.index(pw["week_end"]) if pw["week_end"] in build_wk else 0
        q = QUAL[pw["phase"]][min(bi, len(QUAL[pw["phase"]]) - 1)]; run_t = f"Quality run, {mi:.0f} mi"; detail = q + "."
    elif s == "long": run_t = f"Long run, {mi:.0f} mi"; detail = f"HR under {EASY + 5} bpm, {'walk the climbs, 60–90 g carbs/h. Practice your race fueling.' if ULTRA else 'easy enough to talk. Over 75 minutes, bring water and practice your race fueling.'}"
    elif s == "easy": run_t = f"Easy run, {mi:.0f} mi" if mi else "Easy run"; detail = f"HR under {EASY} bpm (≈{easy_band})." + (" Finish with 4×20 s relaxed strides." if verdict == "Push" else "")
    elif s == "shakeout": run_t = "Shakeout, 3 mi"; detail = f"Very easy, HR under {EASY - 10} bpm, 4×15 s strides. Lay out race kit and fuel."
    elif s == "race": run_t = f"Race day: {GOAL['race']}"; detail = "Start slower than feels right. Eat from the first hour. Walk the climbs."
    elif s == "done": run_t = f"Run done ({today_mi:.1f} mi)"; detail = "Refuel, stretch, sleep 8 h+."
    else: run_t = None; detail = "No run today." if verdict != "Rest" else "Off. Walk, stretch, sleep."
    lift_t = (lift + (" (light)" if lift == "Legs" and light_legs else "")) if lift else None
    extras = " + recovery (abs, stretch)" if recov else ""
    if run_t and lift_t: full = f"AM: {run_t} · PM: {lift_t}{extras}"; one = f"{run_t}, then 10 min core"
    elif run_t: full = f"AM: {run_t}" + (" · PM: recovery (abs, stretch)" if recov else ""); one = run_t
    elif lift_t: full = f"{lift_t}{extras}"; one = lift_t
    else: full = "Recovery: abs, stretching" if verdict != "Rest" else "Rest"; one = "Rest, or a 30-minute walk"
    title = (run_t or (lift_t + " day" if lift_t else ("Recovery day" if verdict != "Rest" else "Rest day"))) + (f" + {lift_t.lower()}" if run_t and lift_t else "")
    lt = pw["lifts"] if pw else 0
    strength_txt = (LIFT_TXT[lift] + (" Keep it light; legs are for running this week." if lift == "Legs" and light_legs else "") + f" Lift {w0['lifts'] + 1} of {lt} this week.") if lift else \
                   (f"{lift_day[T]} done today." if str_today else (LIFT_TXT["Recovery"] if recov else ("Lift target met this week." if lt and w0["lifts"] >= lt else "No lift today.")))
    push_note = {"hi": "Pushing to the top of this week's range.", "mid": "Middle of this week's range.", "lo": "Bottom of this week's range."}[push]
    workout_out = [dict(date=f"{T:%Y-%m-%d}", title=title, kind=s, miles=mi, detail=detail, strength=strength_txt, push=push_note, full_day=full, one_session=one,
        why=" ".join(why), guard=" ".join(guard) if guard else "None triggered.")]
    week_plan_out = [dict(x, today=(x["date"] == f"{T:%Y-%m-%d}")) for x in plan_days]
    # ================= calendar: what was done (past) + projected plan (future, through race week)
    def act_label(a):
        k = a["activityType"]["typeKey"]; mi = a["distance"] / 1609.344 if a.get("distance") else 0; mins = (a.get("movingDuration") or a.get("duration") or 0 or 0) / 60
        hr = f", {a['averageHR']:.0f} bpm" if a.get("averageHR") else ""
        if k in run_types: return "run", f"Run {mi:.1f} mi, {mmss(mins / mi)}/mi{hr}" if mi else f"Run, {mins:.0f} min{hr}"
        if k in ride_types: return "ride", f"Ride {mi:.1f} mi, {mins:.0f} min{hr}" if mi else f"Ride, {mins:.0f} min{hr}"
        if k in swim_types: return "swim", f"Swim {a['distance'] * 1.09361:,.0f} yd, {mins:.0f} min" if mi else f"Swim, {mins:.0f} min"
        if k == "strength_training":
            kk = lift_kind(a); return ("recovery" if kk == "Recovery" else "lift"), f"{kk if kk != 'Lift' else 'Strength'} {mins:.0f} min"
        return "other", f"{a['activityType']['typeKey'].replace('_', ' ').capitalize()} {mins:.0f} min"
    by_day = {}
    for a in sorted(acts, key=lambda a: a["startTimeLocal"]):
        by_day.setdefault(a["startTimeLocal"][:10], []).append(act_label(a))
    for w in PO:   # lifts logged only in the app
        dd = (w.get("date") or "")[:10]
        if dd and not any(t_ in ("lift", "recovery") for t_, _ in by_day.get(dd, [])):
            by_day.setdefault(dd, []).append(("lift", f"{po_kind(w)} · {len(w.get('exercises') or [])} exercises"))
    KLAB = {"easy": "Easy run", "quality": "Quality run", "long": "Long run", "rest": "Rest", "race": f"{GOAL['race']} race", "done": "Run done", "shakeout": "Shakeout"}
    cal_out = []
    for day in pd.date_range(T - pd.Timedelta(days=120), end):
        key = f"{day:%Y-%m-%d}"; done = by_day.get(key, []); pl = planned.get(key) if day >= T else None
        ptxt = None
        if pl:
            parts = [KLAB.get(pl["kind"], pl["kind"]) + (f" {pl['miles']:g} mi" if pl.get("miles") and pl["kind"] != "race" else "")]
            if pl.get("lift"): parts.append(pl["lift"])
            if pl.get("recovery"): parts.append("recovery")
            ptxt = " · ".join(parts)
        row = D.loc[day] if day in D.index else None
        cal_out.append(dict(date=key, when="past" if day < T else ("today" if day == T else "future"),
            done=" | ".join(x[1] for x in done) if done else None, done_types=",".join(sorted({x[0] for x in done})) if done else None,
            run_mi=rd(sum(float(x[1].split()[1]) for x in done if x[1].startswith("Run ")), 1) if any(x[1].startswith("Run ") for x in done) else None,
            planned=ptxt, planned_kind=pl["kind"] if pl else None, planned_mi=pl.get("miles") if pl else None, planned_lift=pl.get("lift") if pl else None,
            phase=next((x["phase"] for x in PLAN if pd.Timestamp(x["week_end"]) - pd.Timedelta(days=6) <= day <= pd.Timestamp(x["week_end"])), None),
            sleep_h=rd(row.sleep_h, 1) if row is not None else None, hrv=rd(row.hrv, 0) if row is not None else None, rhr=rd(row.rhr, 0) if row is not None else None,
            steps=rd(row.steps, 0) if row is not None else None))
    # ================= highlights: recent PRs, strong trends, a few watch items (short text only)
    RECENT = T - pd.Timedelta(days=21); fw = wk[~wk.partial]
    def secs(s): s = int(round(s)); return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"
    runs_show = [a for a in acts if a["activityType"]["typeKey"] in run_types and a["startTimeLocal"][:10] >= str(SHOW_FROM)]
    prs, hl = [], []
    for key, name in (("fastestSplit_1609", "Mile"), ("fastestSplit_5000", "5K"), ("fastestSplit_10000", "10K"), ("fastestSplit_21098", "Half")):
        c_ = [(a[key], a["startTimeLocal"][:10]) for a in runs_show if a.get(key)]
        if not c_: continue
        best, bd = min(c_)
        prs.append(dict(event=name, time=secs(best), date=bd, recent=pd.Timestamp(bd) >= RECENT))
        if pd.Timestamp(bd) >= RECENT: hl.append(dict(kind="pr", title=f"{name} PR", value=secs(best), sub=short_date(bd)))
    lr_ = Rs.loc[Rs.dist_mi.idxmax()] if Rs.dist_mi.notna().any() else None
    if lr_ is not None:
        prs.append(dict(event="Longest run", time=f"{lr_.dist_mi:.1f} mi", date=lr_.date, recent=lr_.d >= RECENT))
        if lr_.d >= RECENT: hl.append(dict(kind="pr", title="Longest run", value=f"{lr_.dist_mi:.1f} mi", sub=short_date(lr_.d)))
    cp = Rs.dropna(subset=["pace140_min"])
    if len(cp):
        b_ = cp.loc[cp.pace140_min.idxmin()]
        prs.append(dict(event="Easy pace @140 bpm", time=f"{b_.pace140}/mi", date=b_.date, recent=b_.d >= RECENT))
        if b_.d >= RECENT: hl.append(dict(kind="pr", title="Best easy pace", value=f"{b_.pace140}/mi", sub="at 140 bpm · " + short_date(b_.d)))
    bw = fw.mi.idxmax() if len(fw) and fw.mi.max() > 0 else None
    if bw is not None:
        prs.append(dict(event="Biggest week", time=f"{fw.mi.max():.1f} mi", date=f"{bw - pd.Timedelta(days=6):%Y-%m-%d}", recent=bw >= RECENT))
        if bw >= RECENT: hl.append(dict(kind="pr", title="Biggest week", value=f"{fw.mi.max():.1f} mi", sub="week of " + short_date(bw - pd.Timedelta(days=6))))
    if len(valid) and valid.score.idxmax() >= RECENT: hl.append(dict(kind="pr", title="Run Score high", value=f"{int(valid.score.max()):,}", sub=short_date(valid.score.idxmax())))
    d28 = score_now[0]["d28"] if score_now else None
    if d28 is not None and d28 >= 50: hl.append(dict(kind="up", title="Run Score", value=f"+{int(d28)}", sub="last 28 days"))
    elif d28 is not None and d28 <= -150: hl.append(dict(kind="down", title="Run Score", value=f"{int(d28)}", sub="last 28 days"))
    if len(quarters) >= 2:
        dq = (quarters[-2]["pace150_min"] - quarters[-1]["pace150_min"]) * 60
        if dq >= 5: hl.append(dict(kind="up", title="Faster at 150 bpm", value=f"−{dq:.0f} s/mi", sub=f"{quarters[-1]['pace150']}/mi vs last quarter"))
        elif dq <= -10: hl.append(dict(kind="down", title="Slower at 150 bpm", value=f"+{-dq:.0f} s/mi", sub="vs last quarter"))
    if a_ago.hrv.notna().sum() >= 7:
        dh_ = a_now.hrv.mean() - a_ago.hrv.mean()
        if dh_ >= 3: hl.append(dict(kind="up", title="HRV", value=f"+{dh_:.0f} ms", sub="vs a year ago"))
    v2 = Rs.dropna(subset=["vo2"])
    if len(v2) and v2.loc[v2.vo2.idxmax()].d >= RECENT: hl.append(dict(kind="pr", title="VO2 max high", value=f"{v2.vo2.max():.1f}", sub=short_date(v2.loc[v2.vo2.idxmax()].d)))
    watch = []
    for x in sig:
        if x["status"] == "caution": watch.append(dict(kind="watch", title=x["item"].split(",")[0], value=x["value"].replace(" avg", ""), sub=x["baseline"]))
    if len(fw) and fw.iloc[-1].acwr > 1.5 and fw.iloc[-1].prior4_avg >= 10: watch.append(dict(kind="watch", title="Mileage spike", value=f"{fw.iloc[-1].mi:.0f} mi", sub=f"{fw.iloc[-1].acwr:.1f}× 4-wk avg"))
    if s90.easy_min < 0.5: watch.append(dict(kind="watch", title="Easy share", value=f"{s90.easy_min:.0%}", sub="target 75–80%"))
    LO = lift_outputs(T)
    for r in sorted(LO["lift_prs"], key=lambda r: -r["sessions"]):
        if r["sessions"] >= 3 and pd.Timestamp(r["best_date"]) >= RECENT and r["best_e1rm"] > (r["first_e1rm"] or 0):
            hl.append(dict(kind="pr", title=f"{r['exercise']} PR", value=r["best_set"], sub=f"est. 1RM {r['best_e1rm']:.0f} · " + short_date(pd.Timestamp(r["best_date"]))))
    order = {"pr": 0, "up": 1, "down": 2}
    hl = sorted(hl, key=lambda x: order[x["kind"]])[:6] + watch[:2]
    if not any(x["kind"] in ("pr", "up") for x in hl): hl.insert(0, dict(kind="up", title="Keep stacking", value="—", sub="no new PRs in 3 weeks"))
    sd = D.loc[:T]
    ylast = sd.steps.dropna(); y_day = ylast.index[-2] if len(ylast) >= 2 else None
    steps_out = [dict(date=f"{T:%Y-%m-%d}", today=rd(sd.steps.iloc[-1], 0), yesterday=rd(D.steps.get(T - pd.Timedelta(days=1)), 0),
        avg7=rd(sd.steps_7d.iloc[-1], 0), goal=rd(D.steps_goal.get(T - pd.Timedelta(days=1)), 0), avg30=rd(D.steps.loc[T - pd.Timedelta(days=30):T - pd.Timedelta(days=1)].mean(), 0))]
    meta = [dict(key=k, value=str(val)) for k, val in [("Data through", f"{T:%Y-%m-%d}"), ("Refreshed at", dt.datetime.now(TZ).strftime("%Y-%m-%d %H:%M %Z")), ("History", f"{SHOW_FROM} to {T:%Y-%m-%d}"),
        ("Max HR (Garmin setting)", f"{HRMAX} bpm"), ("Lactate threshold HR (Garmin)" if lt_known else "Lactate threshold HR (estimated: 90% of max HR)", f"{LTHR} bpm"), ("Easy ceiling used", f"{EASY} bpm (85% of LTHR)"), ("Hard floor used", f"{HARD} bpm (LTHR)"),
        ("Runs analyzed", len(runs_out)), ("Rides / swims", f"{len(rides_out)} / {len(swims_out)}"), ("Nights with HRV", int(Ds.hrv.notna().sum()))]]
    out = dict(runs=runs_out, curves=curves, weeks=weeks_out, daily=daily_out, rides=rides_out, swims=swims_out, quarters=quarters, readiness=sig, verdict=verdict_out, insights=ins, settings=meta, goal=goal_out, plan=plan_out, score=score_out, score_now=score_now, score_parts=parts_out, workout=workout_out, week_plan=week_plan_out, steps=steps_out, calendar=cal_out, highlights=hl, prs=prs, **LO)
    for k, rows in out.items(): json.dump(rows, open(os.path.join(OUT, f"{k}.json"), "w"), separators=(",", ":"), allow_nan=False)
    print(json.dumps({"today": str(T.date()), "verdict": verdict, "cautions": cautions, "files": {k: len(vv) for k, vv in out.items()}}))

if __name__ == "__main__":
    main()
