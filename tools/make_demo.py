#!/usr/bin/env python3
"""Makes a made-up athlete's DATA object for the shareable demo. No real person's data goes in.

Usage: python3 -I tools/make_demo.py out.json [YYYY-MM-DD]
A fixed random seed keeps the demo the same between builds.
"""
import datetime as dt, json, math, random, sys

OUT = sys.argv[1]
TODAY = dt.date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else dt.date.today()
rnd = random.Random(42)
D = lambda n: TODAY - dt.timedelta(days=n)
S = lambda d: d.isoformat()
r1 = lambda x, n=1: round(x, n)
def mmss(m): s = round(m * 60); return f"{s // 60}:{s % 60:02d}"
def hms(sec): sec = round(sec); return f"{sec // 3600}:{sec % 3600 // 60:02d}:{sec % 60:02d}" if sec >= 3600 else f"{sec // 60}:{sec % 60:02d}"
def sat_after(d): return d + dt.timedelta(days=(5 - d.weekday()) % 7)
DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

# ---- the fictional goal: a trail 50K 10 weeks out, block began last Sunday
week_end0 = sat_after(TODAY)
RACE_DAY = week_end0 + dt.timedelta(weeks=9)
PREV = dict(name="Half marathon", date=S(week_end0 - dt.timedelta(days=13)), result="1:38:12", dist_mi=13.1)
PHASES = [("Recover", 14, 18, 0, 0), ("Base", 22, 26, 9, 10), ("Base", 26, 30, 11, 12), ("Build", 30, 34, 13, 14), ("Build", 34, 38, 15, 16),
          ("Absorb", 26, 30, 11, 12), ("Peak", 38, 42, 18, 20), ("Peak", 34, 38, 14, 15), ("Taper", 24, 28, 10, 11), ("Race week", 40, 44, 31, 31.1)]
FOCUS = {"Recover": "Easy runs only. Let the legs settle after the half. Sleep 7 h+.", "Base": "Mostly easy miles. One long run on trails or hills.",
         "Build": "Add one steady run a week. Long run with race food and gear.", "Absorb": "Cut back so the last weeks sink in.",
         "Peak": "Biggest long run of the block on race-like terrain. Walk the steep climbs.", "Taper": "Keep a little speed, cut the volume.",
         "Race week": "Race Saturday. Start slower than feels right, eat from the first hour."}
STR = {"Recover": "Upper body, light", "Base": "Full body x2", "Build": "Full body x2", "Absorb": "Full body x1", "Peak": "Upper body x1", "Taper": "Mobility only", "Race week": "Mobility only"}

# ---- 400 days of simulated training
start = D(399)
days = []
fit = 0.0
for i in range(400):
    d = start + dt.timedelta(days=i); wd = d.weekday()
    ramp = 0.75 + 0.35 * (i / 400) + 0.08 * math.sin(i / 23)
    run = None
    if wd in (1, 3, 6) or (wd == 4 and rnd.random() < .6):
        mi = {1: 5, 3: 6, 4: 4, 6: 10 * (1.55 if (i // 7) % 3 == 0 else 1)}[wd] * ramp * rnd.uniform(.85, 1.15)
        if d == dt.date.fromisoformat(PREV["date"]): mi = 13.1
        pace = rnd.uniform(8.2, 9.1) - 0.5 * (i / 400) - (1.2 if wd == 1 and rnd.random() < .35 else 0)
        if d == dt.date.fromisoformat(PREV["date"]): pace = 98.2 / 13.1
        run = dict(mi=r1(mi, 2), pace=pace)
    lift = None
    if wd in (0, 3) and rnd.random() < .82: lift = "Upper" if wd == 0 else "Lower"
    ride = rnd.random() < .12 and wd in (2, 5) and not run
    swim = rnd.random() < .08 and wd == 2
    days.append(dict(d=d, run=run, lift=lift, ride=ride, swim=swim))
# the latest days: make the week look like a recovery week in progress
for x in days:
    if x["d"] > D(7):
        if x["run"]: x["run"]["mi"] = r1(x["run"]["mi"] * .6, 2)

# ---- daily health
health = []
for i, x in enumerate(days):
    t = i / 400
    hrv = 62 + 8 * t + 6 * math.sin(i / 9) + rnd.gauss(0, 6)
    rhr = 52 - 4 * t + rnd.gauss(0, 1.6) + (2.5 if x["run"] and x["run"]["mi"] > 12 else 0)
    sl = min(9.2, max(4.6, 7.2 + rnd.gauss(0, .7)))
    steps = int(9000 + rnd.gauss(0, 2500) + (x["run"]["mi"] * 1700 if x["run"] else 0))
    stress = int(min(70, max(12, 30 + rnd.gauss(0, 7))))
    load = (x["run"]["mi"] * 14 * (1.3 if x["run"]["pace"] < 7.6 else 1) if x["run"] else 0) + (45 if x["ride"] else 0) + (30 if x["swim"] else 0)
    health.append(dict(date=S(x["d"]), hrv=r1(hrv, 0), rhr=r1(rhr, 0), sleep=r1(sl, 2), steps=steps, stress=stress, day_load=load))
# rolling numbers
for i, h in enumerate(health):
    win = health[max(0, i - 6): i + 1]; win28 = health[max(0, i - 27): i + 1]; win60 = health[max(0, i - 59): i + 1]
    h["load"] = r1(sum(w["day_load"] for w in win), 0); h["chronic"] = r1(sum(w["day_load"] for w in win28) / 4, 0)
    h["rhr_base"] = r1(sum(w["rhr"] for w in win60) / len(win60)); h["hrv_base"] = sum(w["hrv"] for w in win60) / len(win60)
    sd = (sum((w["rhr"] - h["rhr_base"]) ** 2 for w in win60) / len(win60)) ** .5; h["rhr_sd"] = r1(max(1.5, sd))
last = health[-1]
# a short last night, so readiness says "train easy"
last["sleep"] = 5.6; last["rhr"] = r1(last["rhr_base"] + 3, 0)

# ---- universe
uni = []; prs_days = set()
best = {}
for x in days[-365:]:
    d = S(x["d"])
    if x["run"]:
        mi, p = x["run"]["mi"], x["run"]["pace"]
        kind = "Long" if mi >= 9 else ("Hard/tempo" if p < 7.7 else ("Easy" if p > 8.4 else "Moderate"))
        hr = int(128 + (8.8 - p) * 18 + rnd.gauss(0, 3))
        uni.append(dict(d=d, s="run", t=f"{kind} run", mi=mi, min=round(mi * p), pace=mmss(p), hr=float(hr), load=r1(mi * 14, 0), loc="Outdoor", pr=False))
    if x["ride"]:
        mi = r1(rnd.uniform(12, 28), 1); uni.append(dict(d=d, s="ride", t="Road ride", mi=mi, min=round(mi * 3.4), hr=float(rnd.randint(118, 140)), load=r1(mi * 2.5, 0)))
    if x["swim"]:
        yd = rnd.choice([1500, 1800, 2000, 2200]); uni.append(dict(d=d, s="swim", t="Pool swim", yd=yd, min=round(yd / 50), pace="2:05", hr=float(rnd.randint(120, 138)), load=r1(yd / 50, 0)))
    if x["lift"]:
        ex = ["Bench Press", "Pull-up", "Overhead Press", "Seated Row"] if x["lift"] == "Upper" else ["Back Squat", "Romanian Deadlift", "Walking Lunge", "Calf Raise"]
        sets = rnd.randint(12, 16); reps = sets * rnd.randint(7, 10)
        uni.append(dict(d=d, s="lift", t=x["lift"], sets=sets, reps=reps, vol=int(reps * rnd.uniform(70, 110)), ex=ex))
uni.sort(key=lambda u: u["d"])
for u in uni:
    if u["s"] == "run" and u["d"] == PREV["date"]: u.update(t="Long run", race=f"{PREV['name']} · {PREV['result']}", pace=mmss(98.2 / 13.1), min=98)
runs = [u for u in uni if u["s"] == "run"]
longest = max(runs, key=lambda u: u["mi"])
PRS = [dict(event="Mile", time="6:21", date=runs[-60]["d"]), dict(event="5K", time="21:05", date=runs[-60]["d"]), dict(event="10K", time="44:10", date=runs[-30]["d"]),
       dict(event="Half", time=PREV["result"], date=PREV["date"]), dict(event="Longest run", time=f'{longest["mi"]:.1f} mi', date=longest["d"])]
for p in PRS:
    for u in uni:
        if u["s"] == "run" and u["d"] == p["date"]: u["pr"] = True

# ---- this week, last run, last lift
ws = week_end0 - dt.timedelta(days=6)
wk_runs = [u for u in runs if S(ws) <= u["d"] <= S(TODAY)]
wk_lifts = [u for u in uni if u["s"] == "lift" and S(ws) <= u["d"] <= S(TODAY)]
lr = runs[-1]; p_lr = sum(int(v) * 60 ** i for i, v in enumerate(reversed(lr["pace"].split(":")))) / 60
zones_min = [r1(lr["min"] * f, 1) for f in (.04, .22, .55, .17, .02)]
route = []
for k in range(220):
    a = k / 219 * 2 * math.pi
    rr = 900 + 260 * math.sin(3 * a) + 120 * math.cos(5 * a)
    route.append([round(rr * math.cos(a) * 1.25), round(rr * math.sin(a))])
lifts_all = [u for u in uni if u["s"] == "lift"]; ll_u = lifts_all[-1]
LIFT_BASE = {"Bench Press": 165, "Pull-up": 35, "Overhead Press": 95, "Seated Row": 140, "Back Squat": 205, "Romanian Deadlift": 185, "Walking Lunge": 50, "Calf Raise": 135}
GROUP = {"Bench Press": "Chest", "Pull-up": "Back", "Overhead Press": "Shoulders", "Seated Row": "Back", "Back Squat": "Legs", "Romanian Deadlift": "Legs", "Walking Lunge": "Legs", "Calf Raise": "Legs"}
last_lift = dict(date=ll_u["d"], name=ll_u["t"], exercises=[dict(name=e, sets=[[LIFT_BASE[e], 8], [LIFT_BASE[e], 8], [LIFT_BASE[e] - 10, 10]]) for e in ll_u["ex"]])
last_lift.update(sets=sum(len(e["sets"]) for e in last_lift["exercises"]), reps=sum(s[1] for e in last_lift["exercises"] for s in e["sets"]))
last_lift["volume_lb"] = sum(s[0] * s[1] for e in last_lift["exercises"] for s in e["sets"])
ll_u.update(sets=last_lift["sets"], reps=last_lift["reps"], vol=last_lift["volume_lb"])

# ---- lifting history
lifts = []
for e in ["Back Squat", "Bench Press", "Romanian Deadlift", "Overhead Press", "Seated Row", "Pull-up"]:
    ses = [u for u in lifts_all if e in u["ex"]][-40:]
    series = []
    for k, u in enumerate(ses):
        v = LIFT_BASE[e] * (0.86 + 0.2 * k / max(1, len(ses) - 1)) * 1.27 + rnd.gauss(0, 3)
        series.append([u["d"], r1(v)])
    b = max(series, key=lambda s: s[1])
    lifts.append(dict(exercise=e, group=GROUP[e], sessions=len(series), best_e1rm=b[1], best_set=f"{LIFT_BASE[e]} × 8", best_date=b[0], first_e1rm=series[0][1], last_e1rm=series[-1][1],
                      last_date=series[-1][0], change_pct=r1((b[1] / series[0][1] - 1) * 100), series=series))
lift_volume = []
for k in range(11, -1, -1):
    we = week_end0 - dt.timedelta(weeks=k); ws_ = we - dt.timedelta(days=6)
    ls = [u for u in lifts_all if S(ws_) <= u["d"] <= S(we)]
    lift_volume.append([S(we), sum(u["vol"] for u in ls), len(ls)])
lift_groups = [["Legs", 26], ["Back", 18], ["Chest", 12], ["Shoulders", 10], ["Arms", 6]]

# ---- plan
plan = []
for k, (ph, lo, hi, llo, lhi) in enumerate(PHASES):
    we = week_end0 + dt.timedelta(weeks=k); ws_ = we - dt.timedelta(days=6)
    cur = k == 0
    act = r1(sum(u["mi"] for u in wk_runs), 1) if cur else None
    plan.append(dict(week_end=S(we), week_start=S(ws_), phase=ph, target=f"{lo}–{hi} mi", target_lo=lo, target_hi=hi,
                     long_target="Sample Ridge 50K race" if ph == "Race week" else ("No long run" if lhi == 0 else f"{llo}–{lhi} mi"), long_lo=llo, long_hi=lhi,
                     strength=STR[ph], focus=FOCUS[ph], actual_mi=act, actual_long=max([u["mi"] for u in wk_runs] or [0]) if cur else None, strength_done=len(wk_lifts) if cur else None,
                     status="In progress" if cur else "Planned"))

# ---- week days
week_days = []
for i in range(7):
    d = ws + dt.timedelta(days=i); ds = S(d)
    r = [u for u in runs if u["d"] == ds]; l = [u for u in lifts_all if u["d"] == ds]
    done = " · ".join([f'Run {u["mi"]:.1f} mi, {u["pace"]}/mi, {int(u["hr"])} bpm' for u in r] + [f'{u["t"]} · {len(u["ex"])} exercises' for u in l]) or None
    if d > TODAY: done = None
    plan_k = "rest" if d.weekday() in (0, 4) else ("long" if d.weekday() == 5 else "easy")
    week_days.append(dict(date=ds, done=done, run_mi=r[0]["mi"] if r and d <= TODAY else None, planned=None if d < TODAY else ("Rest" if plan_k == "rest" else f"{plan_k.title()} run"),
                          planned_kind=plan_k, planned_mi=None if plan_k == "rest" else (6 if plan_k == "long" else 4), lift=None))
wk_mi = r1(sum(u["mi"] for u in wk_runs), 1)
wk = dict(week_end=S(week_end0), week_start=S(ws), mi=wk_mi, runs=len(wk_runs), long_mi=max([u["mi"] for u in wk_runs] or [0]), gain_ft=420.0,
          easy_min=float(sum(u["min"] for u in wk_runs) * .7 // 1), mod_min=float(sum(u["min"] for u in wk_runs) * .25 // 1), hard_min=float(sum(u["min"] for u in wk_runs) * .05 // 1),
          partial=True, strength_n=len(wk_lifts), target_lo=14, target_hi=18, lifts_target=1)

# ---- readiness
h3 = health[-3:]; hrv3 = sum(h["hrv"] for h in h3) / 3
readiness = [
    dict(item="HRV, 3 nights", value=f"{hrv3:.0f} ms", baseline=f"avg {last['hrv_base']:.0f} · normal {last['hrv_base'] - 9:.0f}–{last['hrv_base'] + 12:.0f}", status="good", basis="Measured", note="Inside your balanced band."),
    dict(item="Resting HR, 3 days", value=f"{last['rhr']:.0f} bpm", baseline=f"avg {last['rhr_base']:.0f}. +{last['rhr'] - last['rhr_base']:.1f} bpm vs baseline", status="caution", basis="Measured", note="Lower is fresher."),
    dict(item="Sleep, 3 nights", value=f"{sum(h['sleep'] for h in h3) / 3:.1f} h avg", baseline="need 8.0 h", status="caution", basis="Measured", note="Last night was short."),
    dict(item="Load, 7 days", value=f"{last['load']:.0f}", baseline=f"avg {last['chronic']:.0f}/wk. Ratio {last['load'] / max(1, last['chronic']):.2f}", status="good", basis="Garmin metric", note="Recovery week: load is down on purpose."),
    dict(item="Easy-run pace", value="8:31/mi", baseline="avg 8:44 (similar temp)", status="good", basis="Estimate", note="13 s/mi faster than comparable runs over the prior 60 days."),
]
good = sum(r["status"] == "good" for r in readiness)
verdict = dict(date=S(TODAY), verdict="Train easy", good=good, caution=5 - good, headline="Easy day: keep it short and conversational.", detail="Good: HRV, Load, Easy-run pace · Caution: Resting HR, Sleep")
today_plan = [dict(date=S(TODAY), day=DOW[TODAY.weekday()], kind="easy", miles=4.0, lift=None, recovery=False, phase="Recover", note=None, today=True)]

# ---- sleep nights, stress
sleep = []
for h in health[-7:]:
    tot = h["sleep"]; deep = r1(tot * .17, 2); rem = r1(tot * .22, 2)
    sleep.append(dict(date=h["date"], total_h=tot, deep=deep, light=r1(tot - deep - rem, 2), rem=rem, awake=r1(rnd.uniform(.2, .5), 2), score=int(min(95, 40 + tot * 6.5 + rnd.gauss(0, 3))),
                      need_h=8.0, bed=f"{rnd.choice([22, 23, 23, 0])}:{rnd.randint(0, 59):02d}".replace("0:", "00:", 1) if False else rnd.choice(["22:48", "23:10", "23:35", "00:05"]), wake=rnd.choice(["06:12", "06:30", "06:45"])))
stress = []
for h in health[-14:]:
    hi = int(min(100, 55 + h["sleep"] * 5 + rnd.gauss(0, 5))); lo = int(max(5, hi - 45 - rnd.randint(0, 15)))
    stress.append(dict(date=h["date"], stress=h["stress"], bb_hi=hi, bb_lo=lo, charged=hi - 20, drained=hi - lo))

# ---- assemble
st30 = [h["steps"] for h in health[-30:]]
DATA = dict(
    pulled=dict(date=S(TODAY), at=f"{S(TODAY)} 07:30", device="Sample watch"),
    verdict=verdict, readiness=readiness, today_plan=today_plan,
    workout=dict(date=S(TODAY), title="Easy run, 4 mi", kind="easy", miles=4.0, detail="Conversational pace, under the easy ceiling.", strength="", push="", full_day="", one_session="", why="", guard=""),
    goal=dict(race="Sample Ridge 50K", date=S(RACE_DAY), date_label=S(RACE_DAY), distance_mi=31.1, days_to_go=(RACE_DAY - TODAY).days, weeks_to_go=r1((RACE_DAY - TODAY).days / 7),
              phase="Recover", week_target="14–18 mi", week_long="No long run", week_actual_mi=wk_mi, week_focus=FOCUS["Recover"], week_strength=STR["Recover"], strength_target=1),
    week=wk, week_days=week_days,
    last_run=dict(date=lr["d"], time="06:40", name="Morning run", mi=lr["mi"], min=float(lr["min"]), pace=lr["pace"], hr=lr["hr"], load=lr["load"], gain_ft=310, kind="Easy",
                  zones_min=zones_min, te=2.8, route=route, trimmed_m=500),
    last_lift=last_lift,
    steps=dict(date=S(TODAY), today=float(health[-1]["steps"]), yesterday=float(health[-2]["steps"]), avg7=float(sum(h["steps"] for h in health[-7:]) // 7), goal=10000.0, avg30=float(sum(st30) // 30)),
    sleep=sleep, sleep_need_h=8.0,
    hr=[dict(date=h["date"], hrv=h["hrv"], lo=r1(h["hrv_base"] - 9, 0), hi=r1(h["hrv_base"] + 12, 0), rhr=h["rhr"], rhr_base=h["rhr_base"], rhr_sd=h["rhr_sd"]) for h in health[-30:]],
    hrv_now=dict(v3=f"{hrv3:.0f} ms", base=r1(last["hrv_base"], 0)),
    stress=stress, sessions=[],
    load=[dict(date=h["date"], acute=h["load"], chronic=h["chronic"]) for h in health[-120:]],
    vo2=[dict(date=u["d"], v=r1(49 + 3 * k / len(runs) + rnd.gauss(0, .3))) for k, u in enumerate(runs)][-120:],
    lift_groups=lift_groups, lift_weeks=[], lifts=lifts, lift_volume=lift_volume, plan=plan,
    races=[dict(PREV, done=True), dict(name="Sample Ridge 50K", title="Sample Ridge 50K", long="Sample Ridge 50K, 31 miles · a made-up trail race", date=S(RACE_DAY), start="7:00 AM",
                facts=[["3 × 10.4 mi", "loops"], ["~4 mi", "between aid"], ["7:00 AM", "start"], ["9 h", "time limit"]], facts_source="Sample race: details are made up.", done=False)],
    zones=dict(floors=[98, 118, 137, 155, 172], max=190, lthr=170, rhr=48, easy_ceiling=145),
    prs=PRS, universe=uni,
    sources=dict(days=90, garmin=dict(hrv=87, rhr=90, sleep=86, steps=90, stress=90, workouts=len({u["d"] for u in uni if u["s"] != "lift" and u["d"] > S(D(90))}),
                 acts=sum(u["s"] != "lift" for u in uni), last=f"{lr['d']} 06:40"),
                 po=dict(lift_days=len({u["d"] for u in lifts_all if u["d"] > S(D(90))}), workouts=len(lifts_all), exercises=8, first=lifts_all[0]["d"], last=lifts_all[-1]["d"])),
    trend=[dict(date=h["date"], hrv=h["hrv"], rhr=h["rhr"], sleep=h["sleep"], steps=float(h["steps"]), stress=float(h["stress"]), load=h["load"]) for h in health[-90:]],
    easy=[dict(date=u["d"], p=r1(9.0 - .4 * k / 30 + rnd.gauss(0, .08), 3)) for k, u in enumerate([u for u in runs if u["d"] > S(D(120))][-30:])],
)
_s = 44 * 60 + 10
DATA["estimates"] = dict(base="10K PR 44:10", base_date=PRS[2]["date"], rows=[[n, hms(_s * (km / 10) ** 1.06)] for n, km in (("5K", 5), ("Half marathon", 21.0975), ("Marathon", 42.195))])
DATA["days"] = []
for x in days[-84:]:
    ds = S(x["d"]); r = [u for u in runs if u["d"] == ds]
    DATA["days"].append(dict(date=ds, mi=r1(r[0]["mi"], 1) if r else None, done=None, lift=x["lift"]))
GET_OWN = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else {}
DATA["cfg"] = dict(title="Athlete dashboard demo", demo=True, get_own=GET_OWN, lift_log=dict(name="Lifting log", source_line="Lifting log (sample)", about="any app Claude can read"), set_on=S(ws - dt.timedelta(days=1)),
                   refresh_time="7:30 AM", gaps=[["Body weight", "No weigh-ins in the sample, so there is no weight card."], ["Nutrition", "No food log, so there is no nutrition screen."]])
json.dump(DATA, open(OUT, "w"), separators=(",", ":"))
print("demo", OUT, "sessions", len(uni), "runs", len(runs), "lifts", len(lifts_all), "race", S(RACE_DAY))
