// Builds an unlocked page (for a private Claude artifact or a local file): template + data, no passcode.
// Usage: node tools/build_plain.js tools/template.html data.json out.html
const fs = require('fs');
const [tpl, data, out] = process.argv.slice(2);
const t = fs.readFileSync(tpl, 'utf8'), d = fs.readFileSync(data, 'utf8');
if (!t.includes('/*DATA*/null')) throw new Error('template is missing the /*DATA*/null marker');
let title; try { title = JSON.parse(d).cfg.title; } catch (e) {}
const esc = s => s.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
// Without the charset line a browser opening the file from disk shows broken dashes and dots.
const head = '<!doctype html>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n';
fs.writeFileSync(out, head + t.replace('<title>Training dashboard</title>', () => `<title>${esc(title || 'Training dashboard')}</title>`).replace('/*DATA*/null', () => d.replace(/<\//g, '<\\/')));
console.log('built', out);
