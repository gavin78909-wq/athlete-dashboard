// Builds the passcode-locked index.html. Needs no passcode: each build encrypts DATA with a fresh AES key,
// and that key with the public key in lock.json. The browser unlocks the private key with your passcode.
// Usage: node tools/build_site.js <template.html> <data.json> <out index.html>
const fs = require('fs'), crypto = require('crypto');
const [tpl, dataf, out] = process.argv.slice(2);
const L = JSON.parse(fs.readFileSync(__dirname + '/lock.json', 'utf8'));
let t = fs.readFileSync(tpl, 'utf8');
const data = fs.readFileSync(dataf, 'utf8');
{ let title; try { title = JSON.parse(data).cfg.title; } catch (e) {}
  if (title) t = t.replace('<title>Training dashboard</title>', () => `<title>${title.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]))}</title>`); }
const k = crypto.randomBytes(32), iv = crypto.randomBytes(12);
const ci = crypto.createCipheriv('aes-256-gcm', k, iv);
const ct = Buffer.concat([ci.update(data, 'utf8'), ci.final(), ci.getAuthTag()]);
const ek = crypto.publicEncrypt({key: L.pub, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256'}, k);
const LOCK = {iter: L.iter, salt: L.salt, wiv: L.wiv, wpriv: L.wpriv, ek: ek.toString('base64'), iv: iv.toString('base64'), ct: ct.toString('base64')};
const a = '<script>\n{\nconst DATA = /*DATA*/null;', b = '});\n}\n</script>';
if (!t.includes(a) || !t.includes(b)) throw new Error('template markers missing');
t = t.replace(a, '<script>\nwindow.__start = () => {\nconst DATA = window.__DATA;').replace(b, '});\n};\n</script>');
t = t.replace('<div class="app">', '<div class="app" id="app" hidden>');
const gate = `
<style>
.lock{position:relative;z-index:2;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px max(16px,env(safe-area-inset-left,0px))}
.lock form{width:min(100%,380px);background:var(--card);border:1px solid var(--cb);border-radius:var(--rad);-webkit-backdrop-filter:var(--blur);backdrop-filter:var(--blur);box-shadow:var(--sh);padding:30px 24px;animation:rise .6s cubic-bezier(.2,.7,.2,1) backwards}
:root[data-style=editorial] .lock form{background:#fff;border-radius:4px;padding:30px 24px}
.lock h1{font-size:34px;margin:0 0 6px}.lock p{color:var(--mut);font-size:15px;margin:0 0 18px}
.lock input{width:100%;height:46px;border-radius:23px;border:1px solid var(--cb);background:var(--soft);color:var(--ink);font:500 16px Manrope,sans-serif;padding:0 18px}
.lock input:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.lock button{margin-top:12px;width:100%;height:44px;border-radius:22px;border:0;background:var(--btn);color:var(--btnink);font:600 16px Manrope,sans-serif;cursor:pointer;text-align:center;transition:transform .15s}
.lock button:active{transform:scale(.97)}
.lock label{display:flex;gap:10px;align-items:center;margin-top:14px;font-size:15px;color:var(--mut);min-height:44px}
.lock label input{width:20px;height:20px;accent-color:var(--acc)}
.lock .err{color:var(--bad);font-size:15px;min-height:22px;margin:10px 0 0}
</style>
<div class="lock" id="lock"><form id="lockf">
 <h1>Training</h1><p>Enter your passcode to open the dashboard.</p>
 <input id="pc" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" aria-label="Passcode" required>
 <label><input type="checkbox" id="rem" checked>Remember on this device</label>
 <button type="submit" id="go">Open</button>
 <p class="err" id="err" role="alert"></p>
</form></div>
<script>
{
const LOCK = ${JSON.stringify(LOCK)};
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const K = 'dash-key-v2', S = crypto.subtle;
async function open(kek) {
  const pk = await S.decrypt({name: 'AES-GCM', iv: b64(LOCK.wiv)}, kek, b64(LOCK.wpriv));
  const priv = await S.importKey('pkcs8', pk, {name: 'RSA-OAEP', hash: 'SHA-256'}, false, ['decrypt']);
  const k = await S.importKey('raw', await S.decrypt({name: 'RSA-OAEP'}, priv, b64(LOCK.ek)), 'AES-GCM', false, ['decrypt']);
  const pt = await S.decrypt({name: 'AES-GCM', iv: b64(LOCK.iv)}, k, b64(LOCK.ct));
  window.__DATA = JSON.parse(new TextDecoder().decode(pt));
  document.getElementById('lock').remove(); document.getElementById('app').hidden = false; window.__start();
}
async function derive(pass) {
  const base = await S.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return S.deriveKey({name: 'PBKDF2', salt: b64(LOCK.salt), iterations: LOCK.iter, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, true, ['decrypt']);
}
const f = document.getElementById('lockf'), err = document.getElementById('err'), go = document.getElementById('go');
f.addEventListener('submit', async e => {
  e.preventDefault(); err.textContent = ''; go.disabled = true; go.textContent = 'Opening…';
  try {
    const rem = document.getElementById('rem').checked;
    const kek = await derive(document.getElementById('pc').value.trim().toLowerCase());
    await open(kek);
    if (rem) { try { const raw = new Uint8Array(await S.exportKey('raw', kek)); localStorage.setItem(K, JSON.stringify({salt: LOCK.salt, k: btoa(String.fromCharCode(...raw))})); } catch (x) {} }
  } catch (x) { err.textContent = 'That passcode didn’t work.'; go.disabled = false; go.textContent = 'Open'; }
});
const boot = async () => {
  try { const s = JSON.parse(localStorage.getItem(K) || 'null');
    if (s && s.salt === LOCK.salt) { await open(await S.importKey('raw', b64(s.k), 'AES-GCM', false, ['decrypt'])); return; } } catch (x) {}
  document.getElementById('pc').focus();
};
document.readyState === 'loading' ? addEventListener('DOMContentLoaded', boot) : boot();
}
</script>`;
const i = t.indexOf('</style>') + 8;
const head = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<meta name="robots" content="noindex,nofollow">\n<meta name="theme-color" content="#0b0e13">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Training">\n';
fs.writeFileSync(out, head + t.slice(0, i) + '\n</head>\n<body>\n' + gate + t.slice(i) + '\n</body>\n</html>\n');
console.log('built', out);
