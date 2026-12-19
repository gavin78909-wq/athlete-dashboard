// One-time: creates tools/lock.json from a passcode file. The passcode itself is never stored.
// Usage: node tools/make_lock.js <passcode-file>
const fs = require('fs'), crypto = require('crypto');
const pass = fs.readFileSync(process.argv[2], 'utf8').trim().toLowerCase();
const {publicKey, privateKey} = crypto.generateKeyPairSync('rsa', {modulusLength: 3072});
const ITER = 600000, salt = crypto.randomBytes(16), wiv = crypto.randomBytes(12);
const kek = crypto.pbkdf2Sync(pass, salt, ITER, 32, 'sha256');
const c = crypto.createCipheriv('aes-256-gcm', kek, wiv);
const pk = privateKey.export({type: 'pkcs8', format: 'der'});
const wpriv = Buffer.concat([c.update(pk), c.final(), c.getAuthTag()]);
fs.writeFileSync(__dirname + '/lock.json', JSON.stringify({v: 2, iter: ITER, salt: salt.toString('base64'), wiv: wiv.toString('base64'), wpriv: wpriv.toString('base64'),
  pub: publicKey.export({type: 'spki', format: 'pem'})}, null, 1));
console.log('lock.json written');
