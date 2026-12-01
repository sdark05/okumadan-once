# Okumadan Önce

Kitap okumak isteyenler için bir **ön gösterim sitesi** ve onu besleyen **REST API**.
Her kitap için spoiler içermeyen tanıtım, karakterler, editör değerlendirmesi, his profili ve okuma planı bulunur.
Üyeler kütüphanede olmayan kitapları ekleyebilir, sevdikleri kitaplara tavsiye notu bırakabilir ve yorum yazabilir; böylece okurlar birbirine kitap kazandırır.

- **Frontend:** Tek sayfalık, bağımlılıksız HTML/CSS/JavaScript (`public/index.html`)
- **Backend:** Node.js + Express 5, REST API
- **Veritabanı:** SQLite uyumlu libSQL (`@libsql/client`): bilgisayarında yerel dosya, yayında ücretsiz [Turso](https://turso.tech) veritabanı
- **Testler:** Node'un yerleşik test koşucusu (`node:test`), ek bağımlılık yok

## Özellikler

**Site**
- Kapakları Open Library'den gelen katalog, 3D öne çıkan kitap bölümü ve tür rafları
- Kitap sayfası: “Okumadan önce bil”, okur tavsiyeleri, editörün gözünden, his profili, ödüller ve uyarlamalar, yazar hakkında, okur yorumları
- **Kitap öner:** Open Library'de arayıp bilgileri ve kapağı otomatik doldurma, kütüphanede zaten olan kitap için uyarı
- **Profilim:** üyelik, eklediğin kitapların onay durumu, tavsiyelerin ve yorumların; şifreyle onaylanan **hesabımı sil** (KVKK: kişisel veriler kalıcı silinir)
- **Rafım hesaba bağlı:** okuyacakların, okudukların, puanların, sayfa ilerlemen ve okuma hızın her cihazda aynı; giriş yapınca cihazdaki raf hesaba taşınır
- **Telefona kurulabilir (PWA):** ana ekrana simge, tam ekran açılış, internet yokken açılan uygulama kabuğu ve önbellekteki kapaklar
- Keşfet: okurların eklediği yeni kitaplar, en çok tavsiye edilenler, okurların en sevdikleri
- “Ne okusam?” sihirbazı ve kütüphaneci, Rafım (okuma ilerlemesi, seri takibi, bitiş tarihi)
- Yönetim (`#yonetim` adresi, menüde görünmez, `ADMIN_TOKEN` ile girilir): **moderasyon** (bekleyen kitapları onayla/reddet, yorumları gizle/sil); “Gelişmiş” bölümünde kataloğu yalnızca o tarayıcıda düzenleme

**API**
- Üyelik: kayıt, giriş, çıkış; şifreler `scrypt` ile özetlenir, oturum `HttpOnly` + `SameSite=Lax` çerezde
- Okurların eklediği kitaplar: doğrulama, aynı kitabın farklı yazımlarını yakalayan tekrar kontrolü, onay akışı (`BOOK_APPROVAL`)
- Tavsiye notları: her üye bir kitaba bir not; güncelleme ve silme; en çok tavsiye edilenler listesi
- Üyenin rafı ve okuma hızı ayarı; misafir rafını hesaba taşıma (hesaptakine dokunmadan)
- Yorumlar: üyeye bağlı, en yeni/en faydalı sıralama, puan ortalaması ve dağılımı, “faydalı” oyu
- Yönetici moderasyonu (`Authorization: Bearer <ADMIN_TOKEN>`)
- Alan bazında doğrulama hataları, kullanıcı/IP başına hız sınırı, başka sitelerden gelen değişiklik isteklerine karşı Origin kontrolü, istek günlüğü, tek tip JSON hata biçimi
- Şifre denemeleri IP'nin yanında **hesap başına** da sınırlanır (proxy başlığıyla IP değiştirmek işe yaramaz); yeni kayıtlar için site geneli saatlik üst sınır; yönetici uçlarında istek sınırı
- Güvenlik başlıkları: yalnızca sayfanın kendi betiğine (SHA-256 özetiyle) izin veren Content-Security-Policy, HTTPS'te HSTS, `nosniff`, çerçeveleme koruması
- IP adresleri veritabanında açık tutulmaz; yalnızca tuzlu SHA-256 özetleri saklanır

## Kurulum

Gereksinim: **Node.js 22.9 veya üstü** (`node -v` ile kontrol et; Node 22 ya da 24 LTS).

```bash
npm install
cp .env.example .env        # Windows PowerShell: copy .env.example .env
npm start
```

Tarayıcıda **http://localhost:3000** adresini aç. Site ve API aynı sunucudan çalışır; `DATABASE_URL` boşsa veriler `data/okumadan.db` dosyasına kaydedilir.
Geliştirirken dosya değişince otomatik yeniden başlatmak için: `npm run dev`

**İlk kullanım:** Siteden üye ol, “Kitap öner” ile bir kitap ekle. Ardından **http://localhost:3000/#yonetim** adresine `.env` dosyandaki `ADMIN_TOKEN` ile girip kitabı onayla (Yönetim sayfası menüde görünmez).

> Site API'ye ulaşamazsa (örneğin `index.html` dosyası doğrudan açılırsa) üyelik ve kitap önerme bölümleri bunu belirtir; yorumlar tarayıcıda saklanır.

## Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `PORT` | `3000` | Sunucu portu |
| `DATABASE_URL` | boş | Turso adresi (`libsql://…turso.io`). Boşsa yerel dosya kullanılır |
| `DATABASE_AUTH_TOKEN` | boş | Turso erişim anahtarı |
| `DB_PATH` | `data/okumadan.db` | `DATABASE_URL` boşken kullanılan yerel SQLite dosyası |
| `ADMIN_TOKEN` | boş | Moderasyon anahtarı; boşsa yönetici uçları `503` döner |
| `BOOK_APPROVAL` | `manual` | `manual`: okur kitapları onaydan sonra yayında; `auto`: hemen yayında |
| `HASH_SALT` | `okumadan-once` | IP özetleri için tuz; yayında değiştir |
| `COOKIE_SECURE` | `auto` | Oturum çerezinin `Secure` olması (`auto` HTTPS'te açar) |
| `CORS_ORIGINS` | boş | Site başka bir adresteyse izin verilen adresler (virgülle) |
| `TRUST_PROXY` | boş | Render/Railway gibi bir proxy arkasında `true` yap (ya da proxy sayısını rakamla ver) |
| `REVIEW_LIMIT` / `VOTE_LIMIT` / `AUTH_LIMIT` / `REC_LIMIT` | `5` / `30` / `10` / `20` | 10 dakikadaki en fazla istek |
| `BOOK_LIMIT` | `5` | Bir üyenin saatte ekleyebileceği en fazla kitap |
| `SHELF_LIMIT` | `300` | Raf ve ayar güncellemeleri için 10 dakikadaki en fazla istek |
| `SIGNUP_LIMIT` | `50` | Tüm site için saatte en fazla yeni kayıt |
| `ADMIN_LIMIT` | `200` | Yönetici uçlarına 10 dakikada IP başına en fazla istek |
| `LOG_LEVEL` | `info` | `silent` ile istek günlüğü kapanır |

## API

Tüm uçlar `/api` altındadır. 🔒 işaretli uçlar giriş gerektirir (oturum çerezi), 🛡️ işaretliler yönetici anahtarı ister. Hatalar her zaman şu biçimde döner:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Gönderilen bilgiler geçersiz.", "details": [{ "field": "pages", "message": "Sayfa sayısı 1 ile 5000 arasında olmalı." }] } }
```

**Üyelik**

| Yöntem | Uç nokta | Açıklama |
|---|---|---|
| POST | `/api/auth/register` | `{ username, displayName?, password }` → `201`, oturum açar |
| POST | `/api/auth/login` | `{ username, password }` → `200` |
| POST | `/api/auth/logout` | `204` |
| GET | `/api/auth/me` | `{ user }` ya da `{ user: null }` |
| GET | `/api/auth/me/activity` 🔒 | Eklediğin kitaplar (durumlarıyla), tavsiyelerin, yorumların |
| DELETE | `/api/auth/me` 🔒 | `{ password }` → `204`. Hesabı ve kişisel verileri siler (raf, ayarlar, yorumlar, tavsiyeler, oylar, onaylanmamış kitap önerileri); yayındaki kitap önerileri “Silinmiş okur” adıyla kalır. Yanlış şifre `403` |

**Okurların eklediği kitaplar ve tavsiyeler**

| Yöntem | Uç nokta | Açıklama |
|---|---|---|
| GET | `/api/books` | Yayındaki okur kitapları |
| GET | `/api/books/:bookId` | Tek okur kitabı (onay bekleyeni yalnızca ekleyen görür) |
| POST | `/api/books` 🔒 | `{ title, author, year?, pages, genre, summary, coverId?, note }` → `201`; aynı kitap varsa `409` ve `existingId` |
| GET | `/api/books/:bookId/recommendations` | Tavsiye notları ve sayısı |
| PUT | `/api/books/:bookId/recommendations` 🔒 | `{ note }`; ilk kez `201`, güncelleme `200` |
| DELETE | `/api/books/:bookId/recommendations` 🔒 | Kendi tavsiyeni kaldır, `204` |
| GET | `/api/recommendations` | En çok tavsiye edilenler (`top`) ve son tavsiyeler (`latest`) |

**Rafım** 🔒

| Yöntem | Uç nokta | Açıklama |
|---|---|---|
| GET | `/api/shelf` | Raftaki kitaplar ve okuma hızı ayarı |
| PUT | `/api/shelf/:bookId` | `{ status: "want" \| "reading" \| "done", rating?, page?, finishedAt? }` |
| DELETE | `/api/shelf/:bookId` | Kitabı raftan kaldır, `204` |
| POST | `/api/shelf/import` | `{ items: [...] }`; cihazdaki rafı hesaba taşır, hesapta olan kitaplara dokunmaz |
| GET / PUT | `/api/settings` | `{ pagesPerDay, pagesPerHour }` |

**Yorumlar**

| Yöntem | Uç nokta | Açıklama |
|---|---|---|
| GET | `/api/books/:bookId/reviews?sort=new\|helpful&limit=20&offset=0` | Yorumlar ve puan özeti |
| POST | `/api/books/:bookId/reviews` 🔒 | `{ rating, text, spoiler? }` → `201` |
| GET | `/api/reviews/:id` | Tek yorum |
| DELETE | `/api/reviews/:id` 🔒 | Yalnızca yorumu yazan üye, `204` |
| POST | `/api/reviews/:id/helpful` | Faydalı oyu: `201` yeni, `200` zaten oy verilmiş |
| GET | `/api/ratings` | Tüm kitapların okur puanı |
| GET | `/api/health` | Sağlık kontrolü ve onay ayarı |

**Moderasyon** 🛡️

| Yöntem | Uç nokta | Açıklama |
|---|---|---|
| GET | `/api/admin/books?status=pending\|approved\|rejected` | Okur kitapları (ekleyenin tavsiye notuyla) |
| PATCH | `/api/admin/books/:id` | `{ status: "approved" \| "rejected" \| "pending" }` |
| DELETE | `/api/admin/books/:id` | Kitabı tavsiye ve yorumlarıyla siler |
| GET | `/api/admin/reviews?status=visible\|hidden` | Yorumlar |
| PATCH | `/api/admin/reviews/:id` | `{ status: "hidden" \| "visible" }` |
| DELETE | `/api/admin/reviews/:id` | Kalıcı sil |

**Durum kodları:** `400` doğrulama ya da bozuk JSON, `401` giriş gerekli ya da hatalı bilgiler, `403` yetki yok ya da izin verilmeyen Origin, `404` kayıt yok, `409` aynı kullanıcı adı ya da aynı kitap, `413` çok büyük gövde, `429` hız sınırı (`Retry-After` ile), `503` moderasyon kapalı.

Sitenin kendi kataloğundaki kitapların kimlikleri (`kardan`, `dune`…) sitededir; okurların eklediği kitapların kimlikleri `o-` ile başlar (`o-kirmizi-pazartesi`). Tavsiye ve yorum uçları ikisini de kabul eder.

## Veritabanı şeması

```mermaid
erDiagram
    users ||--o{ sessions : "oturumlar"
    users ||--o{ books : "ekler"
    users ||--o{ recommendations : "tavsiye eder"
    users ||--o{ reviews : "yazar"
    users ||--o{ shelf_items : "rafı"
    users ||--|| user_settings : "okuma hızı"
    reviews ||--o{ review_votes : "faydalı oyları"
    users {
        INTEGER id PK
        TEXT username "UNIQUE, büyük/küçük harf duyarsız"
        TEXT display_name
        TEXT password_hash "scrypt"
        TEXT created_at
    }
    sessions {
        TEXT token_hash PK "SHA-256"
        INTEGER user_id FK
        TEXT expires_at
    }
    books {
        TEXT id PK "o-..."
        TEXT title
        TEXT author
        INTEGER year
        INTEGER pages
        TEXT genre
        TEXT summary
        INTEGER cover_id "Open Library"
        TEXT norm_key "UNIQUE, tekrar kontrolü"
        TEXT status "pending / approved / rejected"
        INTEGER added_by FK
    }
    recommendations {
        INTEGER id PK
        TEXT book_id "UNIQUE(book_id, user_id)"
        INTEGER user_id FK
        TEXT note
    }
    reviews {
        INTEGER id PK
        TEXT book_id
        INTEGER user_id FK
        INTEGER rating "1-5"
        TEXT body
        INTEGER spoiler
        TEXT status "visible / hidden"
    }
    review_votes {
        INTEGER review_id PK,FK
        TEXT voter_hash PK
    }
    shelf_items {
        INTEGER user_id PK,FK
        TEXT book_id PK
        TEXT status "want / reading / done"
        INTEGER rating "0-5"
        INTEGER page
        TEXT finished_at
    }
    user_settings {
        INTEGER user_id PK,FK
        INTEGER pages_per_day
        INTEGER pages_per_hour
    }
```

Uygulanan şema sürümleri `schema_migrations` tablosunda tutulur; `src/db.js` içindeki migration'lar sunucu açılırken sırayla ve her biri tek seferde (atomik) uygulanır. Aynı kod yerel dosyada da Turso'da da çalışır. Önceki sürümün (`node:sqlite`) oluşturduğu bir veritabanı dosyası da otomatik tanınır ve yükseltilir.

Turso'da yabancı anahtar zincirlemesine güvenilmez: bir kitap ya da yorum silinince bağlı tavsiyeler, yorumlar, oylar ve raf kayıtları `src/repo.js` içinde aynı işlemde açıkça silinir.

## Proje yapısı

```
okumadan-once/
├── public/index.html          # Site (tek dosya)
├── src/
│   ├── server.js              # Sunucuyu başlatır, düzgün kapanış
│   ├── app.js                 # Express uygulaması (testlerde de kullanılır)
│   ├── config.js              # Ortam değişkenleri
│   ├── db.js                  # libSQL bağlantısı (yerel dosya ya da Turso) ve migration'lar
│   ├── repo.js                # Veri erişim katmanı (tüm SQL burada)
│   ├── auth.js                # Şifre özetleme, oturum çerezi, giriş kontrolü
│   ├── validate.js            # Girdi doğrulama, tekrar kontrolü için normalleştirme
│   ├── security.js            # Özetleme yardımcıları
│   ├── errors.js              # HttpError ve hata ara katmanı
│   ├── middleware/            # logger, rateLimit, cors, origin kontrolü, yönetici kontrolü
│   └── routes/                # auth.js, books.js, reviews.js, shelf.js, admin.js
├── public/manifest.webmanifest, public/sw.js, public/icons/   # telefona kurulum (PWA)
├── test/api.test.js           # 33 API testi
├── render.yaml                # Render'a tek tıkla kurulum (Blueprint)
├── YAYINA-ALMA.md             # GitHub + Turso + Render adım adım rehber
└── postman/okumadan-once.postman_collection.json
```

## Testler

```bash
npm test
```

Testler bellek içi veritabanıyla kendi sunucularını açar ve birden çok üyeyi taklit eder: kayıt/giriş/çıkış, Origin kontrolü, yorum yetkileri, kitap ekleme ve tekrar kontrolü, onay akışı, tavsiyeler, raf ve ayar senkronu, moderasyon, hız sınırı ve 404 durumları.

## Postman

`postman/okumadan-once.postman_collection.json` dosyasını Postman'e içe aktar ve klasörleri sırayla çalıştır. Postman oturum çerezini kendisi saklar; “Kitap ekle” isteği dönen `bookId` değerini, “Yorum ekle” isteği `reviewId` değerini koleksiyon değişkenlerine kaydeder. Moderasyon istekleri için `adminToken` değişkenini `.env` dosyandaki değerle değiştir.

## Telefona kurulum (PWA)

Site bir Progressive Web App'tir. Yayındaki adresi (HTTPS gerekir; `localhost` da çalışır) telefonda açınca:
- **Android (Chrome):** sayfanın altındaki “Uygulama olarak yükle” düğmesi ya da menüdeki “Uygulamayı yükle”.
- **iPhone (Safari):** Paylaş düğmesi → “Ana Ekrana Ekle”.

Uygulama ana ekrandan tam ekran açılır. Service worker sayfayı ve son 300 kapağı önbelleğe alır; API istekleri her zaman ağdan gider.

## Yayına alma

Adım adım rehber: **[YAYINA-ALMA.md](YAYINA-ALMA.md)** (GitHub'a yükleme, ücretsiz Turso veritabanı, Render'a kurulum, telefona ekleme).

Kısaca:
- Site ve API tek bir Node sunucusundan çıkar; `render.yaml` sayesinde Render'da **New → Blueprint** ile kurulur.
- Render'ın ücretsiz planında dosya sistemi kalıcı değildir; bu yüzden veriler Turso'da tutulur (`DATABASE_URL`, `DATABASE_AUTH_TOKEN`).
- Proxy arkasında `TRUST_PROXY=true` gerekir (Blueprint bunu ayarlar); aksi halde hız sınırı tüm istekleri tek IP sanır. Render gelen `X-Forwarded-For` başlığını temizlemediği için IP taklit edilebilir; bu yüzden şifre denemeleri ayrıca hesap başına sınırlanır.
- `ADMIN_TOKEN` ve `HASH_SALT` değerlerini Render rastgele üretir.

## Notlar

- Kapak görselleri ve kitap arama [Open Library](https://openlibrary.org) API'lerinden gelir.
- Sitenin kendi kataloğundaki bilgiler ve editör değerlendirmeleri örnek içeriktir; Yönetim sayfasından düzenlenebilir. Sayfa sayıları yaklaşıktır.
- Yorum ve tavsiye bölümleri boş başlar; sitede uydurma kullanıcı içeriği yoktur.
