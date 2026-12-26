# Athlete dashboard: instructions for Claude

This repository turns one person's Garmin data into a glass-style training dashboard: Today, Health, Train,
Race and Me tabs (Me holds the profile, the galaxy map and the data sources). The person you are talking to owns this copy. Set it up for them, then keep it
fresh every day. If they ask for the iPhone widgets too, do step 9.

## What the page shows

- **Today:** readiness score out of 100, with each signal orbiting it as a colored dot, and today's mission.
- **Health:** sleep, HRV, resting heart rate, stress and Body Battery, VO2 max, steps.
- **Train:** this week's plan and miles with a weekly report picture to save, the latest run with its route and heart
  rate zones, fitness and fatigue, the mix of sports, 12 weeks day by day, earlier sessions. With a lifting app
  connected: the latest lift, hybrid load (runs and lifts together), sets by muscle and estimated one-rep maxes.
- **Race:** countdown and course facts, trajectory, the plan week by week, race readiness, race estimates, personal
  records, heart rate zones.
- **Me:** profile, a galaxy map of every session, where the data comes from.

A card only shows when its data exists. The page works with little data: a new watch, no races, no lifting, no
sleep tracking, or rides and walks instead of runs. The runs, plan and race cards are built for running.

## What is here

- `tools/template.html`: the whole page. `/*DATA*/null` is replaced by the data at build time.
- `tools/garmin_refresh.py`: pulls about 13 months from the Garmin Connect personal API and computes the metrics,
  readiness verdict and the day-by-day plan into `$DASH_WORK/out/*.json`.
- `tools/build_data.py`: turns those outputs into the page's DATA object (`$DASH_WORK/data.json`).
- `tools/build_plain.js`: template + data → `dashboard.html` (no passcode; meant for a private Claude artifact).
- `tools/build_site.js` + `tools/make_lock.js`: optional passcode-locked `index.html` for public hosting (Vercel, GitHub Pages).
- `tools/refresh.sh`: runs all of the above. `tools/config.json` is the athlete's own settings (you create it).
- `tools/make_demo.py`: sample data for the public demo. Not used for a real setup.
- `bg/`: background photos (Unsplash) and their `-t.jpg` thumbnails.
- `tools/widget_data.py`: turns `data.json` into the small data files of the 6 iPhone widgets.
- `widgets/<name>/`: the 6 iPhone widgets (readiness, week, today, race, lifting, run): `widget.js`, `widget.json`,
  `look.json` and a sample `data.json`. Starting points for the iphone-widget-builder skill, not finished artifacts.
- `web/`: the hosted website where anyone signs in with Intervals.icu (see `web/README.md`). Not part of a personal setup.
- `docs/`: the public landing page and demo (GitHub Pages). Sample data only. Not part of a personal setup.

## Rules

- Real data only. If a metric has no data, its card is left out. Never invent numbers to fill a card.
- Never print, log or commit the Garmin key or the access token. Never ask the person to paste a key in chat.
- Keep every source label and the Garmin attribution ("Derived in part from Garmin device data" with the device name).
- `data.json`, `dashboard.html` and the work folder hold health data: never commit them (`.gitignore` covers them).
- The dashboard artifact stays private. Don't share it or change who can open it; the person does that from its Share menu.
- `$DASH_WORK/route_center.json` holds where the latest run was. It feeds only the Last run widget's map: never put it
  in `data.json`, the dashboard, a public site or the repository. The first and last 500 m of every route stay trimmed.

## First-time setup

Ask one short question at a time, and skip anything they already told you.

1. **Interview.** Get: their first name (for the page title); their time zone; the goal race (name, date, distance in miles, place, start time, and up to
   five short facts such as loops, aid stations or cutoffs); their most recent race, if any (name, date, result,
   distance); how many days a week they can train and roughly how many miles a week they run now; how many days a
   week they lift, if any, and whether they log lifts in an app that Claude can read through a connector; and what time the daily refresh should run.
   No goal race? Use a 12-week "Fitness block" ending on a Saturday 12 weeks out, with its distance set to their
   longest recent run, leave `facts` empty and set `previous_race` to `null`, and say so. If they mostly ride, swim or walk, tell them the
   plan counts running miles, and set `lo`, `hi`, `long_lo` and `long_hi` to 0 if they don't run at all.
2. **Garmin access.** The refresh needs a Garmin Connect personal API key in the environment variable
   `GARMIN_API_KEY`, and network access to `personal.connectapi.garmin.com`.
   - Call `read_documentation` with topic `environment.secrets` and help them add `GARMIN_API_KEY` as an
     **environment variable** in this environment's settings themselves (not as a network secret: the script reads the
     variable). They must never paste it in chat. They make the key on a computer: sign in at
     connect.garmin.com, open the Personal API Key page, create a key, and copy it right away, because Garmin
     shows it once. If Garmin asks how long the key should last, suggest one year. When it runs out the page stops
     updating, so tell them they will need to make a new one then. Garmin emails a reminder about a week before.
   - A session that is already open may not see a newly saved key. If `GARMIN_API_KEY` is still empty after they
     say it is saved, tell them to start a new session on this repository and send the same setup message.
     Save their interview answers first by writing `tools/config.json` (step 3), committing and pushing it, and
     in the new session use that file instead of asking again.
   - If a request to that host is refused by the network proxy, call `get_environment`, then propose adding
     exactly `personal.connectapi.garmin.com` with `update_environment`.
3. **Write `tools/config.json`** in the shape of `config.example.json`:
   - `title`: `"<First name>'s training dashboard"`.
   - `plan`: one row per week, weeks run Sunday to Saturday, `week_end` is the Saturday. The first row is the
     current week; the last row is the week that contains race day, with phase `"Race week"` and
     `long_lo`/`long_hi` set to the race distance. Phases the planner understands: `Recover`, `Base`, `Build`,
     `Absorb`, `Peak`, `Taper`, `Race week`. Build sensibly from their current mileage (about 10% a week at most,
     a cut-back week every third or fourth week, two to three weeks of taper). Say what you based it on.
     The planner picks the days itself, so choose miles that fit the number of days they gave you. If what they told you
     and what the watch shows differ, trust the watch, and tell them. `strength_per_week` is their usual lifting days.
     If setup happens midweek, build once, read this week's miles so far from the page, then set the first week to that
     plus what fits in the days left and build again. `strength` is a short text and `lifts` the number of lifting days (0 if they don't lift).
   - `places`: optional latitude bands that name where runs happen, e.g. `[[40.4, 41.0, "NYC area"]]`.
   - `lift_log`: `null` unless they have a lifting app connector. If they do, set
     `{"name": "<app name>", "source_line": "<app name>", "about": "<one phrase>"}`.
   - `goal.facts_source`: where the race facts came from, such as "Race details: from you." `goal.plan_note`: one phrase
     about the plan. `gaps`: leave it empty.
   - `goal.set_on`: today's date. `locked`: `false`.
   - Profile photo (optional): if they give you one, save it as `tools/me.jpg`, square, about 400 px,
     and commit it only if their repository is private. Without it the page shows a plain icon.
4. **Lifting data (optional).** Before each refresh, read their workouts through the connector and save them to
   `$DASH_WORK/po_workouts.json` as `{"items": [...]}`, newest first, each item
   `{"date": "YYYY-MM-DD", "name": "...", "exercises": [{"name": "...", "category": "Chest|Back|Shoulders|Biceps|Triceps|Legs|Glutes|Core|...", "equipment": "...", "sets": [{"weight": 135, "reps": 8, "label": "warmup|working"}]}]}`.
   Skip this step entirely if they have no lifting app.
5. **Build.** `export DASH_WORK=$HOME/.dash-work` and run `OUTPUT=plain bash tools/refresh.sh` (first run takes
   a few minutes while it downloads a year of activities). On a Garmin 401/403 at the token step the key is wrong
   or expired: say so plainly. Look at the result before publishing: open `dashboard.html` with Playwright at
   1440 and 400 px wide, check every screen (`#today #health #workouts #race #me`) for errors.
   A new watch needs about 30 nights before HRV and resting heart rate can be compared with what is normal for them.
   Until then the page says it is still learning. Tell them that instead of calling it an error.
6. **Publish** `dashboard.html` as a private Claude artifact (if your publishing tool wants an `index.html`, serve it
   under that name), with the photos as supporting files:
   `files` = every file in `bg/` at the same path (`bg/nyc.jpg`, `bg/nyc-t.jpg`, ...). Note the artifact URL.
7. **Save the setup.** Commit `tools/config.json` (and `tools/me.jpg`, if used) and push, so later sessions have it. Nothing else.
8. **Daily refresh.** Create a scheduled task (`create_trigger`, firing into this session) at the time they chose,
   in their time zone. Its prompt: pull this repository; if a lifting connector is set up, save the workouts as in
   step 4; run `OUTPUT=plain bash tools/refresh.sh`; if it fails, change nothing and report the error in one line;
   otherwise republish `dashboard.html` to the same artifact URL and reply with two lines: the
   readiness verdict and this week's miles against target.
9. **iPhone widgets** (if they want them and have an iPhone with iOS 26.4 or later and the Claude app). Run
   `python3 tools/widget_data.py $DASH_WORK/data.json $DASH_WORK/widget/data.json`: it writes the readiness file
   there and one folder each for `week`, `today`, `lifting` (skip it without a lifting app), `race` and `run`. For each
   widget, load the `iphone-widget-builder` skill and follow it as a CHANGE of the files in `widgets/<name>/`: copy
   `widget.js`, `widget.json` and `look.json` into a new folder with the file tool, put that widget's file from
   `$DASH_WORK/widget` in as `data.json`, change the `prompt` in widget.json to their own words, run its checks
   and publish it as a new private widget artifact. Keep the glass look (East River photo, green and amber). The `run` widget (Last run) draws the route on a dark street map from `server.arcgisonline.com`: keep that
   host and the "© Esri · OSM" credit, and tell them to tap Allow on its card. Set the race constants at the top of
   `widgets/race/widget.js` and `widgets/readiness/widget.js` to their race.
   In widget.json set the routine row's `cron` to their refresh time and zone. Do not make a scheduled task per
   widget: add to the daily refresh (step 8) that, after a good build, it runs `tools/widget_data.py` and
   publishes only each widget's `data.json` to its artifact URL (read the artifact first, then publish with
   `url`, `file_path` the data.json and `root` its folder). Never commit the widget data files.
10. **Tell them** what's on each screen in a few lines, where the artifact is, that it refreshes daily, and that
   the Customize button changes the style and background (their own photo works too).

## What this copy can't include

Say this plainly if they compare it with the demo or with someone else's page:

- Their numbers will differ, and cards for data they don't have stay hidden.
- Lifting cards need a lifting app that Claude can read. Lifts tracked only on the watch count as sessions,
  without weights.
- The page route is a line without a street map behind it, because the map would show where they run.
- Scores, race times and trajectory are estimates from their own data, not medical advice.

## Changing things later

- New race or plan: edit `tools/config.json`, commit, push, rebuild, republish to the same URL.
- Design changes go in `tools/template.html`. Test both widths with Playwright before republishing.
