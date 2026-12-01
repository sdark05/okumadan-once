import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';

// Her migration bir kez çalışır; uygulananlar schema_migrations tablosunda tutulur.
const MIGRATIONS = [
  `CREATE TABLE reviews (
     id                INTEGER PRIMARY KEY AUTOINCREMENT,
     book_id           TEXT    NOT NULL,
     name              TEXT    NOT NULL DEFAULT '',
     rating            INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
     body              TEXT    NOT NULL CHECK (length(body) BETWEEN 3 AND 1200),
     spoiler           INTEGER NOT NULL DEFAULT 0 CHECK (spoiler IN (0, 1)),
     status            TEXT    NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
     delete_token_hash TEXT    NOT NULL,
     ip_hash           TEXT    NOT NULL,
     created_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
   );
   CREATE INDEX idx_reviews_book ON reviews (book_id, status, created_at DESC);

   CREATE TABLE review_votes (
     review_id  INTEGER NOT NULL REFERENCES reviews (id) ON DELETE CASCADE,
     voter_hash TEXT    NOT NULL,
     created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
     PRIMARY KEY (review_id, voter_hash)
   );`,

  // 2: üyelik, okurların eklediği kitaplar ve tavsiye notları
  `CREATE TABLE users (
     id            INTEGER PRIMARY KEY AUTOINCREMENT,
     username      TEXT    NOT NULL UNIQUE COLLATE NOCASE CHECK (length(username) BETWEEN 3 AND 24),
     display_name  TEXT    NOT NULL CHECK (length(display_name) BETWEEN 1 AND 40),
     password_hash TEXT    NOT NULL,
     created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
   );

   CREATE TABLE sessions (
     token_hash TEXT    PRIMARY KEY,
     user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     expires_at TEXT    NOT NULL,
     created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
   );
   CREATE INDEX idx_sessions_user ON sessions (user_id);

   CREATE TABLE books (
     id         TEXT    PRIMARY KEY,
     title      TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
     author     TEXT    NOT NULL CHECK (length(author) BETWEEN 1 AND 80),
     year       INTEGER,
     pages      INTEGER NOT NULL CHECK (pages BETWEEN 1 AND 5000),
     genre      TEXT    NOT NULL,
     summary    TEXT    NOT NULL CHECK (length(summary) BETWEEN 20 AND 800),
     cover_id   INTEGER,
     norm_key   TEXT    NOT NULL UNIQUE,
     status     TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
     added_by   INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
   );
   CREATE INDEX idx_books_status ON books (status, created_at DESC);

   CREATE TABLE recommendations (
     id         INTEGER PRIMARY KEY AUTOINCREMENT,
     book_id    TEXT    NOT NULL,
     user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     note       TEXT    NOT NULL CHECK (length(note) BETWEEN 10 AND 500),
     created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
     updated_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
     UNIQUE (book_id, user_id)
   );
   CREATE INDEX idx_recs_book ON recommendations (book_id, created_at DESC);

   ALTER TABLE reviews ADD COLUMN user_id INTEGER REFERENCES users (id) ON DELETE SET NULL;
   CREATE INDEX idx_reviews_user ON reviews (user_id);`,

  // 3: üyenin rafı (okuyacakları, okudukları, puanları, sayfa ilerlemesi) ve okuma hızı ayarı
  `CREATE TABLE shelf_items (
     user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     book_id     TEXT    NOT NULL,
     status      TEXT    NOT NULL CHECK (status IN ('want', 'reading', 'done')),
     rating      INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
     page        INTEGER NOT NULL DEFAULT 0 CHECK (page BETWEEN 0 AND 5000),
     finished_at TEXT,
     updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
     PRIMARY KEY (user_id, book_id)
   );

   CREATE TABLE user_settings (
     user_id        INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
     pages_per_day  INTEGER NOT NULL DEFAULT 30 CHECK (pages_per_day BETWEEN 1 AND 500),
     pages_per_hour INTEGER NOT NULL DEFAULT 40 CHECK (pages_per_hour BETWEEN 5 AND 200)
   );`,
];

// Yerelde "file:data/okumadan.db", testlerde ":memory:", yayında Turso adresi (libsql://...) kullanılır.
export async function openDb(url = ':memory:', authToken = '') {
  if (url.startsWith('file:')) fs.mkdirSync(path.dirname(path.resolve(url.slice(5))), { recursive: true });
  const db = createClient({ url, authToken: authToken || undefined });
  await migrate(db);
  return db;
}

const statements = (sql) => sql.split(';').map((s) => s.trim()).filter(Boolean);

async function migrate(db) {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))"
  );
  let current = Number((await db.execute('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations')).rows[0].v);
  if (current === 0) {
    // Önceki sürümler şema sürümünü PRAGMA user_version'da tutuyordu; o veritabanları kaldığı yerden devam eder.
    try {
      current = Number((await db.execute('PRAGMA user_version')).rows[0].user_version) || 0;
    } catch {
      current = 0;
    }
    if (current > 0) {
      await db.batch(
        Array.from({ length: current }, (_, i) => ({ sql: 'INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)', args: [i + 1] })),
        'write'
      );
    }
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    // Her migration tek bir atomik toplu işlemle uygulanır.
    await db.batch([...statements(MIGRATIONS[v]), { sql: 'INSERT INTO schema_migrations (version) VALUES (?)', args: [v + 1] }], 'write');
  }
}
