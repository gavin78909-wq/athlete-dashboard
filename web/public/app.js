import { addDays, history, iso, race, readiness, sport, training } from './summary.js';
import { sample } from './sample.js';
import { APPS } from './apps.js';

const page = document.getElementById('page'), sheet = document.getElementById('sheet');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = k => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private browsing: the choice just isn't remembered */ } };

const local = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
const shortDay = day => local(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const dayName = (day, today) => day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : local(day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const hours = s => { const m = Math.round(s / 60); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
let unit = load('unit') || (/-(US|GB|LR|MM)$/i.test(navigator.language) ? 'mi' : 'km');
const far = (m, digits = 1) => `${(m / (unit === 'mi' ? 1609.344 : 1000)).toFixed(digits)} ${unit}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const icon = (d, w = 2) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const OK = icon('<circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5"/>');
const SLOW = icon('<path d="M12 3L22 20.5H2z"/><path d="M12 9.5v5M12 17.2v.3"/>');
const STOP = icon('<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>');
const WAIT = icon('<circle cx="12" cy="12" r="10"/><path d="M12 7v5.5l3.5 2"/>');
const GOOGLE = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8a10.1 10.1 0 0 1-4.4 6.6v5.5h7.1c4.2-3.8 6.6-9.5 6.6-16.1z"/><path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.4l-7.1-5.5a13.2 13.2 0 0 1-19.6-6.9H4.5v5.7A22 22 0 0 0 24 46z"/><path fill="#FBBC05" d="M11.8 28.2a13.2 13.2 0 0 1 0-8.4v-5.7H4.5a22 22 0 0 0 0 19.8z"/><path fill="#EA4335" d="M24 10.8c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3A22 22 0 0 0 4.5 14.1l7.3 5.7A13.1 13.1 0 0 1 24 10.8z"/></svg>';
const APPLE = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>';

const TABS = [
  ['today', 'Today', '<path d="M3.5 10.5L12 3.5l8.5 7V20a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z"/>'],
  ['health', 'Health', '<path d="M12 20.5s-8-4.6-8-10.6A4.4 4.4 0 0 1 12 7.3a4.4 4.4 0 0 1 8 2.6c0 6-8 10.6-8 10.6z"/>'],
  ['train', 'Train', '<path d="M7 7v10M4 9.5v5M17 7v10M20 9.5v5M7 12h10"/>'],
  ['race', 'Race', '<path d="M5.5 21V4M5.5 4.5c4-2 7 2 13 0v9c-6 2-9-2-13 0"/>'],
  ['profile', 'Profile', '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5"/>'],
];
const VERDICT = {
  go: [OK, 'Good to go', 'Your body looks ready. Train as planned, hard or easy.'],
  easy: [SLOW, 'Take it easy', 'One thing is off today. Keep it light and skip the hard session.'],
  rest: [STOP, 'Rest today', 'More than one thing is off. Take the day off or go for a walk.'],
  unknown: [WAIT, 'Not sure yet', 'There isn’t enough sleep or heart data for today. Wear your watch to bed for about a week and an answer will show up here.'],
};
const SIGNAL = {
  sleep: ['Sleep', s => hours(s.value), s => s.usual && `usually ${hours(s.usual)}`],
  hrv: ['Recovery (HRV)', s => Math.round(s.value), s => `usually ${Math.round(s.usual)}`],
  rhr: ['Resting heart rate', s => Math.round(s.value), s => `usually ${Math.round(s.usual)}`],
  load: ['Recent training', () => '', () => ''],
};
const PROBLEM = {
  setup: 'Sign-in isn’t switched on yet. You can still look at the sample.',
  cancelled: 'You weren’t signed in, because access wasn’t allowed. Try again when you’re ready.',
  login: 'That sign-in didn’t work. Please try again.',
  expired: 'You’ve been signed out. Sign in again to see your numbers.',
};

function welcome(problem) {
  document.body.classList.remove('tabbed');
  page.innerHTML = `<div class="welcome">
    <h1>Train hard today, or take it easy?</h1>
    <p class="lead">Connect your watch and lifting app. Get one clear answer every morning.</p>
    ${PROBLEM[problem] ? `<p class="note" role="alert">${PROBLEM[problem]}</p>` : ''}
    <div class="acts">
      <button class="btn main" data-do="signin" data-with="google">${GOOGLE}Continue with Google</button>
      <button class="btn main" data-do="signin" data-with="apple">${APPLE}Continue with Apple</button>
      <button class="btn" data-do="email">Continue with email</button>
    </div>
    <p class="under"><button data-do="sample">See a sample first</button><a href="/privacy">Privacy</a></p>
  </div>`;
}

function emailSheet() {
  open(`<h2 id="sheet-title">Continue with email</h2><p class="quiet">We’ll send you a 6-digit code. No password to remember.</p>
    <form data-form="email"><label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="email" inputmode="email" required>
    <button class="btn main">Send code</button></form>`);
}

// ---------- charts: a value for each day, read out by tapping or hovering ----------
function trend(days, { label, text, low = 0, band }) {
  const values = days.map(d => d.value).filter(v => v != null);
  const from = low === 'fit' ? Math.min(...values, band?.[0] ?? Infinity) : low, to = Math.max(...values, band?.[1] ?? -Infinity);
  const pad = low === 'fit' ? (to - from || 1) * 0.15 : 0, y = v => 100 - (v - from + pad) / (to - from + 2 * pad) * 100;
  const bars = low !== 'fit';
  return `<div class="chart trend">
    <div class="plot ${bars ? 'bars' : 'dots'}" role="group" aria-label="${label}" style="--n:${days.length}">
      ${band ? `<div class="band" style="top:${y(band[1])}%;height:${y(band[0]) - y(band[1])}%"></div>` : ''}
      ${days.map(d => `<button data-read="${dayName(d.day, days.at(-1).day)}: ${d.value == null ? 'no reading' : text(d.value)}" aria-label="${dayName(d.day, days.at(-1).day)}: ${d.value == null ? 'no reading' : text(d.value)}">${d.value == null ? '' : bars ? `<i style="height:${100 - y(d.value)}%"></i>` : `<i style="top:${y(d.value)}%"></i>`}</button>`).join('')}
    </div>
    <div class="axis"><span>2 weeks ago</span><span>Today</span></div>
    <p class="read">${band ? 'The shaded band is your normal range. Tap a day to see it.' : 'Tap a day to see it.'}</p></div>`;
}

// ---------- Today ----------
function todayTab({ r, t, today }) {
  const [mark, title, say] = VERDICT[r.level];
  return `<section class="card today">
    <h1 class="${r.level}">${mark}<span>${title}</span></h1><p class="say">${say}</p>
    ${r.signals.length ? `<ul class="why">${r.signals.map(s => { const [name, value, usual] = SIGNAL[s.key];
      return `<li><span class="${s.low ? 'easy' : 'go'}">${s.low ? SLOW : OK}</span><span class="what">${name}<span class="is">${s.text}${s.day === today ? '' : ' (yesterday)'}</span></span><span class="v num">${value(s)}<small>${usual(s) || ''}</small></span></li>`; }).join('')}</ul>` : ''}</section>
    ${t.recent.length ? `<section class="card recent"><h2>Last workout</h2><ul>${workoutRow(t.recent[0], today)}</ul></section>` : ''}`;
}

// ---------- Health ----------
function healthTab({ data, today }) {
  const card = (title, field, format, options) => {
    const h = history(data, field, today);
    if (!h.latest) return '';
    return `<section class="card health"><h2>${title}</h2><p class="hero"><span class="num">${format(h.latest.value)}</span><span>${h.latest.day === today ? 'last night' : dayName(h.latest.day, today).toLowerCase()}${h.usual ? `, usually ${format(h.usual)}` : ''}</span></p>
      ${trend(h.days, { label: `${title}, last 14 days`, text: format, band: options.band && h.usual ? [h.usual - h.margin, h.usual + h.margin] : null, low: options.low })}</section>`;
  };
  return (card('Sleep', 'sleepSecs', hours, { low: 0 })
    + card('Recovery (HRV)', 'hrv', v => `${Math.round(v)} ms`, { low: 'fit', band: true })
    + card('Resting heart rate', 'restingHR', v => `${Math.round(v)} bpm`, { low: 'fit', band: true }))
    || '<section class="card"><h2>No sleep or heart data yet</h2><p class="quiet gap">Connect a watch or ring that you wear at night, and this fills in the next morning.</p><a class="btn main" href="#profile">Connect an app</a></section>';
}

// ---------- Train ----------
const workoutRow = (a, today) => `<li><span class="t">${esc(a.name || sport(a.type))}<span class="m">${dayName(a.start_date_local.slice(0, 10), today)}${a.device_name ? ` · ${esc(a.device_name)}` : ''}</span></span><span class="r">${a.distance ? far(a.distance) : hours(a.moving_time || 0)}<span class="m">${[a.distance ? hours(a.moving_time || 0) : '', a.average_heartrate ? `${Math.round(a.average_heartrate)} bpm` : ''].filter(Boolean).join(' · ')}</span></span></li>`;

// Progressive Overload is where lifts come from, so an empty spot for lifts offers it.
const liftsCard = () => { const a = APPS.find(x => x.id === 'progressive-overload');
  return `<section class="card lifts"><div class="pair"><img src="${a.logo}" alt="" width="56" height="56"><div><h2>See your lifts here</h2><p class="quiet">Log them in ${a.name}, our free gym app.</p></div></div><button class="btn main" data-do="app" data-app="${a.id}">Add my lifts</button></section>`; };

function trainTab({ data, t, today }) {
  if (!t.recent.length) return (data.connections.includes('progressive-overload') ? '' : liftsCard()) + `<section class="card"><h2>No workouts yet</h2><p class="quiet gap">${t.hidden ? 'Yours came in through Strava, and Strava doesn’t let other sites show them. Connect your watch directly instead.' : 'Connect your watch or lifting app and they’ll show up here.'}</p><a class="btn main" href="#profile">Connect an app</a></section>`;
  const { week, usual, weeks } = t, top = Math.max(...weeks.map(w => w.seconds), 1);
  const diff = usual ? week.seconds / usual : null;
  const compare = diff == null ? '' : diff > 1.15 ? 'more than usual' : diff < 0.85 ? 'less than usual' : 'about the same as usual';
  const linked = data.connections.includes('progressive-overload'), lift = linked && data.lifts?.[0];
  return `<section class="card week"><h2>Last 7 days</h2>
    <p class="hero"><span class="num">${hours(week.seconds)}</span><span>${plural(week.count, 'workout')}${compare ? `, ${compare}` : ''}</span></p>
    ${week.count ? `<ul class="rows">${Object.entries(week.sports).sort((a, b) => b[1].seconds - a[1].seconds).map(([name, s]) => `<li><span>${name} × ${s.count}</span><span class="r">${s.meters ? `${far(s.meters)} · ` : ''}${hours(s.seconds)}</span></li>`).join('')}</ul>` : ''}
    <div class="chart"><div class="plot bars" role="group" aria-label="Training time in each of the last 8 weeks" style="--n:8">${weeks.map(w => { const say = `${shortDay(w.from)} to ${shortDay(w.to)}: ${hours(w.seconds)}, ${plural(w.count, 'workout')}`; return `<button data-read="${say}" aria-label="${say}"><i style="height:${w.seconds / top * 100}%"></i></button>`; }).join('')}</div>
    <div class="axis"><span>8 weeks ago</span><span>Now</span></div><p class="read">Tap a bar to see that week.</p></div></section>
    ${lift ? `<section class="card"><h2>Last lift: ${esc(lift.name)}</h2><p class="quiet">${dayName(lift.date, today)} · from Progressive Overload</p>
      <ul class="rows">${lift.exercises.map(e => `<li><span>${esc(e.name)}</span><span class="r">${plural(e.sets, 'set')} · best ${e.weight} lb × ${e.reps}</span></li>`).join('')}</ul></section>` : linked ? '' : liftsCard()}
    <section class="card recent"><h2>Latest workouts</h2><ul>${t.recent.map(a => workoutRow(a, today)).join('')}</ul></section>`;
}

// ---------- Race ----------
function raceTab({ data, today }) {
  if (!data.race) return '<section class="card"><h2>What are you training for?</h2><p class="quiet gap">Add a race to see how long is left and how your long runs compare with the distance.</p><button class="btn main" data-do="race">Add a race</button></section>';
  const c = race(data, today), left = c.days;
  return `<section class="card"><h2>${esc(data.race.name)}</h2>
    <p class="hero"><span class="num">${left > 0 ? left : left ? 'Done' : 'Today'}</span><span>${left > 0 ? `${left === 1 ? 'day' : 'days'} to go` : ''}</span></p>
    <p class="quiet">${local(data.race.date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · ${far(data.race.meters)}</p></section>
    ${c.longest ? `<section class="card"><h2>Longest run, last 4 weeks</h2><p class="hero"><span class="num">${far(c.longest.distance)}</span><span>of ${far(data.race.meters)}</span></p>
      <div class="meter" role="img" aria-label="${Math.round(c.covered * 100)} percent of race distance"><i style="width:${Math.min(100, c.covered * 100)}%"></i></div>
      <p class="quiet">${esc(c.longest.name)}, ${dayName(c.longest.start_date_local.slice(0, 10), today)}. That’s ${Math.round(c.covered * 100)}% of race distance.</p></section>` : ''}
    ${c.finish ? `<section class="card"><h2>Finish time estimate</h2><p class="hero"><span class="num">${hours(c.finish.seconds)}</span></p>
      <p class="quiet">Worked out from your run on ${shortDay(c.finish.from.start_date_local.slice(0, 10))} (${far(c.finish.from.distance)} in ${hours(c.finish.from.moving_time)}). If that was an easy run, you’ll likely go faster on the day.</p></section>` : ''}
    <div class="foot"><button data-do="race">Change race</button></div>`;
}

function raceSheet() {
  const r = shown.data.race || {};
  open(`<h2 id="sheet-title">Your race</h2><form data-form="race">
    <label for="r-name">Name</label><input id="r-name" name="name" maxlength="60" required value="${esc(r.name)}">
    <label for="r-date">Date</label><input id="r-date" name="date" type="date" required min="${iso(new Date())}" value="${esc(r.date)}">
    <label for="r-far">Distance in ${unit === 'mi' ? 'miles' : 'kilometers'}</label><input id="r-far" name="far" type="number" step="any" min="0.5" max="300" inputmode="decimal" required value="${r.meters ? +(r.meters / (unit === 'mi' ? 1609.344 : 1000)).toFixed(1) : ''}">
    <button class="btn main">Save</button></form>`);
}

// ---------- Profile ----------
function profileTab({ data }) {
  const on = new Set(data.connections);
  const tile = a => `<button class="app${a.live ? '' : ' soon'}" data-do="app" data-app="${a.id}"><img src="${a.logo}" alt="" width="60" height="60"><span class="n">${a.name}</span><span class="s ${on.has(a.id) ? 'go' : ''}">${on.has(a.id) ? 'Connected' : a.live ? 'Connect' : 'Coming soon'}</span></button>`;
  return `<section class="who"><span class="face" aria-hidden="true">${esc((data.name || '?')[0].toUpperCase())}</span><div><h1>${esc(data.name)}</h1><p class="quiet">${esc(data.email)}</p></div></section>
    <section class="card"><h2>Connected apps</h2><p class="quiet">Tap one, sign in, and its numbers show up here.</p><div class="apps">${APPS.map(tile).join('')}</div></section>
    <section class="card settings"><h2>Settings</h2>
      <div class="set"><span>Distance</span><span class="seg" role="group" aria-label="Distance"><button data-do="unit" data-unit="mi" aria-pressed="${unit === 'mi'}">Miles</button><button data-do="unit" data-unit="km" aria-pressed="${unit === 'km'}">Kilometers</button></span></div>
      <a class="set" href="/privacy"><span>Privacy</span><span class="quiet">›</span></a>
      <button class="set" data-do="${shown.isSample ? 'home' : 'logout'}"><span>${shown.isSample ? 'Leave the sample' : 'Sign out'}</span></button>
    </section>
    ${on.has('garmin') && !shown.isSample ? '<p class="credit">Derived in part from Garmin device data.</p>' : ''}`;
}

// `got` is true once they've gone to get the app: the sheet then waits with Connect as the next step.
function appSheet(id, got = false) {
  const a = APPS.find(x => x.id === id), on = shown.data.connections.includes(id);
  // There's no Android app, so Android gets the web version.
  const store = a.get && (/Android/.test(navigator.userAgent) ? a.get.web : a.get.appStore);
  open(`<img class="big" src="${a.logo}" alt="" width="72" height="72"><h2 id="sheet-title">${a.name}</h2>
    <p class="quiet">${a.get && !on ? a.get.say : `${a.gives}.`}</p>
    ${on ? `<p class="gap go state">${OK}<span>Connected</span></p><button class="btn" data-do="unlink" data-app="${id}">Disconnect</button>`
      : a.get && !got ? `<div class="stack"><a class="btn main" href="${store}" target="_blank" rel="noopener" data-do="get" data-app="${id}">Get ${a.name}</a><button class="btn" data-do="link" data-app="${id}">I already have an account</button></div>`
      : a.get ? `<p class="gap">Made your account? Connect it and your lifts show up here.</p><div class="stack"><button class="btn main" data-do="link" data-app="${id}">Connect</button><a class="btn" href="${store}" target="_blank" rel="noopener">Get ${a.name}</a></div>`
      : a.live ? `<p class="gap">You’ll sign in on ${a.at}’s own page, then come straight back. We never see your password.</p><button class="btn main" data-do="link" data-app="${id}">Continue to ${a.at}</button>`
      : `<p class="gap">This connection isn’t ready yet. We’re working on it.</p><button class="btn" data-do="close">OK</button>`}
    ${shown.isSample && a.live ? '<p class="quiet small">This is the sample, so nothing real gets connected.</p>' : ''}`);
}

function open(html) {
  sheet.innerHTML = `<button class="x" data-do="close" aria-label="Close">${icon('<path d="M6 6l12 12M18 6L6 18"/>')}</button>${html}`;
  if (!sheet.open) sheet.showModal();
}

// ---------- the shell ----------
const RENDER = { today: todayTab, health: healthTab, train: trainTab, race: raceTab, profile: profileTab };
const current = () => RENDER[location.hash.slice(1)] ? location.hash.slice(1) : 'today';
let shown = null;

function draw() {
  const { data, isSample } = shown, today = iso(new Date()), tab = current();
  const view = { data, today, t: training(data, today), r: readiness(data, today) };
  const nothing = !data.connections.length && tab !== 'profile';
  document.body.classList.add('tabbed');
  page.innerHTML = `<header class="top"><b>${tab === 'today' ? local(today).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : TABS.find(x => x[0] === tab)[1]}</b>${isSample ? '<span class="tag">Sample data</span>' : ''}</header>
    ${nothing ? '<section class="card"><h2>Connect your first app</h2><p class="quiet gap">Pick your watch or lifting app and sign in to it. Your numbers show up after that.</p><a class="btn main" href="#profile">Choose an app</a></section>' : RENDER[tab](view)}
    <nav class="tabs" aria-label="Screens">${TABS.map(([id, name, d]) => `<a href="#${id}"${id === tab ? ' aria-current="page"' : ''}>${icon(d, 1.8)}<span>${name}</span></a>`).join('')}</nav>`;
}

function dashboard(data, isSample) {
  shown = { isSample, data: { connections: [], ...data } };
  draw();
}

const openSample = () => { window.history.pushState(null, '', '/?sample'); start(); scrollTo(0, 0); };

async function start() {
  if (new URLSearchParams(location.search).has('sample')) return dashboard(sample(iso(new Date())), true);
  const problem = new URLSearchParams(location.search).get('problem');
  if (problem) { window.history.replaceState(null, '', '/'); return welcome(problem); }
  try {
    const response = await fetch(`/api/me?today=${iso(new Date())}`);
    if (response.status === 401) return welcome(shown && !shown.isSample ? 'expired' : null);
    if (!response.ok) throw new Error(response.status);
    dashboard(await response.json(), false);
  } catch {
    document.body.classList.remove('tabbed');
    page.innerHTML = `<section class="card"><h2>Your numbers didn’t load</h2><p class="quiet gap">Check your connection, or try again in a few minutes.</p><button class="btn main" data-do="reload">Try again</button></section>`;
  }
}

const readOut = e => { const b = e.target.closest?.('[data-read]'); if (b) b.closest('.chart').querySelector('.read').textContent = b.dataset.read; };
page.addEventListener('pointerover', readOut);
page.addEventListener('focusin', readOut);

const setLinks = change => { const s = new Set(shown.data.connections); change(s); shown.data.connections = [...s]; sheet.close(); draw(); };
const actions = {
  sample: openSample,
  home: () => { window.history.pushState(null, '', '/'); shown = null; start(); scrollTo(0, 0); },
  reload: start,
  close: () => sheet.close(),
  logout: async b => {
    b.disabled = true;
    try {
      if (!(await fetch('/api/logout', { method: 'POST' })).ok) throw new Error();
      shown = null;
      welcome();
    } catch { b.disabled = false; b.textContent = 'That didn’t work. Try again'; }
  },
  // Sign-in and real connections aren't built yet, so these lead to the sample.
  signin: openSample,
  email: emailSheet,
  unit: b => { unit = b.dataset.unit; save('unit', unit); draw(); },
  race: raceSheet,
  app: b => appSheet(b.dataset.app),
  get: b => setTimeout(() => appSheet(b.dataset.app, true)), // after the browser has followed the link
  link: b => setLinks(s => s.add(b.dataset.app)),
  unlink: b => setLinks(s => s.delete(b.dataset.app)),
};
document.addEventListener('click', e => {
  if (e.target === sheet) return sheet.close();
  readOut(e);
  const button = e.target.closest('[data-do]');
  if (button) actions[button.dataset.do]?.(button);
});
sheet.addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  sheet.close();
  if (e.target.dataset.form === 'email') return openSample();
  shown.data.race = { name: f.name.trim(), date: f.date, meters: f.far * (unit === 'mi' ? 1609.344 : 1000) };
  draw();
});
addEventListener('hashchange', () => { if (shown) { draw(); scrollTo(0, 0); } });
addEventListener('popstate', () => { if (!shown || shown.isSample !== new URLSearchParams(location.search).has('sample')) { shown = null; start(); } });

// An installed app can stay open for days: refresh when it comes back after an hour or on a new day.
let loadedAt = Date.now(), loadedDay = iso(new Date());
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !shown || shown.isSample) return;
  if (Date.now() - loadedAt > 36e5 || iso(new Date()) !== loadedDay) { loadedAt = Date.now(); loadedDay = iso(new Date()); start(); }
});
start();
