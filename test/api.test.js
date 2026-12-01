import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import crypto from 'node:crypto';
import fs from 'node:fs';

// Her test grubu bellek içi veritabanıyla kendi sunucusunu açar.
async function start(overrides = {}) {
  const config = { ...loadConfig({}), logLevel: 'silent', adminToken: 'test-admin', ...overrides };
  const db = await openDb(':memory:');
  const server = createApp({ db, config }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  // Her istemci kendi çerezini taşır; böylece birden çok üyeyi taklit edebiliriz.
  const client = () => {
    let cookie = '';
    const call = async (method, path, { body, headers = {}, raw } = {}) => {
      const res = await fetch(base + path, {
        method,
        headers: { ...(body !== undefined || raw ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        cookie = pair.endsWith('=') ? '' : pair;
      }
      const text = await res.text();
      return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null, setCookie: res.headers.getSetCookie() };
    };
    return { call };
  };
  return { base, client, close: () => new Promise((r) => server.close(() => { db.close(); r(); })) };
}

const admin = { Authorization: 'Bearer test-admin' };

describe('üyelik', () => {
  let app, a;
  before(async () => { app = await start(); a = app.client(); });
  after(() => app.close());

  test('kayıt olunca httpOnly oturum çerezi gelir', async () => {
    const res = await a.call('POST', '/auth/register', { body: { username: 'Deniz', displayName: 'Deniz K.', password: 'cokgizli123' } });
    assert.equal(res.status, 201);
    assert.equal(res.json.user.username, 'deniz');
    assert.equal(res.json.user.displayName, 'Deniz K.');
    assert.equal(res.json.user.password_hash, undefined);
    assert.match(res.setCookie[0], /^sid=.+HttpOnly/i);
    const me = await a.call('GET', '/auth/me');
    assert.equal(me.json.user.username, 'deniz');
  });

  test('aynı kullanıcı adı ve zayıf şifre reddedilir', async () => {
    const b = app.client();
    const dup = await b.call('POST', '/auth/register', { body: { username: 'DENIZ', password: 'baskasifre1' } });
    assert.equal(dup.status, 409);
    const weak = await b.call('POST', '/auth/register', { body: { username: 'ali', password: '123' } });
    assert.equal(weak.status, 400);
    assert.equal(weak.json.error.details[0].field, 'password');
  });

  test('yanlış şifre 401, doğru şifre giriş yapar, çıkış oturumu kapatır', async () => {
    const b = app.client();
    assert.equal((await b.call('POST', '/auth/login', { body: { username: 'deniz', password: 'yanlis-sifre' } })).status, 401);
    assert.equal((await b.call('POST', '/auth/login', { body: { username: 'yok', password: 'yanlis-sifre' } })).status, 401);
    const ok = await b.call('POST', '/auth/login', { body: { username: 'Deniz', password: 'cokgizli123' } });
    assert.equal(ok.status, 200);
    assert.equal((await b.call('GET', '/auth/me')).json.user.username, 'deniz');
    assert.equal((await b.call('POST', '/auth/logout')).status, 204);
    assert.equal((await b.call('GET', '/auth/me')).json.user, null);
  });

  test('başka bir siteden gelen değişiklik isteği engellenir', async () => {
    const res = await a.call('POST', '/auth/logout', { headers: { Origin: 'https://kotu-site.example' } });
    assert.equal(res.status, 403);
    assert.equal(res.json.error.code, 'BAD_ORIGIN');
  });
});

describe('yorumlar', () => {
  let app, a, b, guest, first;
  before(async () => {
    app = await start();
    a = app.client(); b = app.client(); guest = app.client();
    await a.call('POST', '/auth/register', { body: { username: 'deniz', displayName: 'Deniz', password: 'cokgizli123' } });
    await b.call('POST', '/auth/register', { body: { username: 'ece', password: 'cokgizli456' } });
  });
  after(() => app.close());

  test('sağlık kontrolü çalışıyor', async () => {
    const res = await guest.call('GET', '/health');
    assert.equal(res.json.ok, true);
  });

  test('giriş yapmadan yorum yazılamaz', async () => {
    const res = await guest.call('POST', '/books/kardan/reviews', { body: { rating: 5, text: 'Harika.' } });
    assert.equal(res.status, 401);
  });

  test('üye yorumu kendi adıyla eklenir', async () => {
    const res = await a.call('POST', '/books/kardan/reviews', { body: { rating: 5, text: 'Bir gecede bitirdim, çok sürükleyici.' } });
    assert.equal(res.status, 201);
    assert.equal(res.json.review.name, 'Deniz');
    assert.equal(res.json.review.mine, true);
    first = res.json.review;
  });

  test('geçersiz yorum ve bozuk JSON alan bazında hata verir', async () => {
    const res = await a.call('POST', '/books/kardan/reviews', { body: { rating: 9, text: ' a ' } });
    assert.equal(res.status, 400);
    assert.deepEqual(res.json.error.details.map((d) => d.field).sort(), ['rating', 'text']);
    const raw = await a.call('POST', '/books/kardan/reviews', { raw: '{"rating":5,' });
    assert.equal(raw.json.error.code, 'INVALID_JSON');
    assert.equal((await guest.call('GET', '/books/Kötü%20Kimlik/reviews')).status, 400);
  });

  test('istatistik, dağılım ve faydalı oyu', async () => {
    await b.call('POST', '/books/kardan/reviews', { body: { rating: 3, text: 'Ortalama buldum.', spoiler: true } });
    const list = await guest.call('GET', '/books/kardan/reviews');
    assert.equal(list.json.stats.count, 2);
    assert.equal(list.json.stats.avg, 4);
    assert.equal(list.json.reviews[0].mine, false);
    const v1 = await b.call('POST', `/reviews/${first.id}/helpful`);
    assert.equal(v1.status, 201);
    const v2 = await b.call('POST', `/reviews/${first.id}/helpful`);
    assert.equal(v2.json.alreadyVoted, true);
    const top = await guest.call('GET', '/books/kardan/reviews?sort=helpful');
    assert.equal(top.json.reviews[0].id, first.id);
    assert.deepEqual((await guest.call('GET', '/ratings')).json.ratings.kardan, { avg: 4, count: 2 });
  });

  test('yorumu yalnızca sahibi silebilir', async () => {
    assert.equal((await guest.call('DELETE', `/reviews/${first.id}`)).status, 401);
    assert.equal((await b.call('DELETE', `/reviews/${first.id}`)).status, 403);
    assert.equal((await a.call('DELETE', `/reviews/${first.id}`)).status, 204);
    assert.equal((await guest.call('GET', `/reviews/${first.id}`)).status, 404);
  });

  test('yönetici yorumu gizleyince listeden düşer', async () => {
    assert.equal((await guest.call('GET', '/admin/reviews')).status, 401);
    const all = await guest.call('GET', '/admin/reviews', { headers: admin });
    const target = all.json.reviews[0];
    const hide = await guest.call('PATCH', `/admin/reviews/${target.id}`, { headers: admin, body: { status: 'hidden' } });
    assert.equal(hide.json.review.status, 'hidden');
    assert.equal((await guest.call('GET', '/books/kardan/reviews')).json.stats.count, 0);
  });

  test('bilinmeyen uç nokta JSON 404 döner', async () => {
    const res = await guest.call('GET', '/yok-boyle-bir-sey');
    assert.equal(res.status, 404);
    assert.equal(res.json.error.code, 'NOT_FOUND');
  });
});

describe('okurların eklediği kitaplar ve tavsiyeler', () => {
  let app, a, b, guest, bookId;
  const book = {
    title: 'Kırmızı Pazartesi',
    author: 'Gabriel García Márquez',
    year: 1981,
    pages: 120,
    genre: 'Roman',
    summary: 'Bir kasabada herkesin önceden bildiği bir cinayetin, adım adım nasıl engellenemediğini anlatan kısa bir roman.',
    coverId: 123,
    note: 'Kısa ama çok etkileyici, bir oturuşta okunuyor.',
  };
  before(async () => {
    app = await start();
    a = app.client(); b = app.client(); guest = app.client();
    await a.call('POST', '/auth/register', { body: { username: 'deniz', displayName: 'Deniz', password: 'cokgizli123' } });
    await b.call('POST', '/auth/register', { body: { username: 'ece', displayName: 'Ece', password: 'cokgizli456' } });
  });
  after(() => app.close());

  test('giriş yapmadan kitap eklenemez, eksik bilgi alan bazında hata verir', async () => {
    assert.equal((await guest.call('POST', '/books', { body: book })).status, 401);
    const bad = await a.call('POST', '/books', { body: { title: 'X', pages: 0, genre: 'Uzay' } });
    assert.equal(bad.status, 400);
    const fields = bad.json.error.details.map((d) => d.field);
    for (const f of ['author', 'pages', 'genre', 'summary', 'note']) assert.ok(fields.includes(f), f);
  });

  test('eklenen kitap onay bekler ve yalnızca ekleyene görünür', async () => {
    const res = await a.call('POST', '/books', { body: book });
    assert.equal(res.status, 201);
    assert.equal(res.json.book.status, 'pending');
    assert.equal(res.json.book.recommendCount, 1);
    assert.match(res.json.book.id, /^o-kirmizi-pazartesi/);
    bookId = res.json.book.id;
    assert.equal((await guest.call('GET', '/books')).json.books.length, 0);
    assert.equal((await guest.call('GET', `/books/${bookId}`)).status, 404);
    assert.equal((await a.call('GET', `/books/${bookId}`)).status, 200);
    const act = await a.call('GET', '/auth/me/activity');
    assert.equal(act.json.books[0].status, 'pending');
    assert.equal(act.json.recommendations[0].bookId, bookId);
  });

  test('aynı kitap farklı yazımla tekrar eklenemez', async () => {
    const res = await b.call('POST', '/books', { body: { ...book, title: 'kirmizi PAZARTESİ!', author: 'gabriel garcia marquez' } });
    assert.equal(res.status, 409);
    assert.equal(res.json.error.details[0].existingId, bookId);
  });

  test('onaylanmamış kitaba başkası tavsiye bırakamaz', async () => {
    const res = await b.call('PUT', `/books/${bookId}/recommendations`, { body: { note: 'Ben de çok sevdim bu kitabı.' } });
    assert.equal(res.status, 404);
  });

  test('yönetici onaylayınca kitap herkese görünür', async () => {
    const pending = await guest.call('GET', '/admin/books', { headers: admin });
    assert.equal(pending.json.books[0].note, book.note);
    const ok = await guest.call('PATCH', `/admin/books/${bookId}`, { headers: admin, body: { status: 'approved' } });
    assert.equal(ok.json.book.status, 'approved');
    const list = await guest.call('GET', '/books');
    assert.equal(list.json.books.length, 1);
    assert.equal(list.json.books[0].addedBy.displayName, 'Deniz');
  });

  test('tavsiye notu eklenir, güncellenir ve silinir', async () => {
    const c1 = await b.call('PUT', `/books/${bookId}/recommendations`, { body: { note: 'Ben de çok sevdim bu kitabı.' } });
    assert.equal(c1.status, 201);
    assert.equal(c1.json.count, 2);
    const c2 = await b.call('PUT', `/books/${bookId}/recommendations`, { body: { note: 'İkinci okumada daha çok sevdim.' } });
    assert.equal(c2.status, 200);
    assert.equal(c2.json.count, 2);
    const list = await b.call('GET', `/books/${bookId}/recommendations`);
    assert.equal(list.json.recommendations.find((x) => x.mine).note, 'İkinci okumada daha çok sevdim.');
    const short = await b.call('PUT', '/books/dune/recommendations', { body: { note: 'kısa' } });
    assert.equal(short.status, 400);
    assert.equal((await b.call('PUT', '/books/dune/recommendations', { body: { note: 'Bilimkurgunun zirvesi, mutlaka okuyun.' } })).status, 201);
    assert.equal((await b.call('DELETE', `/books/${bookId}/recommendations`)).status, 204);
    assert.equal((await b.call('DELETE', `/books/${bookId}/recommendations`)).status, 404);
  });

  test('en çok tavsiye edilenler ve son tavsiyeler listelenir', async () => {
    const res = await guest.call('GET', '/recommendations');
    const ids = res.json.top.map((t) => t.bookId);
    assert.ok(ids.includes(bookId));
    assert.ok(ids.includes('dune'));
    assert.equal(res.json.latest[0].user.displayName, 'Ece');
  });

  test('yönetici kitabı silince tavsiyeleri, yorumları ve raf kayıtları da silinir', async () => {
    const rev = await b.call('POST', `/books/${bookId}/reviews`, { body: { rating: 4, text: 'Kısa ama insanın aklından çıkmayan bir roman.' } });
    assert.equal(rev.status, 201);
    assert.equal((await a.call('POST', `/reviews/${rev.json.review.id}/helpful`)).status, 201);
    assert.equal((await a.call('PUT', `/shelf/${bookId}`, { body: { status: 'want' } })).status, 200);

    assert.equal((await guest.call('DELETE', `/admin/books/${bookId}`, { headers: admin })).status, 204);
    assert.equal((await guest.call('GET', '/books')).json.books.length, 0);
    const top = (await guest.call('GET', '/recommendations')).json.top.map((t) => t.bookId);
    assert.ok(!top.includes(bookId));
    assert.equal((await guest.call('GET', `/reviews/${rev.json.review.id}`)).status, 404);
    assert.ok(!(await a.call('GET', '/shelf')).json.items.some((it) => it.bookId === bookId));
    assert.equal((await guest.call('DELETE', `/admin/books/${bookId}`, { headers: admin })).status, 404);
  });
});

describe('hesap silme', () => {
  test('şifreyle onaylanır; kişisel veriler silinir, yayındaki kitap "Silinmiş okur" adıyla kalır', async () => {
    const app = await start();
    const a = app.client(), b = app.client(), guest = app.client();
    await a.call('POST', '/auth/register', { body: { username: 'deniz', displayName: 'Deniz', password: 'cokgizli123' } });
    await b.call('POST', '/auth/register', { body: { username: 'ece', displayName: 'Ece', password: 'cokgizli456' } });
    const book = (over) => ({ author: 'Gabriel García Márquez', pages: 120, genre: 'Roman', summary: 'Bir kasabada herkesin önceden bildiği bir cinayeti anlatan kısa roman.', note: 'Kısa ama çok etkileyici, bir oturuşta okunuyor.', ...over });
    const approved = (await a.call('POST', '/books', { body: book({ title: 'Kırmızı Pazartesi' }) })).json.book.id;
    const pending = (await a.call('POST', '/books', { body: book({ title: 'Yüzyıllık Yalnızlık', pages: 460 }) })).json.book.id;
    await guest.call('PATCH', `/admin/books/${approved}`, { headers: admin, body: { status: 'approved' } });
    await b.call('PUT', `/books/${approved}/recommendations`, { body: { note: 'Ben de çok sevdim, herkese öneririm.' } });
    const myReview = (await a.call('POST', '/books/dune/reviews', { body: { rating: 5, text: 'Arrakis atmosferi muhteşem.' } })).json.review.id;
    const ecesReview = (await b.call('POST', '/books/dune/reviews', { body: { rating: 4, text: 'Uzun ama değiyor.' } })).json.review.id;
    await a.call('POST', `/reviews/${ecesReview}/helpful`);
    await a.call('PUT', '/shelf/kardan', { body: { status: 'reading', page: 40 } });

    assert.equal((await guest.call('DELETE', '/auth/me', { body: { password: 'cokgizli123' } })).status, 401);
    assert.equal((await a.call('DELETE', '/auth/me', { body: {} })).status, 400);
    assert.equal((await a.call('DELETE', '/auth/me', { body: { password: 'yanlis-sifre' } })).status, 403);
    assert.equal((await a.call('GET', '/auth/me')).json.user.username, 'deniz');

    const del = await a.call('DELETE', '/auth/me', { body: { password: 'cokgizli123' } });
    assert.equal(del.status, 204);
    assert.equal((await a.call('GET', '/auth/me')).json.user, null);
    assert.equal((await guest.call('POST', '/auth/login', { body: { username: 'deniz', password: 'cokgizli123' } })).status, 401);

    const kept = (await guest.call('GET', `/books/${approved}`)).json.book;
    assert.equal(kept.addedBy.displayName, 'Silinmiş okur');
    const recs = (await guest.call('GET', `/books/${approved}/recommendations`)).json.recommendations;
    assert.deepEqual(recs.map((x) => x.user.username), ['ece']);
    assert.equal((await guest.call('GET', `/admin/books?status=pending`, { headers: admin })).json.books.some((x) => x.id === pending), false);
    assert.equal((await guest.call('GET', `/reviews/${myReview}`)).status, 404);
    assert.equal((await guest.call('GET', `/reviews/${ecesReview}`)).json.review.helpful, 0);
    assert.equal((await guest.call('POST', '/auth/login', { body: { username: 'silinmis-okur', password: 'herhangi-bir-sey' } })).status, 401);

    // aynı kullanıcı adıyla yeniden üye olunabilir ve eski rafı görmez
    const again = app.client();
    assert.equal((await again.call('POST', '/auth/register', { body: { username: 'deniz', password: 'yenisifre123' } })).status, 201);
    assert.equal((await again.call('GET', '/shelf')).json.items.length, 0);
    await app.close();
  });
});

describe('ayarlar', () => {
  test('BOOK_APPROVAL=auto ile kitap hemen yayına girer', async () => {
    const app = await start({ bookApproval: 'auto' });
    const a = app.client();
    await a.call('POST', '/auth/register', { body: { username: 'deniz', password: 'cokgizli123' } });
    const res = await a.call('POST', '/books', { body: { title: 'Saatleri Ayarlama Enstitüsü', author: 'Ahmet Hamdi Tanpınar', pages: 380, genre: 'Türk edebiyatı', summary: 'Hayri İrdal\'ın gözünden bürokrasiyi ve modernleşmeyi tiye alan bir roman.', note: 'Türk edebiyatının en zekice yazılmış romanlarından.' } });
    assert.equal(res.json.book.status, 'approved');
    await app.close();
  });

  test('hız sınırı aşılınca 429 ve Retry-After döner', async () => {
    const app = await start({ limits: { ...loadConfig({}).limits, reviews: { max: 2, windowMs: 60_000 } } });
    const a = app.client();
    await a.call('POST', '/auth/register', { body: { username: 'deniz', password: 'cokgizli123' } });
    const body = { rating: 4, text: 'Güzel bir kitap.' };
    assert.equal((await a.call('POST', '/books/dune/reviews', { body })).status, 201);
    assert.equal((await a.call('POST', '/books/dune/reviews', { body })).status, 201);
    const third = await a.call('POST', '/books/dune/reviews', { body });
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) > 0);
    await app.close();
  });

  test('şifre denemeleri IP değiştirilse de hesap başına sınırlanır', async () => {
    const limits = { ...loadConfig({}).limits, auth: { max: 3, windowMs: 60_000 } };
    const app = await start({ trustProxy: 'true', limits });
    const c = app.client();
    await c.call('POST', '/auth/register', { body: { username: 'deniz', password: 'cokgizli123' }, headers: { 'X-Forwarded-For': '10.0.0.1' } });
    const attempt = (ip, username = 'deniz') =>
      c.call('POST', '/auth/login', { body: { username, password: 'yanlis-sifre' }, headers: { 'X-Forwarded-For': ip } });
    for (let i = 2; i <= 4; i++) assert.equal((await attempt(`10.0.0.${i}`)).status, 401);
    assert.equal((await attempt('10.0.0.9')).status, 429);
    assert.equal((await attempt('10.0.0.10', 'baskasi')).status, 401);
    await app.close();
  });

  test('sayfa yalnızca kendi betiğine izin veren güvenlik başlıklarıyla gelir', async () => {
    const app = await start();
    const res = await fetch(app.base.replace(/\/api$/, '/'));
    const csp = res.headers.get('content-security-policy');
    const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const hash = crypto.createHash('sha256').update(script).digest('base64');
    assert.ok(csp.includes(`'sha256-${hash}'`));
    assert.ok(!/script-src[^;]*unsafe-inline/.test(csp));
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    await res.text();
    await app.close();
  });

  test('ADMIN_TOKEN tanımlı değilse moderasyon 503 döner', async () => {
    const app = await start({ adminToken: '' });
    const res = await app.client().call('GET', '/admin/reviews', { headers: { Authorization: 'Bearer x' } });
    assert.equal(res.status, 503);
    await app.close();
  });
});

describe('üyenin rafı', () => {
  let app, a, guest;
  before(async () => {
    app = await start();
    a = app.client(); guest = app.client();
    await a.call('POST', '/auth/register', { body: { username: 'deniz', password: 'cokgizli123' } });
  });
  after(() => app.close());

  test('raf giriş gerektirir', async () => {
    assert.equal((await guest.call('GET', '/shelf')).status, 401);
    assert.equal((await guest.call('PUT', '/shelf/dune', { body: { status: 'want' } })).status, 401);
  });

  test('boş raf ve varsayılan okuma hızı', async () => {
    const res = await a.call('GET', '/shelf');
    assert.deepEqual(res.json.items, []);
    assert.deepEqual(res.json.settings, { pagesPerDay: 30, pagesPerHour: 40 });
  });

  test('kitap rafa eklenir, güncellenir ve kaldırılır', async () => {
    const put = await a.call('PUT', '/shelf/kardan', { body: { status: 'reading', page: 140 } });
    assert.equal(put.status, 200);
    assert.equal(put.json.item.page, 140);
    const done = await a.call('PUT', '/shelf/kardan', { body: { status: 'done', rating: 5, page: 520, finishedAt: '2026-12-01' } });
    assert.equal(done.json.item.status, 'done');
    assert.equal(done.json.item.rating, 5);
    const bad = await a.call('PUT', '/shelf/kardan', { body: { status: 'bitti', rating: 7 } });
    assert.deepEqual(bad.json.error.details.map((d) => d.field).sort(), ['rating', 'status']);
    assert.equal((await a.call('DELETE', '/shelf/kardan')).status, 204);
    assert.equal((await a.call('DELETE', '/shelf/kardan')).status, 404);
  });

  test('cihazdaki raf hesaba taşınır, hesaptakine dokunulmaz', async () => {
    await a.call('PUT', '/shelf/dune', { body: { status: 'done', rating: 4 } });
    const res = await a.call('POST', '/shelf/import', {
      body: { items: [
        { bookId: 'dune', status: 'want' },
        { bookId: 'kurt', status: 'done', rating: 5 },
        { bookId: 'aklindan', status: 'reading', page: 50 },
        { bookId: 'o-olmayan-kitap', status: 'want' },
      ] },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.imported, 2);
    const dune = res.json.items.find((i) => i.bookId === 'dune');
    assert.equal(dune.status, 'done');
    assert.equal(dune.rating, 4);
    assert.equal(res.json.items.length, 3);
  });

  test('olmayan bir bitiş tarihi reddedilir, büyük raf listesi taşınabilir', async () => {
    const bad = await a.call('PUT', '/shelf/dune', { body: { status: 'done', finishedAt: '2026-02-30' } });
    assert.equal(bad.status, 400);
    const ids = ['kardan', 'dune', 'kuzular', 'marsli', 'orient', '1984', 'simyaci', 'satranc', 'sucveceza', 'ripley'];
    const items = Array.from({ length: 200 }, (_, i) => ({ bookId: `${ids[i % ids.length]}-${i}`.slice(0, 60), status: 'want', rating: 0, page: 0, finishedAt: null }));
    const c = app.client();
    const res = await c.call('POST', '/auth/register', { body: { username: 'buyukraf', password: 'cokgizli789' } });
    assert.equal(res.status, 201);
    const imp = await c.call('POST', '/shelf/import', { body: { items } });
    assert.equal(imp.status, 200);
    assert.equal(imp.json.imported, 200);
  });

  test('okuma hızı kaydedilir ve doğrulanır', async () => {
    const ok = await a.call('PUT', '/settings', { body: { pagesPerDay: 45, pagesPerHour: 50 } });
    assert.deepEqual(ok.json.settings, { pagesPerDay: 45, pagesPerHour: 50 });
    assert.equal((await a.call('PUT', '/settings', { body: { pagesPerDay: 0, pagesPerHour: 50 } })).status, 400);
    assert.equal((await a.call('GET', '/shelf')).json.settings.pagesPerDay, 45);
  });

  test('raf başka üyeye görünmez', async () => {
    const b = app.client();
    await b.call('POST', '/auth/register', { body: { username: 'ece', password: 'cokgizli456' } });
    assert.deepEqual((await b.call('GET', '/shelf')).json.items, []);
  });
});
