import { addDays, iso, readiness, sport, training } from './summary.js';
import { sample } from './sample.js';

const page = document.getElementById('page');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = k => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private browsing: the choice just isn't remembered */ } };

const local = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
const shortDay = day => local(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const dayName = (day, today) => day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : local(day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const hours = s => { const m = Math.round(s / 60); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
let unit = load('unit') || (/-(US|GB|LR|MM)$/i.test(navigator.language) ? 'mi' : 'km');
const far = m => `${(m / (unit === 'mi' ? 1609.344 : 1000)).toFixed(1)} ${unit}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SLOW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3L22 20.5H2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9.5v5M12 17.2v.3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const WAIT = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5.5l3.5 2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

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
  page.innerHTML = `<div class="welcome">
    <h1>Train hard today, or take it easy?</h1>
    <p class="lead">Sign in and get the answer from your watch. Sleep, recovery and training on one simple page.</p>
    ${PROBLEM[problem] ? `<p class="note" role="alert">${PROBLEM[problem]}</p>` : ''}
    <div class="acts"><a class="btn main" href="/api/login">Sign in</a><button class="btn" data-do="sample">See a sample</button></div>
    <p class="quiet">Free. Works with Garmin, COROS, Polar, Suunto, Oura and WHOOP. You sign in through Intervals.icu, a free service that reads your watch. New there? You can make an account on the way. <a href="/privacy">Privacy</a></p>
  </div>`;
}

function connect(hidden) {
  return `<section class="card"><h2>One step left: connect your watch</h2>
    <ol class="steps"><li>Open your Intervals.icu settings.</li><li>Find your watch or ring in the list and connect it. Turn on activities and wellness.</li><li>Come back here and press “Check again”.</li></ol>
    ${hidden ? '<p class="quiet">Your workouts came in through Strava, and Strava doesn’t let other sites show them. Connect your watch directly instead.</p><br>' : ''}
    <a class="btn main" href="https://intervals.icu/settings" target="_blank" rel="noopener">Open settings</a><br><button class="btn" data-do="reload">Check again</button>
    <p class="quiet" style="margin-top:14px">The first sync can take a few minutes.</p></section>`;
}

function todayCard(r, today) {
  const [icon, title, say] = VERDICT[r.level];
  return `<section class="card today"><p class="quiet">${local(today).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
    <h1 class="${r.level}">${icon}<span>${title}</span></h1><p class="say">${say}</p>
    ${r.signals.length ? `<ul class="why">${r.signals.map(s => { const [name, value, usual] = SIGNAL[s.key];
      return `<li><span class="${s.low ? 'easy' : 'go'}">${s.low ? SLOW : OK}</span><span class="what">${name}<span class="is">${s.text}${s.day === today ? '' : ' (yesterday)'}</span></span><span class="v num">${value(s)}<small>${usual(s) || ''}</small></span></li>`; }).join('')}</ul>` : ''}</section>`;
}

function weekCard(t) {
  const { week, usual, weeks } = t, top = Math.max(...weeks.map(w => w.seconds), 1);
  const diff = usual ? week.seconds / usual : null;
  const compare = diff == null ? '' : diff > 1.15 ? 'more than usual' : diff < 0.85 ? 'less than usual' : 'about the same as usual';
  return `<section class="card week"><h2>Last 7 days</h2>
    <p class="hero"><span class="num">${hours(week.seconds)}</span><span>${plural(week.count, 'workout')}${compare ? `, ${compare}` : ''}</span></p>
    ${week.count ? `<ul class="sports">${Object.entries(week.sports).sort((a, b) => b[1].seconds - a[1].seconds).map(([name, s]) => `<li><span>${name} × ${s.count}</span><span class="r">${s.meters ? `${far(s.meters)} · ` : ''}${hours(s.seconds)}</span></li>`).join('')}</ul>` : ''}
    <div class="chart"><div class="bars" role="group" aria-label="Training time in each of the last 8 weeks">${weeks.map((w, i) => `<button data-week="${i}" aria-label="${shortDay(w.from)} to ${shortDay(w.to)}: ${hours(w.seconds)}, ${plural(w.count, 'workout')}"><i style="height:${w.seconds / top * 100}%"></i></button>`).join('')}</div>
    <div class="axis"><span>8 weeks ago</span><span>Now</span></div><p class="read" id="read">Tap a bar to see that week.</p></div></section>`;
}

function recentCard(t, today) {
  return `<section class="card recent"><h2>Latest workouts</h2><ul>${t.recent.map(a => `<li><span class="t">${esc(a.name || sport(a.type))}<span class="m">${dayName(a.start_date_local.slice(0, 10), today)}${a.device_name ? ` · ${esc(a.device_name)}` : ''}</span></span><span class="r">${a.distance ? far(a.distance) : hours(a.moving_time || 0)}<span class="m">${[a.distance ? hours(a.moving_time || 0) : '', a.average_heartrate ? `${Math.round(a.average_heartrate)} bpm` : ''].filter(Boolean).join(' · ')}</span></span></li>`).join('')}</ul></section>`;
}

function phoneCard() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) return '';
  const apple = /iPhone|iPad/.test(navigator.userAgent), android = /Android/.test(navigator.userAgent);
  if (!apple && !android) return '';
  return `<section class="card"><details><summary>Put this on your home screen</summary><ol>${apple
    ? '<li>Tap the Share button in Safari.</li><li>Choose “Add to Home Screen”.</li><li>Open it from the new icon. You may need to sign in once more.</li>'
    : '<li>Tap the menu (three dots) in Chrome.</li><li>Choose “Add to Home screen”.</li>'}</ol></details></section>`;
}

let shown = null;
function dashboard(data, isSample) {
  shown = { data, isSample };
  const today = iso(new Date()), t = training(data, today), r = readiness(data, today);
  const empty = !t.recent.length && !r.signals.length;
  page.innerHTML = `<div class="top"><b>${isSample ? 'Your dashboard' : data.name ? `Hi, ${esc(data.name.split(' ')[0])}` : 'Your dashboard'}</b>${isSample ? '<span class="tag">Sample data</span>' : ''}</div>
    ${empty ? connect(t.hidden) : todayCard(r, today) + (t.recent.length ? weekCard(t) + recentCard(t, today) : connect(t.hidden))}
    ${isSample ? '<section class="card"><h2>Want to see yours?</h2><br><a class="btn main" href="/api/login">Sign in</a></section>' : phoneCard()}
    <div class="foot"><button data-do="unit">Show ${unit === 'mi' ? 'kilometers' : 'miles'}</button><a href="/privacy">Privacy</a>${isSample ? '<button data-do="home">Back to start</button>' : '<button data-do="logout">Sign out</button><button data-do="disconnect">Disconnect my account</button>'}</div>
    ${isSample ? '' : `<p class="credit">Data from Intervals.icu.${t.garmin ? ' Derived in part from Garmin device data.' : ''}</p>`}`;
}

async function start() {
  const params = new URLSearchParams(location.search), problem = params.get('problem');
  if (params.has('sample')) return dashboard(sample(iso(new Date())), true);
  if (problem) { history.replaceState(null, '', '/'); return welcome(problem); }
  try {
    const response = await fetch(`/api/me?today=${iso(new Date())}`);
    if (response.status === 401) return welcome(shown && !shown.isSample ? 'expired' : null);
    if (!response.ok) throw new Error(response.status);
    dashboard(await response.json(), false);
  } catch {
    page.innerHTML = `<section class="card"><h2>Your numbers didn’t load</h2><p class="quiet" style="margin:8px 0 16px">Check your connection, or try again in a few minutes.</p><button class="btn main" data-do="reload">Try again</button></section>`;
  }
}

async function leave(button, disconnect) {
  button.disabled = true;
  try {
    const response = await fetch(`/api/logout${disconnect ? '?disconnect=1' : ''}`, { method: 'POST' });
    if (!response.ok) throw new Error(response.status);
    shown = null;
    welcome();
  } catch {
    button.disabled = false;
    button.textContent = 'That didn’t work. Try again';
  }
}

const readWeek = e => { const b = e.target.closest?.('[data-week]'); if (b) document.getElementById('read').textContent = b.getAttribute('aria-label'); };
page.addEventListener('pointerover', readWeek);
page.addEventListener('focusin', readWeek);
page.addEventListener('click', e => {
  readWeek(e);
  const button = e.target.closest('[data-do]');
  const actions = {
    sample: () => { history.pushState(null, '', '/?sample'); start(); scrollTo(0, 0); },
    home: () => { history.pushState(null, '', '/'); shown = null; start(); scrollTo(0, 0); },
    reload: start,
    unit: () => { unit = unit === 'mi' ? 'km' : 'mi'; save('unit', unit); dashboard(shown.data, shown.isSample); },
    logout: () => leave(button, false),
    disconnect: () => leave(button, true),
  };
  if (button) actions[button.dataset.do]();
});
addEventListener('popstate', start);

// An installed app can stay open for days: refresh when it comes back after an hour or on a new day.
let loadedAt = Date.now(), loadedDay = iso(new Date());
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !shown || shown.isSample) return;
  if (Date.now() - loadedAt > 36e5 || iso(new Date()) !== loadedDay) { loadedAt = Date.now(); loadedDay = iso(new Date()); start(); }
});
start();
