import { Router } from 'express';
import { notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { byUserOrIp, rateLimit } from '../middleware/rateLimit.js';
import { parseBookId, validateSettings, validateShelfImport, validateShelfItem } from '../validate.js';
import { assertBookOpen, isCommunityId } from './books.js';

// Üyenin rafı: hangi cihazdan girerse girsin aynı okuyacakları, okudukları ve ilerlemesi.
export function shelfRouter({ repo, config }) {
  const r = Router();
  const writeLimit = rateLimit({ ...config.limits.shelf, key: byUserOrIp });
  r.use(['/shelf', '/settings'], requireUser);

  const snapshot = async (userId) => {
    const [items, settings] = await Promise.all([repo.shelf(userId), repo.settings(userId)]);
    return { items, settings };
  };

  r.get('/shelf', async (req, res) => {
    res.json(await snapshot(req.user.id));
  });

  // Cihazdaki misafir rafını hesaba taşır (hesapta olan kitaplar değişmez)
  r.post('/shelf/import', writeLimit, async (req, res) => {
    const items = [];
    for (const it of validateShelfImport(req.body)) {
      if (isCommunityId(it.bookId)) {
        try {
          await assertBookOpen(repo, it.bookId, req.user);
        } catch {
          continue; // silinmiş ya da onaylanmamış okur kitapları atlanır
        }
      }
      items.push(it);
    }
    const imported = await repo.shelfImport(req.user.id, items);
    res.json({ imported, ...(await snapshot(req.user.id)) });
  });

  r.put('/shelf/:bookId', writeLimit, async (req, res) => {
    const bookId = parseBookId(req.params.bookId);
    await assertBookOpen(repo, bookId, req.user);
    res.json({ item: await repo.shelfPut(req.user.id, bookId, validateShelfItem(req.body)) });
  });

  r.delete('/shelf/:bookId', writeLimit, async (req, res) => {
    if (!(await repo.shelfRemove(req.user.id, parseBookId(req.params.bookId)))) throw notFound('Bu kitap rafında yok.');
    res.sendStatus(204);
  });

  r.get('/settings', async (req, res) => {
    res.json({ settings: await repo.settings(req.user.id) });
  });

  r.put('/settings', writeLimit, async (req, res) => {
    res.json({ settings: await repo.saveSettings(req.user.id, validateSettings(req.body)) });
  });

  return r;
}
