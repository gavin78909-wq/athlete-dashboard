import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { GET as callback } from '../api/callback.js';
import { GET as login } from '../api/login.js';
import { POST as logout } from '../api/logout.js';
import { GET as me } from '../api/me.js';
import { iso } from '../public/summary.js';

const SITE = 'https://dash.example';
const realFetch = globalThis.fetch;
const today = iso(new Date());
let calls, answer;

beforeEach(() => {
  Object.assign(process.env, { INTERVALS_CLIENT_ID: '7', INTERVALS_CLIENT_SECRET: 'client-secret', SESSION_SECRET: 'x'.repeat(40) });
  calls = [];
  answer = url => url.pathname.endsWith('/token') ? Response.json({ access_token: 'tok-123', athlete: { name: 'Sam' } })
    : url.pathname.endsWith('/activities') ? Response.json([{ id: 'a', type: 'Run', name: 'Easy', start_date_local: `${today}T07:00:00`, private_note: 'keep out' }])
    : Response.json([{ id: today, hrv: 60, comments: 'keep out' }]);
  globalThis.fetch = async (url, init = {}) => { calls.push({ url: new URL(url), init }); return answer(new URL(url)); };
});
afterEach(() => { globalThis.fetch = realFetch; });

const jar = response => response.headers.getSetCookie().filter(c => !c.includes('Max-Age=0')).map(c => c.split(';')[0]).join('; ');
const get = (path, cookie = '') => new Request(SITE + path, { headers: { cookie } });
async function signIn() {
  const first = login(get('/api/login'));
  const state = new URL(first.headers.get('location')).searchParams.get('state');
  return callback(get(`/api/callback?code=abc&state=${state}`, jar(first)));
}

test('signs in, then shows only the fields the page needs', async () => {
  const done = await signIn();
  assert.equal(done.headers.get('location'), '/');
  const sent = calls[0].init.body;
  assert.equal(sent.get('redirect_uri'), `${SITE}/api/callback`);
  assert.ok(sent.get('code_verifier'));
  const response = await me(get(`/api/me?today=${today}`, jar(done)));
  const text = await response.text();
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(text).name, 'Sam');
  assert.ok(!text.includes('keep out') && !text.includes('tok-123'));
  assert.equal(calls[1].init.headers.Authorization, 'Bearer tok-123');
});

test('the session cookie is encrypted and closed to scripts', async () => {
  const cookie = (await signIn()).headers.getSetCookie().find(c => c.startsWith('session='));
  assert.match(cookie, /HttpOnly; SameSite=Lax/);
  assert.match(cookie, /Secure/);
  assert.ok(!Buffer.from(cookie.split(/[=;]/)[1], 'base64url').toString().includes('tok-123'));
});

test('refuses a callback with the wrong state or no login cookie', async () => {
  const first = login(get('/api/login'));
  for (const request of [get('/api/callback?code=abc&state=wrong', jar(first)), get('/api/callback?code=abc&state=x')]) {
    const response = await callback(request);
    assert.equal(response.headers.get('location'), '/?problem=login');
  }
  assert.equal(calls.length, 0);
});

test('a login cookie or a changed cookie is not a session', async () => {
  const loginValue = jar(login(get('/api/login'))).slice('login='.length);
  const session = jar(await signIn());
  const middle = Math.floor(session.length / 2);
  const changed = session.slice(0, middle) + (session[middle] === 'A' ? 'B' : 'A') + session.slice(middle + 1);
  for (const cookie of ['', `session=${loginValue}`, changed]) assert.equal((await me(get(`/api/me?today=${today}`, cookie))).status, 401);
});

test('signs out when Intervals.icu no longer accepts the token, but not when it is down', async () => {
  const session = jar(await signIn());
  answer = () => new Response(null, { status: 401 });
  const gone = await me(get(`/api/me?today=${today}`, session));
  assert.equal(gone.status, 401);
  assert.match(gone.headers.get('set-cookie'), /Max-Age=0/);
  answer = () => new Response(null, { status: 500 });
  const down = await me(get(`/api/me?today=${today}`, session));
  assert.equal(down.status, 502);
  assert.equal(down.headers.get('set-cookie'), null);
});

test('rejects dates that are not about today', async () => {
  const session = jar(await signIn());
  for (const day of ['', '2020-01-01', '2026-99-99', '../x']) assert.equal((await me(get(`/api/me?today=${encodeURIComponent(day)}`, session))).status, 400);
});

test('disconnect revokes the token; another site cannot trigger it', async () => {
  const session = jar(await signIn());
  const post = origin => logout(new Request(`${SITE}/api/logout?disconnect=1`, { method: 'POST', headers: { cookie: session, origin } }));
  calls = [];
  assert.equal((await post('https://evil.example')).status, 403);
  assert.equal(calls.length, 0);
  answer = () => Response.json({});
  const response = await post(SITE);
  assert.equal(calls[0].init.method, 'DELETE');
  assert.match(response.headers.get('set-cookie'), /session=; .*Max-Age=0/);
});

test('says so plainly when the keys are not set up yet', () => {
  delete process.env.INTERVALS_CLIENT_ID;
  assert.equal(login(get('/api/login')).headers.get('location'), '/?problem=setup');
});
