import crypto from 'node:crypto';
import fs from 'node:fs';
import { HttpError } from '../errors.js';

// Sayfadaki satır içi <script>'in SHA-256 özeti: CSP yalnızca bu betiğe izin verir, araya sokulmuş başka betik çalışmaz.
// Dosya değişirse (geliştirirken) özet yeniden hesaplanır.
function inlineScriptHashes(file) {
  let cache = { mtime: -1, hashes: [] };
  return () => {
    try {
      const { mtimeMs } = fs.statSync(file);
      if (mtimeMs !== cache.mtime) {
        const html = fs.readFileSync(file, 'utf8');
        const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
          (m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`
        );
        cache = { mtime: mtimeMs, hashes };
      }
    } catch {
      cache = { mtime: -1, hashes: [] };
    }
    return cache.hashes;
  };
}

// Güvenlik başlıkları (site ile API aynı sunucudan çıktığı için ikisine de uygulanır).
export function securityHeaders({ indexFile } = {}) {
  const hashes = indexFile ? inlineScriptHashes(indexFile) : () => [];
  return (req, res, next) => {
    const csp = [
      "default-src 'self'",
      `script-src 'self' ${hashes().join(' ')}`.trim(),
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      // Kapaklar Open Library'den gelir ve archive.org sunucularına yönlenebilir
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https:",
      "manifest-src 'self'",
      "worker-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self'",
    ].join('; ');
    res.set({
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'SAMEORIGIN',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  };
}

// CORS: yalnızca CORS_ORIGINS içinde listelenen adreslere izin verir ("*" herkese açar, ama çerez göndermez).
// Liste boşsa CORS başlığı eklenmez; site ile API aynı adresteyken buna gerek yoktur.
export function cors(origins) {
  const all = origins.includes('*');
  return (req, res, next) => {
    const origin = req.get('Origin');
    if (origin && (all || origins.includes(origin))) {
      res.set({
        'Access-Control-Allow-Origin': all ? '*' : origin,
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Delete-Token',
        'Access-Control-Max-Age': '600',
      });
      if (!all) {
        res.set('Access-Control-Allow-Credentials', 'true');
        res.vary('Origin');
      }
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  };
}

// Çerezle oturum açan kullanıcı adına başka bir siteden değişiklik isteği gönderilmesini engeller.
// Origin başlığı varsa ya sitenin kendi adresi ya da CORS_ORIGINS listesinde olmalı.
export function originCheck(origins) {
  const all = origins.includes('*');
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('Origin');
    if (!origin) return next();
    const self = `${req.protocol}://${req.get('host')}`;
    if (origin === self || origins.includes(origin) || (all && !req.get('Cookie'))) return next();
    next(new HttpError(403, 'BAD_ORIGIN', 'Bu istek izin verilmeyen bir adresten geldi.'));
  };
}

// Yönetici uçları için "Authorization: Bearer <ADMIN_TOKEN>" kontrolü.
export function adminAuth(token) {
  const expected = Buffer.from(token || '');
  return (req, res, next) => {
    if (!token) return next(new HttpError(503, 'ADMIN_DISABLED', 'Yönetici anahtarı (ADMIN_TOKEN) tanımlı değil.'));
    const given = Buffer.from((req.get('Authorization') || '').replace(/^Bearer\s+/i, ''));
    const ok = given.length === expected.length && crypto.timingSafeEqual(given, expected);
    if (!ok) return next(new HttpError(401, 'UNAUTHORIZED', 'Yönetici anahtarı geçersiz.'));
    next();
  };
}
