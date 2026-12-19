// Builds an unlocked page (for a private Claude artifact or a local file): template + data, no passcode.
// Usage: node tools/build_plain.js tools/template.html data.json out.html
const fs = require('fs');
const [tpl, data, out] = process.argv.slice(2);
const t = fs.readFileSync(tpl, 'utf8'), d = fs.readFileSync(data, 'utf8');
if (!t.includes('/*DATA*/null')) throw new Error('template is missing the /*DATA*/null marker');
let title; try { title = JSON.parse(d).cfg.title; } catch (e) {}
const esc = s => s.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
fs.writeFileSync(out, t.replace('<title>Training dashboard</title>', () => `<title>${esc(title || 'Training dashboard')}</title>`).replace('/*DATA*/null', () => d.replace(/<\//g, '<\\/')));
console.log('built', out);
