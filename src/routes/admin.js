import { Router } from 'express';
import { notFound } from '../errors.js';
import { adminAuth } from '../middleware/http.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { parseBookId, parseId, validateStatus } from '../validate.js';

// Moderasyon uçları: "Authorization: Bearer <ADMIN_TOKEN>" başlığı gerekir.
export function adminRouter({ repo, config }) {
  const r = Router();
  // Anahtar tahminine karşı: yönetici uçlarına IP başına istek sınırı
  r.use(rateLimit({ ...config.limits.admin }));
  r.use(adminAuth(config.adminToken));
  const limitOf = (q) => Math.min(200, Math.max(1, Number.parseInt(q.limit, 10) || 50));

  // Yorumlar
  r.get('/reviews', async (req, res) => {
    const status = ['visible', 'hidden'].includes(req.query.status) ? req.query.status : undefined;
    res.json({ reviews: await repo.adminReviews({ status, limit: limitOf(req.query) }) });
  });

  r.patch('/reviews/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const status = validateStatus(req.body);
    if (!(await repo.setReviewStatus(id, status))) throw notFound('Yorum bulunamadı.');
    res.json({ review: await repo.findReview(id) });
  });

  r.delete('/reviews/:id', async (req, res) => {
    if (!(await repo.removeReview(parseId(req.params.id)))) throw notFound('Yorum bulunamadı.');
    res.sendStatus(204);
  });

  // Okurların eklediği kitaplar: onay bekleyenleri yayına al ya da reddet
  r.get('/books', async (req, res) => {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    res.json({ books: await repo.adminBooks(status, limitOf(req.query)) });
  });

  r.patch('/books/:id', async (req, res) => {
    const id = parseBookId(req.params.id);
    const status = validateStatus(req.body, ['pending', 'approved', 'rejected']);
    if (!(await repo.setBookStatus(id, status))) throw notFound('Kitap bulunamadı.');
    res.json({ book: await repo.findBook(id) });
  });

  // Kitabı, tavsiyeleri ve yorumlarıyla birlikte kalıcı siler
  r.delete('/books/:id', async (req, res) => {
    if (!(await repo.deleteBook(parseBookId(req.params.id)))) throw notFound('Kitap bulunamadı.');
    res.sendStatus(204);
  });

  return r;
}
