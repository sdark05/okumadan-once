import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './errors.js';

// Şifreler scrypt ile özetlenir (Node'un yerleşik crypto modülü; ek paket yok).
const scrypt = promisify(crypto.scrypt);
const N = 16384, R = 8, P = 1, KEYLEN = 64;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, key] = parts;
  const expected = Buffer.from(key, 'base64url');
  const got = await scrypt(password, Buffer.from(salt, 'base64url'), expected.length, { N: +n, r: +r, p: +p });
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

// Olmayan kullanıcı adıyla denemede de aynı süre harcansın diye sahte bir özet ile karşılaştırılır.
let dummy;
export async function dummyVerify(password) {
  dummy ??= await hashPassword('okumadan-once-dummy');
  await verifyPassword(password, dummy);
  return false;
}

// Oturumlar: rastgele anahtar çerezde, SHA-256 özeti veritabanında durur.
export const COOKIE = 'sid';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      out[k] = part.slice(i + 1).trim();
    }
  }
  return out;
}

export async function startSession(req, res, repo, config, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await repo.createSession(sha256(token), userId, new Date(Date.now() + MAX_AGE_MS).toISOString());
  const secure = config.cookieSecure === 'true' || (config.cookieSecure !== 'false' && req.secure);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure, maxAge: MAX_AGE_MS, path: '/' });
}

export async function endSession(req, res, repo) {
  const token = parseCookies(req.get('Cookie'))[COOKIE];
  if (token) await repo.deleteSession(sha256(token));
  res.clearCookie(COOKIE, { path: '/' });
}

// Her API isteğinde çerezdeki oturumu çözer; giriş yoksa req.user null olur.
export function loadUser(repo) {
  return async (req, res, next) => {
    const token = parseCookies(req.get('Cookie'))[COOKIE];
    req.user = token ? await repo.sessionUser(sha256(token)) : null;
    next();
  };
}

export function requireUser(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'AUTH_REQUIRED', 'Bu işlem için giriş yapmalısın.'));
  next();
}
