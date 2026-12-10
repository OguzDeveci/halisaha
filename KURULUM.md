# Halı Saha: GitHub → Sunucu otomatik deploy kurulumu

Kurulum bitince günlük iş akışı şu: kodu değiştir, GitHub'a **push** et, yaklaşık 30 saniye içinde site güncellenir.
Veritabanı (`halisaha.db`) ve fotoğraflar (`photos/`) GitHub'a **hiç gitmez**, sunucuda `/var/lib/halisaha` içinde durur ve deploy sırasında ezilmez.

## Nasıl çalışıyor

| Yer | Ne var |
|---|---|
| GitHub (private repo) | Sadece kod: `server.py`, `index.html`, `seed.json`, `kaynak/`, `deploy/` ... |
| Sunucu `/opt/halisaha` | Kodun kopyası (her push'ta GitHub Actions rsync ile günceller) |
| Sunucu `/var/lib/halisaha` | `halisaha.db` + `photos/` (asıl veriler) |
| Sunucu `/var/backups/halisaha` | Her gece 03:30 yedek, 30 gün saklanır |

Uygulama `halisaha` adlı systemd servisi olarak çalışır, önünde Caddy otomatik HTTPS sağlar.

---

## 1. GitHub deposu (bir kere)

1. https://github.com/new adresinden **Private** bir depo aç, adı `halisaha` olsun. README vs. ekleme, boş kalsın.
2. Kodu depoya gönder. İki yol var:
   - **Kolay yol:** Claude'a GitHub'ı bağla ([Connect GitHub](https://claude.ai/connect-github)), depoyu proje ayarlarından ekle; gönderme işini Claude yapar.
   - **Kendin:** Önce `deploy\github-deploy.yml` dosyasını `.github\workflows\deploy.yml` olarak taşı (klasördeki boş `x` dosyasını sil). Sonra [GitHub Desktop](https://desktop.github.com/) kur → *File > Add local repository* → `Desktop\halisaha-yerel\halisaha` klasörünü seç → "create a repository" de → *Publish repository* (Private işaretli). `.gitignore` dosyası DB'yi, fotoğrafları ve yedek dosyalarını otomatik dışarıda bırakır. Commit etmeden önce sol listede `.db` veya `photos` görmediğinden emin ol.

## 2. Deploy için SSH anahtarı (bir kere, Windows'ta)

PowerShell aç:

```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\halisaha_deploy -C github-deploy
```

Parola (passphrase) sorduğunda iki kez boş Enter'a bas (GitHub Actions parolalı anahtar kullanamaz).

İki dosya oluşur:
- `halisaha_deploy.pub` → **public** anahtar, sunucuya gidecek (adım 3)
- `halisaha_deploy` → **private** anahtar, GitHub secret'ına gidecek (adım 5). Kimseyle paylaşma.

İçeriğini görmek için: `Get-Content $HOME\.ssh\halisaha_deploy.pub`

## 3. Sunucuyu hazırla (bir kere)

1. Hetzner'de **Ubuntu 24.04** sunucu oluştur. Kendi SSH anahtarını ekle (veya root şifresi e-postayla gelsin). Sunucunun **IP adresini** not al.
2. Alan adın yoksa sorun değil: `IP.sslip.io` adresi otomatik çalışır. Örneğin IP `1.2.3.4` ise adres `1.2.3.4.sslip.io` olur. Alan adın varsa, DNS'te bir A kaydıyla sunucu IP'sine yönlendir ve onu kullan.
3. PowerShell'de `halisaha` klasörüne geç ve `deploy` klasörünü sunucuya kopyala:

```powershell
cd $HOME\OneDrive\Desktop\halisaha-yerel\halisaha
scp -r deploy root@SUNUCU_IP:/root/
```

4. Sunucuya bağlan ve kurulumu çalıştır. Son parametre, adım 2'deki `.pub` dosyasının tam içeriği (tırnak içinde):

```bash
ssh root@SUNUCU_IP
bash /root/deploy/kurulum.sh SUNUCU_IP.sslip.io "ssh-ed25519 AAAA...  github-deploy"
```

Bu betik şunları yapar: güncellemeler, Python/SQLite/Caddy kurulumu, `halisaha` ve `deploy` kullanıcıları, systemd servisi, HTTPS, gece yedeği, güvenlik duvarı (sadece 22/80/443 açık).

## 4. Mevcut verileri sunucuya taşı (bir kere)

Yerel uygulamayı kapat (siyah pencere), sonra PowerShell'de:

```powershell
cd $HOME\OneDrive\Desktop\halisaha-yerel\halisaha
scp halisaha.db root@SUNUCU_IP:/var/lib/halisaha/
scp -r photos root@SUNUCU_IP:/var/lib/halisaha/
ssh root@SUNUCU_IP "chown -R halisaha:halisaha /var/lib/halisaha"
```

Bunu yapmazsan sunucu boş bir veritabanıyla ve `seed.json`'daki örnek verilerle başlar.

## 5. GitHub secret'ları (bir kere)

GitHub'da depo → **Settings → Secrets and variables → Actions → New repository secret**:

| Ad | Değer |
|---|---|
| `SERVER_HOST` | Sunucu IP'si, ör. `1.2.3.4` |
| `SSH_PRIVATE_KEY` | `halisaha_deploy` dosyasının **tamamı** (`-----BEGIN` satırından `-----END` satırına kadar). Görmek için: `Get-Content $HOME\.ssh\halisaha_deploy` |

## 6. İlk deploy

Depoda **Actions → "Sunucuya deploy" → Run workflow**. Yeşil tik çıkınca `https://SUNUCU_IP.sslip.io` adresini aç.

**Hemen admin şifresini değiştir:** Admin → Şifre. (Yerel DB'yi taşıdıysan şifre yereldeki ile aynıdır. Boş başladıysa varsayılan `halısaha2026`'dır; bu herkesin görebileceği bir şifre.)

---

## Günlük kullanım

- Değişiklik yap → GitHub Desktop'ta **Commit** → **Push**. Actions sekmesinde deploy'u izleyebilirsin; yaklaşık 30 saniye sürer.
- Bir deploy başarısız olursa site eski sürümle çalışmaya devam eder (Python hatası varsa yükleme hiç başlamaz).
- Yeni bir yedek dosyası (`index.yedek-xxx.html` gibi) oluşturursan `.gitignore` bunu otomatik dışarıda bırakır.

## Yedekler

- Her gece 03:30: `/var/backups/halisaha/halisaha-TARIH.db.gz` ve `photos-TARIH.tar.gz`, 30 gün saklanır.
- Elle yedek: `ssh root@SUNUCU_IP halisaha-yedekle`
- Bilgisayarına indir: `scp -r root@SUNUCU_IP:/var/backups/halisaha .`
- Hetzner panelinden **Backups** seçeneğini de açmanı öneririm (aylık ücretin %20'si; tüm sunucunun günlük görüntüsü).

## Sorun giderme

| Komut (sunucuda) | Ne işe yarar |
|---|---|
| `systemctl status halisaha` | Uygulama çalışıyor mu |
| `journalctl -u halisaha -n 50` | Uygulamanın son logları |
| `systemctl restart halisaha` | Uygulamayı yeniden başlat |
| `journalctl -u caddy -n 50` | HTTPS/sertifika sorunları |

**Veriyi geri yükleme:** `systemctl stop halisaha`, ardından `gunzip -c /var/backups/halisaha/halisaha-TARIH.db.gz > /var/lib/halisaha/halisaha.db`, `chown halisaha:halisaha /var/lib/halisaha/halisaha.db`, en son `systemctl start halisaha`.
