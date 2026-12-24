// The Intervals.icu API: https://forum.intervals.icu/t/intervals-icu-oauth-support/2759
const base = () => process.env.INTERVALS_URL || 'https://intervals.icu';
const TIMEOUT = 15000;

export class SignedOut extends Error {}

export function authorizeUrl({ redirectUri, state, challenge }) {
  const url = new URL('/oauth/authorize', base());
  url.search = new URLSearchParams({
    client_id: process.env.INTERVALS_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: 'ACTIVITY:READ,WELLNESS:READ',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return url.href;
}

export async function exchangeCode({ code, redirectUri, verifier }) {
  const response = await fetch(new URL('/api/oauth/token', base()), {
    method: 'POST',
    body: new URLSearchParams({
      client_id: process.env.INTERVALS_CLIENT_ID,
      client_secret: process.env.INTERVALS_CLIENT_SECRET,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!response.ok) throw new Error(`Token exchange failed: ${response.status}`);
  const body = await response.json();
  if (!body.access_token) throw new Error('Token exchange returned no token');
  return { token: body.access_token, name: body.athlete?.name || '' };
}

async function list(token, what, oldest, newest) {
  const url = new URL(`/api/v1/athlete/0/${what}`, base());
  url.search = new URLSearchParams({ oldest, newest });
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT) });
  if (response.status === 401 || response.status === 403) throw new SignedOut();
  if (!response.ok) throw new Error(`${what} failed: ${response.status}`);
  return response.json();
}

// Pass on only the fields the page shows.
const pick = (row, fields) => Object.fromEntries(fields.map(f => [f, row[f] ?? null]));
const ACTIVITY = ['id', 'start_date_local', 'type', 'name', 'distance', 'moving_time', 'average_heartrate', 'device_name', 'source'];
const WELLNESS = ['id', 'sleepSecs', 'hrv', 'restingHR', 'ctl', 'atl'];

export async function training(token, oldest, newest) {
  const [activities, wellness] = await Promise.all([
    list(token, 'activities', oldest, `${newest}T23:59:59`),
    list(token, 'wellness', oldest, newest),
  ]);
  return { activities: activities.map(a => pick(a, ACTIVITY)), wellness: wellness.map(w => pick(w, WELLNESS)) };
}

export async function revoke(token) {
  const response = await fetch(new URL('/api/v1/disconnect-app', base()), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  // An already revoked token is as good as a revoked one.
  if (!response.ok && response.status !== 401 && response.status !== 403) throw new Error(`Disconnect failed: ${response.status}`);
}
