import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';

const config = loadConfig();
let db;
try {
  db = await openDb(config.dbUrl, config.dbAuthToken);
} catch (err) {
  console.error(`Veritabanına bağlanılamadı (${err.code || err.name}): ${err.message}`);
  console.error('DATABASE_URL "libsql://…turso.io" biçiminde olmalı; DATABASE_AUTH_TOKEN Turso\'da oluşturduğun anahtar olmalı.');
  process.exit(1);
}
const app = createApp({ db, config });

// Bağlantı adresindeki olası gizli parametreler loglara yazılmasın
const where = config.dbUrl.startsWith('file:') ? config.dbUrl.slice(5) : config.dbUrl.split('?')[0];

if (config.adminToken && config.adminToken.length < 16) {
  console.warn('Uyarı: ADMIN_TOKEN çok kısa; en az 16 karakterlik rastgele bir değer kullan.');
}
if (process.env.NODE_ENV === 'production' && config.hashSalt === 'okumadan-once') {
  console.warn('Uyarı: HASH_SALT varsayılan değerde; yayında rastgele bir değer ver.');
}

const server = app.listen(config.port, () => {
  console.log(`Okumadan Önce çalışıyor: http://localhost:${config.port}`);
  console.log(`Veritabanı: ${where}${config.adminToken ? '' : ' (ADMIN_TOKEN tanımlı değil; moderasyon kapalı)'}`);
});

function shutdown(signal) {
  console.log(`${signal} alındı, sunucu kapatılıyor…`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
