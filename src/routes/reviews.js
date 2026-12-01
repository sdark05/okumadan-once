import { Router } from 'express';
import { HttpError, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { byUserOrIp, rateLimit } from '../middleware/rateLimit.js';
import { hashWith, sameHash } from '../security.js';
import { parseBookId, parseId, parseListQuery, validateReview } from '../validate.js';
import { assertBookOpen } from './books.js';

export function reviewsRouter({ repo, config }) {
  const r = Router();
  const hash = hashWith(config.hashSalt);
  const postLimit = rateLimit({ ...config.limits.reviews, key: byUserOrIp, message: 'Kısa sürede çok fazla yorum gönderdin. Biraz sonra tekrar dene.' });
  const voteLimit = rateLimit({ ...config.limits.votes });
  const mark = (req) => (rev) => ({ ...rev, mine: !!req.user && rev.userId === req.user.id });

  // Kitabın yorumları ve puan özeti
  r.get('/books/:bookId/reviews', async (req, res) => {
    const bookId = parseBookId(req.params.bookId);
    await assertBookOpen(repo, bookId, req.user);
    const opts = parseListQuery(req.query);
    const [stats, reviews] = await Promise.all([repo.reviewStats(bookId), repo.listReviews(bookId, opts)]);
    res.json({ bookId, stats, ...opts, reviews: reviews.map(mark(req)) });
  });

  // Yeni yorum: giriş yapmış üye adına kaydedilir
  r.post('/books/:bookId/reviews', requireUser, postLimit, async (req, res) => {
    const bookId = parseBookId(req.params.bookId);
    await assertBookOpen(repo, bookId, req.user);
    const data = validateReview(req.body);
    const review = await repo.createReview({ bookId, userId: req.user.id, name: req.user.displayName, ...data, ipHash: hash(req.ip) });
    res.status(201).location(`/api/reviews/${review.id}`).json({ review: mark(req)(review) });
  });

  r.get('/reviews/:id', async (req, res) => {
    const review = await repo.findReview(parseId(req.params.id));
    if (!review || review.status !== 'visible') throw notFound('Yorum bulunamadı.');
    res.json({ review: mark(req)(review) });
  });

  // Yorumu yalnızca yazan üye silebilir (üyelikten önceki yorumlar için silme anahtarı da kabul edilir)
  r.delete('/reviews/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const row = await repo.findReviewRaw(id);
    if (!row) throw notFound('Yorum bulunamadı.');
    const owner = req.user && row.user_id != null && Number(row.user_id) === req.user.id;
    const token = req.get('X-Delete-Token') || '';
    const byToken = token && row.delete_token_hash && sameHash(hash(token), row.delete_token_hash);
    if (!owner && !byToken) {
      if (!req.user && !token) throw new HttpError(401, 'AUTH_REQUIRED', 'Bu işlem için giriş yapmalısın.');
      throw new HttpError(403, 'FORBIDDEN', 'Bu yorumu silme yetkin yok.');
    }
    await repo.removeReview(id);
    res.sendStatus(204);
  });

  // "Faydalı" oyu: aynı kişi aynı yoruma bir kez oy verebilir
  r.post('/reviews/:id/helpful', voteLimit, async (req, res) => {
    const id = parseId(req.params.id);
    const review = await repo.findReview(id);
    if (!review || review.status !== 'visible') throw notFound('Yorum bulunamadı.');
    const voter = req.user ? `user:${req.user.id}` : `ip:${req.ip}`;
    const { added, helpful } = await repo.vote(id, hash(`vote:${voter}`));
    res.status(added ? 201 : 200).json({ id, helpful, alreadyVoted: !added });
  });

  // Tüm kitapların okur puanı özeti (kartlarda ve "en sevilenler" listesinde kullanılır)
  r.get('/ratings', async (req, res) => {
    res.json({ ratings: await repo.ratings() });
  });

  return r;
}
