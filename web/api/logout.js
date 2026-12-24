import { revoke } from '../lib/intervals.js';
import { SESSION, cookie, readSession } from '../lib/session.js';

// POST /api/logout signs out this browser. With ?disconnect=1 it also ends this site's access to the account.
export async function POST(request) {
  const url = new URL(request.url);
  if (request.headers.get('origin') !== url.origin) return Response.json({ error: 'forbidden' }, { status: 403 });
  const session = readSession(request);
  if (session && url.searchParams.get('disconnect') === '1') {
    try {
      await revoke(session.token);
    } catch (error) {
      console.error(error.message);
      return Response.json({ error: 'source_down' }, { status: 502 });
    }
  }
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': cookie(request, SESSION, '', 0), 'Cache-Control': 'no-store' } });
}
