import { exchangeCode } from '../lib/intervals.js';
import { SESSION, SESSION_AGE, configured, cookie, readCookie, seal, unseal } from '../lib/session.js';

export async function GET(request) {
  const url = new URL(request.url);
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', cookie(request, 'login', '', 0));
  const go = to => { headers.set('Location', to); return new Response(null, { status: 302, headers }); };

  if (!configured()) return go('/?problem=setup');
  if (url.searchParams.get('error')) return go('/?problem=cancelled');
  const login = unseal('login', readCookie(request, 'login') || '');
  const code = url.searchParams.get('code');
  if (!login || !code || url.searchParams.get('state') !== login.state) return go('/?problem=login');
  try {
    const session = await exchangeCode({ code, redirectUri: url.origin + url.pathname, verifier: login.verifier });
    headers.append('Set-Cookie', cookie(request, SESSION, seal(SESSION, session, SESSION_AGE), SESSION_AGE));
    return go('/');
  } catch (error) {
    console.error(error.message);
    return go('/?problem=login');
  }
}
