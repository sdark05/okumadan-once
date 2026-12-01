# Okumadan Önce'yi yayına alma

Bu rehberin sonunda site herkese açık bir adreste (`https://okumadan-once.onrender.com` gibi) çalışır, üyeler ve rafları kalıcı bir veritabanında saklanır ve site telefona uygulama gibi eklenebilir. Üç ücretsiz hesap gerekir: **GitHub**, **Turso** ve **Render**.

| Ne | Nerede | Neden |
|---|---|---|
| Kod | GitHub | Render kodu buradan alır; her `git push` sonrası site kendini günceller |
| Veritabanı | Turso (ücretsiz plan) | Render'ın ücretsiz sunucusunda dosyalar kalıcı değildir; üyeler ve raflar Turso'da durur |
| Sunucu | Render (ücretsiz plan) | Siteyi ve API'yi tek adresten yayınlar |

Toplam süre: yaklaşık 20–30 dakika.

---

## 0. Önce kendi bilgisayarında dene (isteğe bağlı)

Zip'i bir klasöre aç, o klasörde bir terminal aç:

```bash
npm install
npm start
```

**http://localhost:3000** açılıyorsa her şey hazır. `Ctrl + C` ile durdur.

---

## 1. Kodu GitHub'a yükle

**1.1** Bilgisayarında Git kurulu mu bak: `git --version`. Hata verirse [git-scm.com](https://git-scm.com/downloads) adresinden kur (Windows'ta varsayılan seçeneklerle ilerleyebilirsin).

**1.2** Git'e kendini bir kez tanıt (daha önce yaptıysan atla):

```bash
git config --global user.name "Adın Soyadın"
git config --global user.email "github-epostan@ornek.com"
```

**1.3** [github.com/new](https://github.com/new) adresinde yeni bir depo oluştur:
- **Repository name:** `okumadan-once`
- Public ya da Private, ikisi de olur (portfolyonda göstereceksen Public).
- “Add a README file”, “.gitignore” ve “license” seçeneklerini **işaretleme**; depo boş olmalı.

**1.4** Zip'i açtığın klasörde terminali aç ve sırayla çalıştır (`KULLANICI_ADIN` yerine GitHub kullanıcı adını yaz):

```bash
git init
git add .
git commit -m "Okumadan Önce: ilk sürüm"
git branch -M main
git remote add origin https://github.com/KULLANICI_ADIN/okumadan-once.git
git push -u origin main
```

İlk `push` sırasında GitHub giriş penceresi açılabilir; GitHub hesabınla onayla.

**1.5** GitHub'da depoyu yenile; `src`, `public`, `render.yaml` gibi dosyaları görmelisin. `node_modules`, `data` ve `.env` **görünmemeli** (`.gitignore` bunları dışarıda tutar). `.env` dosyasını asla GitHub'a yükleme.

---

## 2. Turso'da ücretsiz veritabanı aç

**Kolay yol: web paneli**

1. [turso.tech](https://turso.tech) adresinde ücretsiz hesap aç (GitHub ile giriş yapabilirsin; kredi kartı gerekmez).
2. Panelde yeni bir veritabanı oluştur. Ad: `okumadan-once`. Konum olarak sana ve Render'a yakın bir Avrupa bölgesi seç (Render servisi Frankfurt'ta kurulacak).
3. Veritabanının sayfasında iki bilgiyi al ve bir kenara not et:
   - **Bağlantı adresi (URL):** `libsql://okumadan-once-kullaniciadin.turso.io` gibi, `libsql://` ile başlar.
   - **Erişim anahtarı (token):** aynı sayfadan yeni bir token oluştur. Okuma ve yazma yetkili olmalı; mümkünse süresiz seç. Uzun bir metindir (`eyJ...` ile başlar).

**Alternatif: komut satırı** (macOS, Linux ya da Windows'ta WSL içinde)

```bash
turso auth signup                       # ya da: turso auth login
turso db create okumadan-once
turso db show okumadan-once --url       # bağlantı adresi
turso db tokens create okumadan-once    # erişim anahtarı
```

> Tabloları elle oluşturmana gerek yok: sunucu ilk açıldığında gerekli tabloları kendisi kurar.

---

## 3. Render'da yayına al

**3.1** [render.com](https://render.com) adresinde **GitHub ile** ücretsiz hesap aç. Render, GitHub depolarına erişim izni isteyecek; `okumadan-once` deposuna izin ver.

**3.2** Render panelinde **New → Blueprint**'i seç ve `okumadan-once` deposunu bağla. Render, depodaki `render.yaml` dosyasını okuyup servisi ücretsiz planla kendisi tanımlar.

**3.3** Render senden iki değer isteyecek; Turso'dan aldıklarını yapıştır:

| Değişken | Değer |
|---|---|
| `DATABASE_URL` | `libsql://okumadan-once-kullaniciadin.turso.io` |
| `DATABASE_AUTH_TOKEN` | Turso'da oluşturduğun token |

Diğer ayarlar (`ADMIN_TOKEN`, `HASH_SALT`, `TRUST_PROXY`, `COOKIE_SECURE`, `BOOK_APPROVAL`) `render.yaml` içinde hazır; `ADMIN_TOKEN` ve `HASH_SALT` için Render uzun, rastgele değerler üretir.

**3.4** Onayla ve kurulumun bitmesini bekle (birkaç dakika). Servisin **Logs** sekmesinde şu satırları görmelisin:

```
Okumadan Önce çalışıyor: http://localhost:10000
Veritabanı: libsql://okumadan-once-kullaniciadin.turso.io
```

(`.env not found` uyarısı normaldir; Render'da ayarlar `.env` dosyasından değil panelden gelir.)

**3.5** Sitenin adresi servis sayfasının üstünde yazar (`https://okumadan-once.onrender.com` gibi; ad alınmışsa sonuna birkaç harf eklenir). Kontrol için `https://ADRESIN/api/health` açılınca `{"ok":true,...}` görmelisin.

**3.6 Yönetici anahtarı:** Render'da servis → **Environment** sekmesinde `ADMIN_TOKEN` değerini göster ve kopyala. Yönetim sayfası menüde görünmez; adresin sonuna `#yonetim` ekleyerek gir (`https://ADRESIN/#yonetim`) ve bu anahtarı yaz. Buradan okurların eklediği kitapları onaylar, yorumları yönetirsin. Bu anahtarı kimseyle paylaşma.

**3.7 İlk deneme:** Sitede üye ol, Rafım'a birkaç kitap ekle, sonra telefondan aynı hesapla gir; rafın orada da görünmeli. “Kitap öner” ile bir kitap ekleyip `#yonetim` sayfasından onayla.

---

## 4. Telefona uygulama olarak ekle

Yayındaki adresi telefonda aç:
- **Android (Chrome):** sayfanın altındaki **“Uygulama olarak yükle”** düğmesi ya da Chrome menüsü → **Uygulamayı yükle / Ana ekrana ekle**.
- **iPhone (Safari):** **Paylaş** düğmesi → **Ana Ekrana Ekle**.

Simgeye dokununca site tam ekran, uygulama gibi açılır.

---

## 5. Güncelleme yapmak

Kodda bir şey değiştirdiğinde aynı klasörde:

```bash
git add .
git commit -m "Ne değiştirdiğini kısaca yaz"
git push
```

Render her `push` sonrası siteyi kendiliğinden yeniden kurar. Veriler Turso'da olduğu için yeniden kurulumda hiçbir üye ya da raf silinmez.

---

## Ücretsiz planda bilmen gerekenler

- **Uyku modu:** Render'ın ücretsiz servisi 15 dakika boyunca hiç istek gelmezse uyur. Sonraki ilk açılış bir dakikaya yakın sürebilir; site açıldıktan sonra normal hızına döner. Bu süre içinde site “API'ye ulaşılamıyor” derse sayfayı biraz sonra yenile.
- **Veriler güvende:** Sunucu uyusa da yeniden başlasa da üyeler, raflar, tavsiyeler ve yorumlar Turso'da kalır.
- **Kapaklar** Open Library'den gelir; telefona eklenen uygulama son açılan 300 kapağı önbellekte tutar.

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| Logs'ta “Veritabanına bağlanılamadı (URL_INVALID…)” | `DATABASE_URL` değerini kontrol et: `libsql://` ile başlamalı, başında/sonunda boşluk olmamalı. |
| Logs'ta “Veritabanına bağlanılamadı” ve 401 / yetki hatası | `DATABASE_AUTH_TOKEN` yanlış ya da süresi dolmuş. Turso'da yeni token oluştur, Render → Environment'ta güncelleyip kaydet; servis yeni değerle yeniden başlar. |
| Giriş yapınca hemen çıkış yapmış gibi oluyor | Siteye `https://` ile girdiğinden emin ol; `TRUST_PROXY` ve `COOKIE_SECURE` değerleri `true` olmalı. |
| Moderasyon “yetkisiz” diyor | `ADMIN_TOKEN` değerini Render → Environment'tan yeniden kopyala (boşluksuz). |
| Token'ı yanlışlıkla paylaştın | Komut satırında `turso db tokens invalidate okumadan-once` ile eski anahtarları geçersiz kıl, yeni token oluştur ve Render'da güncelle. |
