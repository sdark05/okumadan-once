// Veri erişim katmanı: SQL yalnızca burada yazılır, rotalar bu fonksiyonları kullanır.
// libSQL istemcisi hem yerel dosyada hem Turso'da aynı şekilde çalışır; tüm fonksiyonlar async'tir.
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const HELPFUL = '(SELECT COUNT(*) FROM review_votes v WHERE v.review_id = r.id)';
const RECS = '(SELECT COUNT(*) FROM recommendations x WHERE x.book_id = b.id)';
const BOOK_COLS = `b.*, u.username AS adder_username, u.display_name AS adder_name, ${RECS} AS rec_count`;
const REC_COLS = 'x.*, u.username, u.display_name';
// Hesabı silinen okurların yayındaki kitapları bu kullanıcıya devredilir. Kayıt formu tire kabul etmediği
// için bu adla kimse üye olamaz; şifre alanı geçersiz olduğu için de giriş yapılamaz.
export const GHOST = 'silinmis-okur';

const toReview = (row) =>
  row && {
    id: Number(row.id),
    bookId: row.book_id,
    userId: row.user_id == null ? null : Number(row.user_id),
    name: row.name,
    rating: Number(row.rating),
    text: row.body,
    spoiler: Number(row.spoiler) === 1,
    helpful: Number(row.helpful ?? 0),
    status: row.status,
    createdAt: row.created_at,
  };

const toUser = (row) =>
  row && { id: Number(row.id), username: row.username, displayName: row.display_name, createdAt: row.created_at };

const toBook = (row) =>
  row && {
    id: row.id,
    title: row.title,
    author: row.author,
    year: row.year == null ? null : Number(row.year),
    pages: Number(row.pages),
    genre: row.genre,
    summary: row.summary,
    coverId: row.cover_id == null ? null : Number(row.cover_id),
    status: row.status,
    addedBy: { id: Number(row.added_by), username: row.adder_username, displayName: row.adder_name },
    recommendCount: Number(row.rec_count ?? 0),
    createdAt: row.created_at,
  };

const toRec = (row) =>
  row && {
    id: Number(row.id),
    bookId: row.book_id,
    note: row.note,
    user: { id: Number(row.user_id), username: row.username, displayName: row.display_name },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

const toShelfItem = (row) =>
  row && {
    bookId: row.book_id,
    status: row.status,
    rating: Number(row.rating),
    page: Number(row.page),
    finishedAt: row.finished_at,
    updatedAt: row.updated_at,
  };

export function createRepo(db) {
  const run = (sql, args = []) => db.execute({ sql, args });
  const all = async (sql, args = []) => (await run(sql, args)).rows;
  const get = async (sql, args = []) => (await run(sql, args)).rows[0];
  const batch = (stmts) => db.batch(stmts, 'write');

  const reviewById = (id) => get(`SELECT r.*, ${HELPFUL} AS helpful FROM reviews r WHERE r.id = ?`, [id]);
  const bookById = (id) => get(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.added_by WHERE b.id = ?`, [id]);
  const recOne = (bookId, userId) =>
    get(`SELECT ${REC_COLS} FROM recommendations x JOIN users u ON u.id = x.user_id WHERE x.book_id = ? AND x.user_id = ?`, [bookId, userId]);
  const upsertRecStmt = (bookId, userId, note) => ({
    sql: `INSERT INTO recommendations (book_id, user_id, note) VALUES (?, ?, ?)
          ON CONFLICT (book_id, user_id) DO UPDATE SET note = excluded.note, updated_at = ${NOW}`,
    args: [bookId, userId, note],
  });

  const repo = {
    // --- yorumlar ---
    async createReview({ bookId, userId, name, rating, text, spoiler, tokenHash = '', ipHash }) {
      const res = await run(
        `INSERT INTO reviews (book_id, name, rating, body, spoiler, delete_token_hash, ip_hash, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [bookId, name, rating, text, spoiler ? 1 : 0, tokenHash, ipHash, userId ?? null]
      );
      return toReview(await reviewById(Number(res.lastInsertRowid)));
    },
    findReviewRaw: (id) => reviewById(id),
    findReview: async (id) => toReview(await reviewById(id)),
    async listReviews(bookId, { sort = 'new', limit = 20, offset = 0 } = {}) {
      const order = sort === 'helpful' ? 'helpful DESC, r.created_at DESC, r.id DESC' : 'r.created_at DESC, r.id DESC';
      const rows = await all(
        `SELECT r.*, ${HELPFUL} AS helpful FROM reviews r WHERE r.book_id = ? AND r.status = 'visible' ORDER BY ${order} LIMIT ? OFFSET ?`,
        [bookId, limit, offset]
      );
      return rows.map(toReview);
    },
    async reviewStats(bookId) {
      const { count, avg } = await get(`SELECT COUNT(*) AS count, AVG(rating) AS avg FROM reviews WHERE book_id = ? AND status = 'visible'`, [bookId]);
      const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      for (const row of await all(`SELECT rating, COUNT(*) AS n FROM reviews WHERE book_id = ? AND status = 'visible' GROUP BY rating`, [bookId])) {
        dist[row.rating] = Number(row.n);
      }
      const n = Number(count);
      return { count: n, avg: n ? Math.round(Number(avg) * 100) / 100 : null, dist };
    },
    async removeReview(id) {
      const res = await batch([
        { sql: 'DELETE FROM review_votes WHERE review_id = ?', args: [id] },
        { sql: 'DELETE FROM reviews WHERE id = ?', args: [id] },
      ]);
      return res[1].rowsAffected > 0;
    },
    async vote(reviewId, voterHash) {
      const res = await run('INSERT OR IGNORE INTO review_votes (review_id, voter_hash) VALUES (?, ?)', [reviewId, voterHash]);
      const { n } = await get('SELECT COUNT(*) AS n FROM review_votes WHERE review_id = ?', [reviewId]);
      return { added: res.rowsAffected > 0, helpful: Number(n) };
    },
    async ratings() {
      const out = {};
      for (const row of await all(`SELECT book_id, AVG(rating) AS avg, COUNT(*) AS count FROM reviews WHERE status = 'visible' GROUP BY book_id`)) {
        out[row.book_id] = { avg: Math.round(Number(row.avg) * 100) / 100, count: Number(row.count) };
      }
      return out;
    },
    reviewsByUser: async (userId) =>
      (await all(`SELECT r.*, ${HELPFUL} AS helpful FROM reviews r WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 100`, [userId])).map(toReview),
    async adminReviews({ status, limit = 50 } = {}) {
      const rows = status
        ? await all(`SELECT r.*, ${HELPFUL} AS helpful FROM reviews r WHERE r.status = ? ORDER BY r.created_at DESC, r.id DESC LIMIT ?`, [status, limit])
        : await all(`SELECT r.*, ${HELPFUL} AS helpful FROM reviews r ORDER BY r.created_at DESC, r.id DESC LIMIT ?`, [limit]);
      return rows.map(toReview);
    },
    setReviewStatus: async (id, status) => (await run('UPDATE reviews SET status = ? WHERE id = ?', [status, id])).rowsAffected > 0,

    // --- üyeler ve oturumlar ---
    async createUser(username, displayName, passwordHash) {
      const res = await run('INSERT INTO users (username, display_name, password_hash) VALUES (?, ?, ?)', [username, displayName, passwordHash]);
      return toUser(await get('SELECT * FROM users WHERE id = ?', [Number(res.lastInsertRowid)]));
    },
    userByNameRaw: (username) => get('SELECT * FROM users WHERE username = ? COLLATE NOCASE', [username]),
    toUser,
    createSession: (tokenHash, userId, expiresAt) =>
      run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [tokenHash, userId, expiresAt]),
    sessionUser: async (tokenHash) =>
      toUser(await get(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ${NOW}`, [tokenHash])),
    deleteSession: (tokenHash) => run('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]),
    // Hesabı ve kişisel verileri tek işlemde siler. Yayındaki kitap önerileri kütüphanede kalır,
    // ekleyen olarak "Silinmiş okur" görünür; onay bekleyen ya da reddedilen öneriler silinir.
    async deleteUser(userId, voterHash) {
      const unapproved = "SELECT id FROM books WHERE added_by = ? AND status != 'approved'";
      const res = await batch([
        { sql: `INSERT OR IGNORE INTO users (username, display_name, password_hash) VALUES (?, ?, '!')`, args: [GHOST, 'Silinmiş okur'] },
        { sql: "UPDATE books SET added_by = (SELECT id FROM users WHERE username = ?) WHERE added_by = ? AND status = 'approved'", args: [GHOST, userId] },
        { sql: `DELETE FROM review_votes WHERE review_id IN (SELECT id FROM reviews WHERE book_id IN (${unapproved}))`, args: [userId] },
        { sql: `DELETE FROM reviews WHERE book_id IN (${unapproved})`, args: [userId] },
        { sql: `DELETE FROM recommendations WHERE book_id IN (${unapproved})`, args: [userId] },
        { sql: `DELETE FROM shelf_items WHERE book_id IN (${unapproved})`, args: [userId] },
        { sql: "DELETE FROM books WHERE added_by = ? AND status != 'approved'", args: [userId] },
        { sql: 'DELETE FROM review_votes WHERE review_id IN (SELECT id FROM reviews WHERE user_id = ?)', args: [userId] },
        { sql: 'DELETE FROM reviews WHERE user_id = ?', args: [userId] },
        { sql: 'DELETE FROM review_votes WHERE voter_hash = ?', args: [voterHash] },
        { sql: 'DELETE FROM recommendations WHERE user_id = ?', args: [userId] },
        { sql: 'DELETE FROM shelf_items WHERE user_id = ?', args: [userId] },
        { sql: 'DELETE FROM user_settings WHERE user_id = ?', args: [userId] },
        { sql: 'DELETE FROM sessions WHERE user_id = ?', args: [userId] },
        { sql: 'DELETE FROM users WHERE id = ?', args: [userId] },
      ]);
      return res[res.length - 1].rowsAffected > 0;
    },
    purgeSessions: async () => (await run(`DELETE FROM sessions WHERE expires_at <= ${NOW}`)).rowsAffected,

    // --- okurların eklediği kitaplar ---
    async createBookWithRec({ id, title, author, year, pages, genre, summary, coverId, normKey, status, userId, note }) {
      await batch([
        {
          sql: `INSERT INTO books (id, title, author, year, pages, genre, summary, cover_id, norm_key, status, added_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [id, title, author, year ?? null, pages, genre, summary, coverId ?? null, normKey, status, userId],
        },
        upsertRecStmt(id, userId, note),
      ]);
      return toBook(await bookById(id));
    },
    findBook: async (id) => toBook(await bookById(id)),
    bookExists: async (id) => !!(await get('SELECT 1 AS x FROM books WHERE id = ?', [id])),
    bookByNorm: (normKey) => get('SELECT id, status FROM books WHERE norm_key = ?', [normKey]),
    listBooks: async (status = 'approved', limit = 500) =>
      (await all(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.added_by WHERE b.status = ? ORDER BY b.created_at DESC LIMIT ?`, [status, limit])).map(toBook),
    booksByUser: async (userId) =>
      (await all(`SELECT ${BOOK_COLS} FROM books b JOIN users u ON u.id = b.added_by WHERE b.added_by = ? ORDER BY b.created_at DESC`, [userId])).map(toBook),
    async adminBooks(status = 'pending', limit = 100) {
      const rows = await all(
        `SELECT ${BOOK_COLS}, (SELECT note FROM recommendations x WHERE x.book_id = b.id AND x.user_id = b.added_by) AS adder_note
         FROM books b JOIN users u ON u.id = b.added_by WHERE b.status = ? ORDER BY b.created_at DESC LIMIT ?`,
        [status, limit]
      );
      return rows.map((row) => ({ ...toBook(row), note: row.adder_note ?? '' }));
    },
    setBookStatus: async (id, status) => (await run('UPDATE books SET status = ? WHERE id = ?', [status, id])).rowsAffected > 0,
    async deleteBook(id) {
      const res = await batch([
        { sql: 'DELETE FROM review_votes WHERE review_id IN (SELECT id FROM reviews WHERE book_id = ?)', args: [id] },
        { sql: 'DELETE FROM reviews WHERE book_id = ?', args: [id] },
        { sql: 'DELETE FROM recommendations WHERE book_id = ?', args: [id] },
        { sql: 'DELETE FROM shelf_items WHERE book_id = ?', args: [id] },
        { sql: 'DELETE FROM books WHERE id = ?', args: [id] },
      ]);
      return res[4].rowsAffected > 0;
    },

    // --- tavsiye notları ---
    async upsertRec(bookId, userId, note) {
      const existed = !!(await get('SELECT id FROM recommendations WHERE book_id = ? AND user_id = ?', [bookId, userId]));
      const s = upsertRecStmt(bookId, userId, note);
      await run(s.sql, s.args);
      return { created: !existed, recommendation: toRec(await recOne(bookId, userId)) };
    },
    listRecs: async (bookId, limit = 100) =>
      (await all(`SELECT ${REC_COLS} FROM recommendations x JOIN users u ON u.id = x.user_id WHERE x.book_id = ? ORDER BY x.created_at DESC LIMIT ?`, [bookId, limit])).map(toRec),
    recCount: async (bookId) => Number((await get('SELECT COUNT(*) AS n FROM recommendations WHERE book_id = ?', [bookId])).n),
    deleteRec: async (bookId, userId) => (await run('DELETE FROM recommendations WHERE book_id = ? AND user_id = ?', [bookId, userId])).rowsAffected > 0,
    recsByUser: async (userId) =>
      (await all(`SELECT ${REC_COLS} FROM recommendations x JOIN users u ON u.id = x.user_id WHERE x.user_id = ? ORDER BY x.updated_at DESC`, [userId])).map(toRec),
    // Onaylanmamış okur kitaplarının tavsiyeleri herkese açık listelerde görünmez
    topRecs: async (limit = 12) =>
      (
        await all(
          `SELECT x.book_id, COUNT(*) AS n, MAX(x.created_at) AS last FROM recommendations x LEFT JOIN books b ON b.id = x.book_id
           WHERE b.id IS NULL OR b.status = 'approved' GROUP BY x.book_id ORDER BY n DESC, last DESC LIMIT ?`,
          [limit]
        )
      ).map((r) => ({ bookId: r.book_id, count: Number(r.n) })),
    latestRecs: async (limit = 12) =>
      (
        await all(
          `SELECT ${REC_COLS} FROM recommendations x JOIN users u ON u.id = x.user_id LEFT JOIN books b ON b.id = x.book_id
           WHERE b.id IS NULL OR b.status = 'approved' ORDER BY x.created_at DESC LIMIT ?`,
          [limit]
        )
      ).map(toRec),

    // --- raf ve ayarlar ---
    shelf: async (userId) => (await all('SELECT * FROM shelf_items WHERE user_id = ? ORDER BY updated_at DESC', [userId])).map(toShelfItem),
    async shelfPut(userId, bookId, { status, rating, page, finishedAt }) {
      await run(
        `INSERT INTO shelf_items (user_id, book_id, status, rating, page, finished_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, book_id) DO UPDATE SET status = excluded.status, rating = excluded.rating,
           page = excluded.page, finished_at = excluded.finished_at, updated_at = ${NOW}`,
        [userId, bookId, status, rating, page, finishedAt ?? null]
      );
      return toShelfItem(await get('SELECT * FROM shelf_items WHERE user_id = ? AND book_id = ?', [userId, bookId]));
    },
    shelfRemove: async (userId, bookId) => (await run('DELETE FROM shelf_items WHERE user_id = ? AND book_id = ?', [userId, bookId])).rowsAffected > 0,
    // Cihazdaki misafir rafını hesaba taşır; hesapta zaten olan kitaplara dokunmaz.
    async shelfImport(userId, items) {
      if (!items.length) return 0;
      const res = await batch(
        items.map((it) => ({
          sql: 'INSERT OR IGNORE INTO shelf_items (user_id, book_id, status, rating, page, finished_at) VALUES (?, ?, ?, ?, ?, ?)',
          args: [userId, it.bookId, it.status, it.rating, it.page, it.finishedAt ?? null],
        }))
      );
      return res.reduce((sum, r) => sum + r.rowsAffected, 0);
    },
    async settings(userId) {
      const row = await get('SELECT pages_per_day, pages_per_hour FROM user_settings WHERE user_id = ?', [userId]);
      return { pagesPerDay: row ? Number(row.pages_per_day) : 30, pagesPerHour: row ? Number(row.pages_per_hour) : 40 };
    },
    async saveSettings(userId, { pagesPerDay, pagesPerHour }) {
      await run(
        `INSERT INTO user_settings (user_id, pages_per_day, pages_per_hour) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET pages_per_day = excluded.pages_per_day, pages_per_hour = excluded.pages_per_hour`,
        [userId, pagesPerDay, pagesPerHour]
      );
      return repo.settings(userId);
    },
  };
  return repo;
}
