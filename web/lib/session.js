// Sign-ins live in an encrypted cookie on the person's own browser. There is no database.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const key = () => createHash('sha256').update(process.env.SESSION_SECRET).digest();

export const configured = () =>
  Boolean(process.env.INTERVALS_CLIENT_ID && process.env.INTERVALS_CLIENT_SECRET && (process.env.SESSION_SECRET || '').length >= 32);

// `purpose` stops one kind of cookie from being replayed as another.
export function seal(purpose, value, maxAgeSeconds) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(purpose));
  const body = JSON.stringify({ value, expires: Date.now() + maxAgeSeconds * 1000 });
  return Buffer.concat([iv, cipher.update(body, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}

export function unseal(purpose, sealed) {
  try {
    const raw = Buffer.from(sealed, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAAD(Buffer.from(purpose));
    decipher.setAuthTag(raw.subarray(-16));
    const body = JSON.parse(Buffer.concat([decipher.update(raw.subarray(12, -16)), decipher.final()]).toString('utf8'));
    return body.expires > Date.now() ? body.value : null;
  } catch {
    return null;
  }
}

export function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function cookie(request, name, value, maxAgeSeconds) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export const SESSION = 'session';
export const SESSION_AGE = 180 * 24 * 3600;
export const readSession = request => {
  const sealed = configured() && readCookie(request, SESSION);
  return sealed ? unseal(SESSION, sealed) : null;
};
