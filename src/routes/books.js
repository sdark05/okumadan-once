import { Router } from 'express';
import { HttpError, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { byUserOrIp, rateLimit } from '../middleware/rateLimit.js';
import { normKey, parseBookId, slugify, validateBook, validateNote } from '../validate.js';

// Okurların eklediği kitapların kimlikleri "o-" ile başlar; sitenin kendi kataloğuyla çakışmaz.
export const isCommunityId = (id) => id.startsWith('o-');

// Onaylanmamış okur kitabını yalnızca ekleyen kişi görebilir.
export async function assertBookOpen(repo, bookId, user) {
  if (!isCommunityId(bookId)) return null;
  const book = await repo.findBook(bookId);
  if (!book || (book.status !== 'approved' && !(user && book.addedBy.id === user.id))) throw notFound('Kitap bulunamadı.');
  return book;
}

export function booksRouter({ repo, config }) {
  const r = Router();
  const addLimit = rateLimit({ ...config.limits.books, key: byUserOrIp, message: 'Kısa sürede çok fazla kitap ekledin. Biraz sonra tekrar dene.' });
  const recLimit = rateLimit({ ...config.limits.recs, key: byUserOrIp });
  const mark = (req) => (b) => ({ ...b, mine: !!req.user && b.addedBy.id === req.user.id });

  // Yayındaki okur kitapları
  r.get('/books', async (req, res) => {
    res.json({ books: (await repo.listBooks('approved')).map(mark(req)) });
  });

  r.get('/books/:bookId', async (req, res) => {
    const id = parseBookId(req.params.bookId);
    if (!isCommunityId(id)) throw notFound('Bu kitap sitenin kendi kataloğunda; API yalnızca okurların eklediği kitapları döner.');
    const book = await assertBookOpen(repo, id, req.user);
    res.json({ book: mark(req)(book) });
  });

  // Okur yeni kitap ekler; kendi tavsiye notu da aynı anda kaydedilir
  r.post('/books', requireUser, addLimit, async (req, res) => {
    const data = validateBook(req.body);
    const key = normKey(data.title, data.author);
    const dup = await repo.bookByNorm(key);
    if (dup) {
      throw new HttpError(409, 'DUPLICATE_BOOK', 'Bu kitap zaten eklenmiş.', [
        { field: 'title', message: dup.status === 'approved' ? 'Bu kitap kütüphanede var; sayfasına gidip tavsiyeni ekleyebilirsin.' : 'Bu kitap başka bir okur tarafından eklendi ve onay bekliyor.', existingId: dup.id },
      ]);
    }
    const base = `o-${slugify(data.title).slice(0, 50) || 'kitap'}`;
    let id = base;
    for (let i = 2; await repo.bookExists(id); i++) id = `${base}-${i}`;
    const status = config.bookApproval === 'auto' ? 'approved' : 'pending';
    const book = await repo.createBookWithRec({ id, ...data, normKey: key, status, userId: req.user.id });
    res.status(201).location(`/api/books/${id}`).json({ book: mark(req)(book) });
  });

  // Tavsiye notları: her üye bir kitaba bir not bırakır, sonra güncelleyebilir ya da silebilir
  r.get('/books/:bookId/recommendations', async (req, res) => {
    const id = parseBookId(req.params.bookId);
    await assertBookOpen(repo, id, req.user);
    const [recs, count] = await Promise.all([repo.listRecs(id), repo.recCount(id)]);
    const list = recs.map((x) => ({ ...x, mine: !!req.user && x.user.id === req.user.id }));
    res.json({ bookId: id, count, recommendations: list });
  });

  r.put('/books/:bookId/recommendations', requireUser, recLimit, async (req, res) => {
    const id = parseBookId(req.params.bookId);
    await assertBookOpen(repo, id, req.user);
    const note = validateNote(req.body);
    const { created, recommendation } = await repo.upsertRec(id, req.user.id, note);
    res.status(created ? 201 : 200).json({ recommendation: { ...recommendation, mine: true }, count: await repo.recCount(id) });
  });

  r.delete('/books/:bookId/recommendations', requireUser, async (req, res) => {
    const id = parseBookId(req.params.bookId);
    if (!(await repo.deleteRec(id, req.user.id))) throw notFound('Bu kitap için bir tavsiyen yok.');
    res.sendStatus(204);
  });

  // Keşfet sayfası için: en çok tavsiye edilenler ve son tavsiyeler
  r.get('/recommendations', async (req, res) => {
    const limit = Math.min(30, Math.max(1, Number.parseInt(req.query.limit, 10) || 12));
    const [top, latest] = await Promise.all([repo.topRecs(limit), repo.latestRecs(limit)]);
    res.json({ top, latest });
  });

  return r;
}
