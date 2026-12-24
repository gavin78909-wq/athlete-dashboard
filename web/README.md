# The website

One page that answers "train hard today, or take it easy?" People sign in with Intervals.icu (free), which reads
Garmin, COROS, Polar, Suunto, Oura and WHOOP. There is no database: the sign-in is an encrypted cookie on the
person's own device, and their numbers are fetched each time they open the page.

- `public/`: the page. `summary.js` holds every rule behind the verdict, `sample.js` the made-up sample athlete.
- `api/`: sign in, sign out and fetch (Vercel functions). `lib/`: the cookie and the Intervals.icu calls.
- `npm run dev`: runs it at http://localhost:3000 against a stand-in, no keys needed. `npm test`: the tests.

## Put it online (once)

1. **Vercel:** import this repository, set **Root Directory** to `web`, pick a short project name, deploy.
   The sample works right away.
2. **Intervals.icu:** sign in and fill in https://intervals.icu/oauth/apply. The redirect URL is
   `https://<your address>/api/callback`. Sign-in works once they approve the app.
3. **Vercel → Settings → Environment Variables:** add `INTERVALS_CLIENT_ID`, `INTERVALS_CLIENT_SECRET` and
   `SESSION_SECRET` (any random 32 characters or more), then redeploy. Never put these in a file or a chat.

Changing `SESSION_SECRET` signs everyone out.

## Why not Garmin directly

Garmin's personal key is for one person's own data, so it can't power a site for other people. That needs approval
through Garmin's business developer program.
