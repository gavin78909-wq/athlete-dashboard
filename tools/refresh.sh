#!/usr/bin/env bash
# Daily refresh: Garmin -> data.json -> index.html.
# Reads tools/config.json (goal, plan, settings). Optional: $DASH_WORK/po_workouts.json as {"items": [...]} for a lifting log.
# OUTPUT=locked (default when tools/lock.json exists) builds the passcode page; OUTPUT=plain builds an unlocked page for a private Claude artifact.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${DASH_WORK:-}" ]; then [ -d /home/user/.dash-work ] && DASH_WORK=/home/user/.dash-work || DASH_WORK="$HOME/.dash-work"; fi
export DASH_WORK
TZC=$(python3 -c "import json;print(json.load(open('tools/config.json')).get('timezone',''))")
export TRAINING_TZ="${TRAINING_TZ:-${TZC:-America/New_York}}"
mkdir -p "$DASH_WORK"
cp tools/config.json "$DASH_WORK/config.json"
[ -f tools/overrides.json ] && cp tools/overrides.json "$DASH_WORK/overrides.json" || true
# The scripts run with -I, so check for the packages the same way. If this computer won't take them, use a private Python in the work folder.
NEED="import garmin_fit_sdk, numpy, pandas"; PY=python3
[ -x "$DASH_WORK/venv/bin/python3" ] && PY="$DASH_WORK/venv/bin/python3"
"$PY" -I -c "$NEED" 2>/dev/null || python3 -m pip install -q garmin-fit-sdk numpy pandas 2>/dev/null || true
"$PY" -I -c "$NEED" 2>/dev/null || { python3 -m venv "$DASH_WORK/venv" && PY="$DASH_WORK/venv/bin/python3" && "$PY" -m pip install -q garmin-fit-sdk numpy pandas; }
"$PY" -I tools/garmin_refresh.py "$DASH_WORK" > "$DASH_WORK/refresh.log" 2>&1 || { tail -20 "$DASH_WORK/refresh.log"; exit 1; }
tail -c 400 "$DASH_WORK/refresh.log"; echo
"$PY" -I tools/build_data.py
OUTPUT="${OUTPUT:-$([ -f tools/lock.json ] && echo locked || echo plain)}"
if [ "$OUTPUT" = locked ]; then node tools/build_site.js tools/template.html "$DASH_WORK/data.json" index.html
else node tools/build_plain.js tools/template.html "$DASH_WORK/data.json" dashboard.html; fi
