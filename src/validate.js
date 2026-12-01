import { badRequest } from './errors.js';

const BOOK_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
export const GENRES = ['Polisiye', 'Gerilim', 'Klasik', 'Türk edebiyatı', 'Distopya', 'Bilimkurgu', 'Fantastik', 'Roman', 'Diğer'];

// Satır sonu ve sekme dışındaki kontrol karakterlerini temizler.
const clean = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
const oneLine = (s) => clean(s).replace(/\s+/g, ' ').trim();
const multiLine = (s) => clean(s).replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

const TR = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u', ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', ł: 'l', đ: 'd' };
const ascii = (s) =>
  String(s)
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîûøæœßłđ]/g, (c) => TR[c])
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

export const slugify = (s) => ascii(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
// Aynı kitabın farklı yazımlarını (büyük/küçük harf, Türkçe karakter, noktalama) tek anahtarda toplar.
export const normKey = (title, author) => `${ascii(title).replace(/[^a-z0-9]/g, '')}|${ascii(author).replace(/[^a-z0-9]/g, '')}`;

export function parseBookId(value) {
  if (typeof value !== 'string' || !BOOK_ID.test(value)) {
    throw badRequest('Geçersiz kitap kimliği. Küçük harf, rakam ve tire kullanılabilir (en fazla 60 karakter).');
  }
  return value;
}

export function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) throw badRequest('Geçersiz kimlik.');
  return id;
}

export function parseListQuery(query) {
  const sort = query.sort === 'helpful' ? 'helpful' : 'new';
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  const offset = Math.max(0, Number.parseInt(query.offset, 10) || 0);
  return { sort, limit, offset };
}

function collect(build) {
  const details = [];
  const add = (field, message) => details.push({ field, message });
  const out = build(add);
  if (details.length) throw badRequest('Gönderilen bilgiler geçersiz.', details);
  return out;
}

export function validateReview(input) {
  const body = input && typeof input === 'object' ? input : {};
  return collect((add) => {
    const { rating } = body;
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) add('rating', 'Puan 1 ile 5 arasında bir tam sayı olmalı.');
    let text = '';
    if (typeof body.text !== 'string') add('text', 'Yorum metni gerekli.');
    else {
      text = multiLine(body.text);
      if (text.replace(/\s/g, '').length < 3) add('text', 'Yorum en az 3 karakter olmalı.');
      if (text.length > 1200) add('text', 'Yorum en fazla 1200 karakter olabilir.');
    }
    if (body.spoiler != null && typeof body.spoiler !== 'boolean') add('spoiler', 'spoiler alanı true ya da false olmalı.');
    return { rating, text, spoiler: body.spoiler === true };
  });
}

export function validateStatus(input, allowed = ['visible', 'hidden']) {
  const status = input && input.status;
  if (!allowed.includes(status)) {
    throw badRequest(`Durum şunlardan biri olmalı: ${allowed.join(', ')}.`, [{ field: 'status', message: 'Geçersiz durum.' }]);
  }
  return status;
}

export function validateRegister(input) {
  const body = input && typeof input === 'object' ? input : {};
  return collect((add) => {
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    if (!/^[a-z0-9_.]{3,24}$/.test(username)) add('username', 'Kullanıcı adı 3–24 karakter olmalı; küçük harf, rakam, nokta ve alt çizgi kullanılabilir.');
    let displayName = typeof body.displayName === 'string' ? oneLine(body.displayName) : '';
    if (!displayName) displayName = username;
    if (displayName.length > 40) add('displayName', 'Görünen ad en fazla 40 karakter olabilir.');
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8) add('password', 'Şifre en az 8 karakter olmalı.');
    if (password.length > 128) add('password', 'Şifre en fazla 128 karakter olabilir.');
    return { username, displayName, password };
  });
}

export function validateLogin(input) {
  const body = input && typeof input === 'object' ? input : {};
  return collect((add) => {
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username) add('username', 'Kullanıcı adı gerekli.');
    if (!password) add('password', 'Şifre gerekli.');
    return { username, password: password.slice(0, 128) };
  });
}

export function validateNote(input) {
  const body = input && typeof input === 'object' ? input : {};
  return collect((add) => {
    const note = typeof body.note === 'string' ? multiLine(body.note) : '';
    if (note.length < 10) add('note', 'Tavsiye notu en az 10 karakter olmalı.');
    if (note.length > 500) add('note', 'Tavsiye notu en fazla 500 karakter olabilir.');
    return note;
  });
}

export function validateBook(input) {
  const body = input && typeof input === 'object' ? input : {};
  return collect((add) => {
    const title = typeof body.title === 'string' ? oneLine(body.title) : '';
    if (!title) add('title', 'Kitap adı gerekli.');
    else if (title.length > 120) add('title', 'Kitap adı en fazla 120 karakter olabilir.');
    const author = typeof body.author === 'string' ? oneLine(body.author) : '';
    if (!author) add('author', 'Yazar adı gerekli.');
    else if (author.length > 80) add('author', 'Yazar adı en fazla 80 karakter olabilir.');
    let year = null;
    if (body.year != null && body.year !== '') {
      if (!Number.isInteger(body.year) || body.year < -3000 || body.year > new Date().getFullYear() + 1) add('year', 'Yıl geçerli bir tam sayı olmalı.');
      else year = body.year;
    }
    const { pages } = body;
    if (!Number.isInteger(pages) || pages < 1 || pages > 5000) add('pages', 'Sayfa sayısı 1 ile 5000 arasında olmalı.');
    const genre = body.genre;
    if (!GENRES.includes(genre)) add('genre', `Tür şunlardan biri olmalı: ${GENRES.join(', ')}.`);
    const summary = typeof body.summary === 'string' ? multiLine(body.summary) : '';
    if (summary.length < 20) add('summary', 'Spoilersız tanıtım en az 20 karakter olmalı.');
    if (summary.length > 800) add('summary', 'Tanıtım en fazla 800 karakter olabilir.');
    let coverId = null;
    if (body.coverId != null && body.coverId !== '') {
      if (!Number.isInteger(body.coverId) || body.coverId < 1) add('coverId', 'Kapak numarası pozitif bir tam sayı olmalı.');
      else coverId = body.coverId;
    }
    const note = typeof body.note === 'string' ? multiLine(body.note) : '';
    if (note.length < 10) add('note', 'Neden tavsiye ettiğini en az 10 karakterle yaz.');
    if (note.length > 500) add('note', 'Tavsiye notu en fazla 500 karakter olabilir.');
    return { title, author, year, pages, genre, summary, coverId, note };
  });
}

const SHELF = ['want', 'reading', 'done'];
// Gerçekten var olan bir tarih mi? (2026-02-30 gibi tarihleri reddeder)
function isValidIsoDate(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?$/.exec(str);
  if (!m) return false;
  const [, y, mo, d] = m.map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function shelfItem(body, add, prefix = '') {
  const status = body.status;
  if (!SHELF.includes(status)) add(`${prefix}status`, 'Durum want, reading ya da done olmalı.');
  const rating = body.rating == null ? 0 : body.rating;
  if (!Number.isInteger(rating) || rating < 0 || rating > 5) add(`${prefix}rating`, 'Puan 0 ile 5 arasında bir tam sayı olmalı.');
  const page = body.page == null ? 0 : body.page;
  if (!Number.isInteger(page) || page < 0 || page > 5000) add(`${prefix}page`, 'Sayfa 0 ile 5000 arasında bir tam sayı olmalı.');
  let finishedAt = null;
  if (body.finishedAt != null && body.finishedAt !== '') {
    if (typeof body.finishedAt !== 'string' || !isValidIsoDate(body.finishedAt)) add(`${prefix}finishedAt`, 'Bitiş tarihi geçerli bir YYYY-AA-GG tarihi olmalı.');
    else finishedAt = body.finishedAt;
  }
  return { status, rating, page, finishedAt };
}

export function validateShelfItem(input) {
  const body = input && typeof input === 'object' ? input : {};
  return collect((add) => shelfItem(body, add));
}

export function validateShelfImport(input) {
  const items = input && Array.isArray(input.items) ? input.items : null;
  return collect((add) => {
    if (!items) { add('items', 'items bir dizi olmalı.'); return []; }
    if (items.length > 500) add('items', 'Tek seferde en fazla 500 kitap taşınabilir.');
    return items.slice(0, 500).map((it, i) => {
      const body = it && typeof it === 'object' ? it : {};
      if (typeof body.bookId !== 'string' || !BOOK_ID.test(body.bookId)) add(`items[${i}].bookId`, 'Geçersiz kitap kimliği.');
      return { bookId: body.bookId, ...shelfItem(body, add, `items[${i}].`) };
    });
  });
}

export function validateSettings(input) {
  const body = input && typeof input === 'object' ? input : {};
  return collect((add) => {
    const { pagesPerDay, pagesPerHour } = body;
    if (!Number.isInteger(pagesPerDay) || pagesPerDay < 1 || pagesPerDay > 500) add('pagesPerDay', 'Günlük sayfa 1 ile 500 arasında olmalı.');
    if (!Number.isInteger(pagesPerHour) || pagesPerHour < 5 || pagesPerHour > 200) add('pagesPerHour', 'Saatlik sayfa 5 ile 200 arasında olmalı.');
    return { pagesPerDay, pagesPerHour };
  });
}
