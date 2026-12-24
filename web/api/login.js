import { createHash, randomBytes } from 'node:crypto';
import { authorizeUrl } from '../lib/intervals.js';
import { configured, cookie, seal } from '../lib/session.js';

export function GET(request) {
  if (!configured()) return new Response(null, { status: 302, headers: { Location: '/?problem=setup' } });
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const redirectUri = new URL('/api/callback', request.url).href;
  return new Response(null, {
    status: 302,
    headers: {
      Location: authorizeUrl({ redirectUri, state, challenge }),
      'Set-Cookie': cookie(request, 'login', seal('login', { state, verifier }, 900), 900),
      'Cache-Control': 'no-store',
    },
  });
}
