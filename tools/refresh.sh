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
python3 -c "import garmin_fit_sdk, numpy, pandas" 2>/dev/null || pip install -q garmin-fit-sdk numpy pandas
python3 -I tools/garmin_refresh.py "$DASH_WORK" > "$DASH_WORK/refresh.log" 2>&1 || { tail -20 "$DASH_WORK/refresh.log"; exit 1; }
tail -c 400 "$DASH_WORK/refresh.log"; echo
python3 -I tools/build_data.py
OUTPUT="${OUTPUT:-$([ -f tools/lock.json ] && echo locked || echo plain)}"
if [ "$OUTPUT" = locked ]; then node tools/build_site.js tools/template.html "$DASH_WORK/data.json" index.html
else node tools/build_plain.js tools/template.html "$DASH_WORK/data.json" dashboard.html; fi
