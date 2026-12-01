// Uygulama ayarları ortam değişkenlerinden okunur (.env dosyası npm start ile otomatik yüklenir).
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d);
const MIN = 60 * 1000;

export function loadConfig(env = process.env) {
  return {
    port: num(env.PORT, 3000),
    // Turso (libsql://…) ya da yerel dosya (file:…). Boşsa DB_PATH'teki yerel SQLite dosyası kullanılır.
    dbUrl: env.DATABASE_URL || `file:${env.DB_PATH || 'data/okumadan.db'}`,
    dbAuthToken: env.DATABASE_AUTH_TOKEN || '',
    adminToken: env.ADMIN_TOKEN || '',
    corsOrigins: list(env.CORS_ORIGINS),
    trustProxy: env.TRUST_PROXY || '',
    logLevel: env.LOG_LEVEL || 'info',
    hashSalt: env.HASH_SALT || 'okumadan-once',
    // manual: okurların eklediği kitaplar yönetici onayından sonra yayına girer; auto: hemen yayına girer
    bookApproval: env.BOOK_APPROVAL === 'auto' ? 'auto' : 'manual',
    // auto: HTTPS üzerinden gelen isteklerde oturum çerezi Secure olarak işaretlenir
    cookieSecure: env.COOKIE_SECURE || 'auto',
    limits: {
      reviews: { max: num(env.REVIEW_LIMIT, 5), windowMs: 10 * MIN },
      votes: { max: num(env.VOTE_LIMIT, 30), windowMs: 10 * MIN },
      auth: { max: num(env.AUTH_LIMIT, 10), windowMs: 10 * MIN },
      books: { max: num(env.BOOK_LIMIT, 5), windowMs: 60 * MIN },
      recs: { max: num(env.REC_LIMIT, 20), windowMs: 10 * MIN },
      shelf: { max: num(env.SHELF_LIMIT, 300), windowMs: 10 * MIN },
      signups: { max: num(env.SIGNUP_LIMIT, 50), windowMs: 60 * MIN },
      admin: { max: num(env.ADMIN_LIMIT, 200), windowMs: 10 * MIN },
    },
  };
}
