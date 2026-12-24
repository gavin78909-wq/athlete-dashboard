import { SignedOut, training } from '../lib/intervals.js';
import { SESSION, cookie, readSession } from '../lib/session.js';

const DAY = 864e5;
const reply = (status, body, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

export async function GET(request) {
  const session = readSession(request);
  if (!session) return reply(401, { error: 'signed_out' });
  // The browser says what day it is where the person is; it can only be a day off from the server.
  const today = new URL(request.url).searchParams.get('today') || '';
  const at = /^\d{4}-\d{2}-\d{2}$/.test(today) ? Date.parse(today) : NaN;
  if (!(Math.abs(at - Date.now()) < 2 * DAY)) return reply(400, { error: 'bad_date' });
  try {
    const oldest = new Date(at - 55 * DAY).toISOString().slice(0, 10);
    return reply(200, { name: session.name, ...(await training(session.token, oldest, today)) });
  } catch (error) {
    if (error instanceof SignedOut) return reply(401, { error: 'signed_out' }, { 'Set-Cookie': cookie(request, SESSION, '', 0) });
    console.error(error.message);
    return reply(502, { error: 'source_down' });
  }
}
