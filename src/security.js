import crypto from 'node:crypto';

// IP adresleri veritabanına açık yazılmaz; tuzlu SHA-256 özeti saklanır.
export const hashWith = (salt) => (value) =>
  crypto.createHash('sha256').update(`${salt}:${value}`).digest('hex');

// Yorumu yazan kişiye verilen silme anahtarı; veritabanında yalnızca özeti durur.
export const newToken = () => crypto.randomBytes(24).toString('base64url');

export function sameHash(a, b) {
  const x = Buffer.from(String(a), 'hex');
  const y = Buffer.from(String(b), 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
