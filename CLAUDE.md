# Athlete dashboard: instructions for Claude

This repository turns one person's Garmin data into a glass-style training dashboard: Today, Health, Train,
Race and Me tabs (Me holds the profile, the galaxy map and the data sources). The person you are talking to owns this copy. Set it up for them, then keep it
fresh every day. If they ask for the iPhone widgets too, do step 9.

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

1. **Interview.** Get: their time zone; the goal race (name, date, distance in miles, place, start time, and up to
   five short facts such as loops, aid stations or cutoffs); their most recent race, if any (name, date, result,
   distance); how many days a week they can train and roughly how many miles a week they run now; whether they log
   lifts in an app that Claude can read through a connector; and what time the daily refresh should run.
   No goal race? Use a 12-week "Fitness block" ending on a Saturday 12 weeks out, with its distance set to their
   longest recent run, and say so.
2. **Garmin access.** The refresh needs a Garmin Connect personal API key in the environment variable
   `GARMIN_API_KEY`, and network access to `personal.connectapi.garmin.com`.
   - Call `read_documentation` with topic `environment.secrets` and help them add `GARMIN_API_KEY` in this
     environment's settings themselves (they create the key on connect.garmin.com, Personal API Key page). They
     must never paste it in chat.
   - If a request to that host is refused by the network proxy, call `get_environment`, then propose adding
     exactly `personal.connectapi.garmin.com` with `update_environment`.
3. **Write `tools/config.json`** in the shape of `config.example.json`:
   - `plan`: one row per week, weeks run Sunday to Saturday, `week_end` is the Saturday. The first row is the
     current week; the last row is the week that contains race day, with phase `"Race week"` and
     `long_lo`/`long_hi` set to the race distance. Phases the planner understands: `Recover`, `Base`, `Build`,
     `Absorb`, `Peak`, `Taper`, `Race week`. Build sensibly from their current mileage (about 10% a week at most,
     a cut-back week every third or fourth week, two to three weeks of taper). Say what you based it on.
   - `places`: optional latitude bands that name where runs happen, e.g. `[[40.4, 41.0, "NYC area"]]`.
   - `lift_log`: `null` unless they have a lifting app connector. If they do, set
     `{"name": "<app name>", "source_line": "<app name>", "about": "<one phrase>"}`.
   - `set_on`: today's date. `locked`: `false`.
4. **Lifting data (optional).** Before each refresh, read their workouts through the connector and save them to
   `$DASH_WORK/po_workouts.json` as `{"items": [...]}`, newest first, each item
   `{"date": "YYYY-MM-DD", "name": "...", "exercises": [{"name": "...", "category": "Chest|Back|Shoulders|Biceps|Triceps|Legs|Glutes|Core|...", "equipment": "...", "sets": [{"weight": 135, "reps": 8, "label": "warmup|working"}]}]}`.
   Skip this step entirely if they have no lifting app.
5. **Build.** `export DASH_WORK=$HOME/.dash-work` and run `OUTPUT=plain bash tools/refresh.sh` (first run takes
   a few minutes while it downloads a year of activities). On a Garmin 401/403 at the token step the key is wrong
   or expired: say so plainly. Look at the result before publishing: open `dashboard.html` with Playwright at
   1440 and 400 px wide, check every screen (`#today #health #workouts #race #me`) for errors.
6. **Publish** `dashboard.html` as a private Claude artifact, with the photos as supporting files:
   `files` = every file in `bg/` at the same path (`bg/nyc.jpg`, `bg/nyc-t.jpg`, ...). Note the artifact URL.
7. **Save the setup.** Commit `tools/config.json` and push, so later sessions have it. Nothing else.
8. **Daily refresh.** Create a scheduled task (`create_trigger`, firing into this session) at the time they chose,
   in their time zone. Its prompt: pull this repository; if a lifting connector is set up, save the workouts as in
   step 4; run `OUTPUT=plain bash tools/refresh.sh`; if it fails, change nothing and report the error in one line;
   otherwise republish `dashboard.html` to the same artifact URL (pass `url`) and reply with two lines: the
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

## Changing things later

- New race or plan: edit `tools/config.json`, commit, push, rebuild, republish to the same URL.
- Design changes go in `tools/template.html`. Test both widths with Playwright before republishing.
