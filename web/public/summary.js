// Turns raw activities and daily readings into the few plain answers the page shows.
export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (day, n) => { const [y, m, d] = day.split('-').map(Number); return iso(new Date(y, m - 1, d + n)); };

const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
const spread = v => { const m = mean(v); return Math.sqrt(mean(v.map(x => (x - m) ** 2))); };
const MIN_HISTORY = 7;

// Latest reading (today or yesterday only) next to the person's own four weeks before it.
function reading(wellness, field, today) {
  const by = new Map(wellness.filter(w => w[field] > 0).map(w => [w.id, w[field]]));
  const day = [today, addDays(today, -1)].find(d => by.has(d));
  if (!day) return null;
  const before = [];
  for (let i = 1; i <= 28; i++) { const v = by.get(addDays(day, -i)); if (v) before.push(v); }
  if (before.length < MIN_HISTORY) return { day, value: by.get(day), usual: null };
  return { day, value: by.get(day), usual: mean(before), spread: spread(before) };
}

export function readiness({ wellness }, today) {
  const signals = [];
  const sleep = reading(wellness, 'sleepSecs', today);
  if (sleep) {
    const hours = sleep.value / 3600;
    const low = hours < 6 || (sleep.usual && sleep.value < sleep.usual * 0.8);
    signals.push({ key: 'sleep', day: sleep.day, value: sleep.value, usual: sleep.usual, low, text: low ? 'Short night' : 'Enough sleep' });
  }
  const hrv = reading(wellness, 'hrv', today);
  if (hrv?.usual) {
    const low = hrv.value < hrv.usual - Math.max(hrv.spread, hrv.usual * 0.05);
    signals.push({ key: 'hrv', day: hrv.day, value: hrv.value, usual: hrv.usual, low, text: low ? 'Below your normal' : 'In your normal range' });
  }
  const rhr = reading(wellness, 'restingHR', today);
  if (rhr?.usual) {
    const low = rhr.value > rhr.usual + Math.max(rhr.spread, 3);
    signals.push({ key: 'rhr', day: rhr.day, value: rhr.value, usual: rhr.usual, low, text: low ? 'Higher than normal' : 'In your normal range' });
  }
  const load = wellness.find(w => w.id === today) || wellness.find(w => w.id === addDays(today, -1));
  if (load?.ctl >= 10 && load.atl != null) {
    const low = load.atl > load.ctl * 1.3;
    signals.push({ key: 'load', day: load.id, low, text: low ? 'Much more than usual' : 'About what you’re used to' });
  }

  const lows = signals.filter(s => s.low).length;
  // Training load alone says nothing about how the body responded, so it can't carry a verdict.
  const body = signals.filter(s => s.key !== 'load').length;
  if (!body || signals.length < 2) return { level: 'unknown', signals };
  return { level: lows === 0 ? 'go' : lows === 1 ? 'easy' : 'rest', signals };
}

const SPORTS = [[/run/i, 'Run'], [/ride|cycl|bik/i, 'Ride'], [/swim/i, 'Swim'], [/weight|strength|crossfit/i, 'Strength'], [/walk|hike/i, 'Walk']];
export const sport = type => (SPORTS.find(([re]) => re.test(type)) || [0, 'Other'])[1];

export function training({ activities }, today) {
  // Intervals.icu withholds activities that came through Strava: they arrive without a type.
  const done = activities.filter(a => a.type && a.start_date_local && a.start_date_local.slice(0, 10) <= today)
    .sort((a, b) => b.start_date_local.localeCompare(a.start_date_local));
  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const to = addDays(today, -7 * i), from = addDays(to, -6);
    const rows = done.filter(a => { const d = a.start_date_local.slice(0, 10); return d >= from && d <= to; });
    weeks.push({ from, to, count: rows.length, seconds: rows.reduce((s, a) => s + (a.moving_time || 0), 0), rows });
  }
  const week = weeks[7];
  const sports = {};
  for (const a of week.rows) {
    const s = sports[sport(a.type)] ||= { count: 0, seconds: 0, meters: 0 };
    s.count++; s.seconds += a.moving_time || 0; s.meters += a.distance || 0;
  }
  const earliest = done.at(-1)?.start_date_local.slice(0, 10);
  const usual = earliest && earliest <= weeks[3].to ? mean(weeks.slice(3, 7).map(w => w.seconds)) : null;
  return { recent: done.slice(0, 5), weeks: weeks.map(({ rows, ...w }) => w), week: { count: week.count, seconds: week.seconds, sports }, usual,
    hidden: activities.length > 0 && done.length === 0,
    garmin: done.some(a => /garmin/i.test(`${a.device_name} ${a.source}`)) };
}

// The last 14 days of one reading, with what is normal for this person around it.
export function history({ wellness }, field, today) {
  const by = new Map(wellness.filter(w => w[field] > 0).map(w => [w.id, w[field]]));
  const days = [];
  for (let i = 13; i >= 0; i--) { const day = addDays(today, -i); days.push({ day, value: by.get(day) ?? null }); }
  const latest = days.findLast(d => d.value != null) || null;
  const now = reading(wellness, field, today);
  // The same margins `readiness` uses, so a dot outside the band is a day it would have flagged.
  const margin = now?.usual ? Math.max(now.spread, field === 'hrv' ? now.usual * 0.05 : 3) : null;
  return { days, latest, usual: now?.usual ?? null, margin };
}

// How far off the race is, and what recent runs say about it.
export function race({ activities, race }, today) {
  const days = Math.round((Date.parse(race.date) - Date.parse(today)) / 864e5);
  const runs = activities.filter(a => sport(a.type || '') === 'Run' && a.distance && a.moving_time && a.start_date_local.slice(0, 10) <= today);
  const since = n => runs.filter(a => a.start_date_local.slice(0, 10) > addDays(today, -n));
  const longest = since(28).sort((a, b) => b.distance - a.distance)[0] || null;
  // Riegel's formula: time grows a little faster than distance. Runs under 5 km say too little about a race.
  const finish = since(56).filter(a => a.distance >= 5000)
    .map(from => ({ from, seconds: from.moving_time * (race.meters / from.distance) ** 1.06 })).sort((a, b) => a.seconds - b.seconds)[0] || null;
  return { days, longest, covered: longest ? longest.distance / race.meters : 0, finish };
}
