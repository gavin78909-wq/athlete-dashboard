// Runs the site locally at http://localhost:3000. With no Intervals.icu keys set, it signs in
// to a stand-in that serves the sample athlete, so the whole flow can be tried offline.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sample } from './public/sample.js';
import { iso } from './public/summary.js';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const root = fileURLToPath(new URL('./public/', import.meta.url));

function standIn(url) {
  if (url.pathname === '/oauth/authorize') {
    const back = new URL(url.searchParams.get('redirect_uri'));
    back.search = new URLSearchParams({ code: 'dev', state: url.searchParams.get('state') });
    return Response.redirect(back, 302);
  }
  const data = sample(iso(new Date()));
  if (url.pathname === '/api/oauth/token') return Response.json({ access_token: 'dev', athlete: { id: 'i1', name: 'Sam Sample' } });
  if (url.pathname.endsWith('/activities')) return Response.json(data.activities);
  if (url.pathname.endsWith('/wellness')) return Response.json(data.wellness);
  if (url.pathname.endsWith('/disconnect-app')) return Response.json({});
  return null;
}

export async function start(port = 3000) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${server.address().port}`);
    let response;
    const api = url.pathname.match(/^\/api\/(login|callback|me|logout)$/);
    if (api) {
      const handler = (await import(`./api/${api[1]}.js`))[req.method];
      response = handler ? await handler(new Request(url, { method: req.method, headers: req.headers })) : new Response(null, { status: 405 });
    } else {
      response = process.env.INTERVALS_URL?.startsWith('http://localhost') ? standIn(url) : null;
    }
    if (!response) {
      const name = normalize(url.pathname === '/' ? '/index.html' : extname(url.pathname) ? url.pathname : `${url.pathname}.html`);
      try {
        response = new Response(await readFile(join(root, name)), { headers: { 'Content-Type': TYPES[extname(name)] || 'application/octet-stream' } });
      } catch {
        response = new Response('Not found', { status: 404 });
      }
    }
    res.statusCode = response.status;
    for (const [k, v] of response.headers) if (k !== 'set-cookie') res.setHeader(k, v);
    if (response.headers.getSetCookie().length) res.setHeader('Set-Cookie', response.headers.getSetCookie());
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise(done => server.listen(port, 'localhost', done));
  const { port: actual } = server.address();
  if (!process.env.INTERVALS_CLIENT_ID) {
    Object.assign(process.env, { INTERVALS_URL: `http://localhost:${actual}`, INTERVALS_CLIENT_ID: 'dev', INTERVALS_CLIENT_SECRET: 'dev', SESSION_SECRET: 'local development only, not secret' });
  }
  return { server, origin: `http://localhost:${actual}` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log((await start(Number(process.env.PORT) || 3000)).origin);
