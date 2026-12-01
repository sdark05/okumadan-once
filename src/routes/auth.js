import { Router } from 'express';
import { HttpError, badRequest } from '../errors.js';
import { COOKIE, dummyVerify, endSession, hashPassword, requireUser, startSession, verifyPassword } from '../auth.js';
import { hashWith } from '../security.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { validateLogin, validateRegister } from '../validate.js';

export function authRouter({ repo, config }) {
  const r = Router();
  const tooMany = 'Çok fazla deneme yaptın. Birkaç dakika sonra tekrar dene.';
  const limit = rateLimit({ ...config.limits.auth, message: tooMany });
  // IP adresi proxy başlıklarıyla taklit edilebilir; bu yüzden şifre denemeleri ayrıca hesap başına da sınırlanır.
  const perAccount = rateLimit({
    ...config.limits.auth,
    message: 'Bu hesap için çok fazla giriş denemesi yapıldı. Birkaç dakika sonra tekrar dene.',
    key: (req) => `login:${String(req.body?.username ?? '').trim().toLowerCase().slice(0, 40)}`,
  });
  // Toplu sahte hesap açılmasına karşı tüm site için saatlik üst sınır
  const signupCap = rateLimit({ ...config.limits.signups, key: () => 'signup', message: 'Şu anda çok fazla yeni kayıt var. Biraz sonra tekrar dene.' });
  const taken = () => new HttpError(409, 'USERNAME_TAKEN', 'Bu kullanıcı adı alınmış.', [{ field: 'username', message: 'Bu kullanıcı adı alınmış.' }]);

  r.post('/register', limit, signupCap, async (req, res) => {
    const { username, displayName, password } = validateRegister(req.body);
    if (await repo.userByNameRaw(username)) throw taken();
    let user;
    try {
      user = await repo.createUser(username, displayName, await hashPassword(password));
    } catch (err) {
      // Aynı anda iki kayıt isteği gelirse UNIQUE kısıtı yakalar.
      if (/UNIQUE/i.test(err.message)) throw taken();
      throw err;
    }
    await startSession(req, res, repo, config, user.id);
    res.status(201).json({ user });
  });

  r.post('/login', limit, perAccount, async (req, res) => {
    const { username, password } = validateLogin(req.body);
    const row = await repo.userByNameRaw(username);
    const ok = row ? await verifyPassword(password, row.password_hash) : await dummyVerify(password);
    if (!ok) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Kullanıcı adı ya da şifre hatalı.');
    await startSession(req, res, repo, config, Number(row.id));
    res.json({ user: repo.toUser(row) });
  });

  r.post('/logout', async (req, res) => {
    await endSession(req, res, repo);
    res.sendStatus(204);
  });

  // Hesabı sil: şifre yeniden istenir; üyenin rafı, ayarları, yorumları, tavsiyeleri ve oyları silinir.
  const voterHash = hashWith(config.hashSalt);
  const deleteLimit = rateLimit({ ...config.limits.auth, key: (req) => `delete:${req.user?.id}`, message: tooMany });
  r.delete('/me', requireUser, limit, deleteLimit, async (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 128) : '';
    if (!password) throw badRequest('Gönderilen bilgiler geçersiz.', [{ field: 'password', message: 'Hesabını silmek için şifreni yaz.' }]);
    const row = await repo.userByNameRaw(req.user.username);
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      throw new HttpError(403, 'WRONG_PASSWORD', 'Şifre hatalı.', [{ field: 'password', message: 'Şifre hatalı.' }]);
    }
    await repo.deleteUser(req.user.id, voterHash(`vote:user:${req.user.id}`));
    res.clearCookie(COOKIE, { path: '/' });
    res.sendStatus(204);
  });

  r.get('/me', (req, res) => {
    res.json({ user: req.user || null });
  });

  // Profil sayfası için kullanıcının eklediği kitaplar, tavsiyeleri ve yorumları
  r.get('/me/activity', requireUser, async (req, res) => {
    const id = req.user.id;
    const [books, recommendations, reviews, shelf] = await Promise.all([
      repo.booksByUser(id),
      repo.recsByUser(id),
      repo.reviewsByUser(id),
      repo.shelf(id),
    ]);
    res.json({ user: req.user, books, recommendations, reviews, shelfCount: shelf.length });
  });

  return r;
}
