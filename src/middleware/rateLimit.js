import { HttpError } from '../errors.js';

// Bellek içi kayan pencere: her anahtar için son isteklerin zamanını tutar.
// Varsayılan anahtar IP'dir; giriş yapmış kullanıcıya göre sınırlamak için key fonksiyonu verilebilir.
// Tek sunuculu kurulum için yeterli; birden çok sunucuda Redis gibi ortak bir depo gerekir.
export function rateLimit({ max, windowMs, message = 'Çok fazla istek gönderdin. Biraz sonra tekrar dene.', key = (req) => req.ip || 'unknown' }) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, list] of hits) {
      const fresh = list.filter((t) => now - t < windowMs);
      if (fresh.length) hits.set(k, fresh);
      else hits.delete(k);
    }
  }, windowMs);
  sweep.unref();

  return (req, res, next) => {
    const now = Date.now();
    const k = key(req);
    const list = (hits.get(k) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) {
      res.set('Retry-After', String(Math.ceil((windowMs - (now - list[0])) / 1000)));
      return next(new HttpError(429, 'RATE_LIMITED', message));
    }
    list.push(now);
    hits.set(k, list);
    next();
  };
}

export const byUserOrIp = (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`);
