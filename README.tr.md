# HOI4 Focus Studio

[English](README.md)

Hearts of Iron IV modları için tarayıcıda çalışan odak ağacı ve event düzenleyicisi. Bilgisayarında küçük bir sunucu açar; telefon veya tabletten de bağlanıp ağacı sürükleyerek tasarlarsın.

- Mod klasörünü ve git dallarını canlı okur; odakları, eventleri, `.dds` ikonları ve lider portrelerini gösterir
- Taslakları ayrı bir `drafts/` klasöründe tutar, **mod dosyalarına hiçbir zaman yazmaz**
- VE/VEYA önkoşulları, dışlayıcılar, koşullar, ödüller, AI önceliği ve arama filtreleri
- `.txt` ağaçlarını içe alır; `focus_tree`, `shared_focus` ve `joint_focus` olarak oyuna hazır `.txt` + `.yml` üretir
- **Hızlı Bul** (`Ctrl+K`), hazır etki ve koşullar, **Otomatik Diz**, geri alma ve kaldığın yerden devam
- **Kontrol**: üst üste binen odakları, kopuk bağları ve birbirini bekleyen odakları bulur, çoğunu tek düğmeyle düzeltir
- Birden fazla odağı seçip birlikte taşıma; `.txt`, `.json` ve görselleri sayfaya sürükleyip bırakma
- Arayüz Türkçe ve İngilizce
- Aynı taslak iki cihazda değişirse hangisinin kalacağını sorar, diğerini yedekler

## Gerekenler

- Python 3.10 veya üstü
- İsteğe bağlı: `git` (dalları okumak için), `pip install pillow` (daha küçük ikonlar ve PNG/JPG → DDS çevirme)

## Kurulum

1. Bu depoyu indir.
2. Windows'ta `run_studio.cmd` dosyasına çift tıkla; diğer sistemlerde terminalde `python server.py --open` çalıştır.
3. Bilgisayarındaki modlar listelenir. Numarasını yaz; seçimin `config.json` dosyasına kaydedilir. Yalnızca denemek için Enter'a bas, örnek mod açılır.
4. Stüdyo tarayıcıda açılır. İlk açılıştaki yardım penceresi gerisini anlatır; sonra `?` ile yeniden açabilirsin.

`run_studio.cmd`, sunucu kapanırsa yeniden de başlatır.

## Ayarlar

Hepsi isteğe bağlıdır ve `config.json` içindedir. Örnek için `config.example.json` dosyasına bak.

| Ayar | Anlamı |
| --- | --- |
| `modPath` | Mod klasörü. `common/national_focus` bunun içinde olmalı. Windows'ta `/` kullan ya da `\\` yaz. |
| `language` | `auto` (tarayıcının dili), `tr` veya `en`. Herkes sağ üstten kendi dilini seçebilir. |
| `openBrowser` | `false` yaparsan `run_studio.cmd` açılışta tarayıcı açmaz. |
| `host`, `port` | Dinlenecek adres. Yerel ağdan bağlanmak için `host` değerini `0.0.0.0` yap. |
| `countries` | TAG → listede görünecek ad, örneğin `{"DMO": "Demo Cumhuriyeti"}`. Boş bırakabilirsin; TAG'ler moddan okunur. |
| `defaultTag`, `defaultDraftTag`, `defaultEventTag` | Açılışta seçili ülkeler |
| `title`, `localLabel` | Pencere başlığı ve yerel dosyaların adı |
| `iconFilters` | İkon galerisindeki TAG düğmeleri |
| `leaderCrops` | TAG → `[x0, y0, x1, y1]`, portreden kesilecek yüz alanı |
| `promptRules` | **Dışa Aktar** penceresindeki değişiklik özetinde anılacak kural dosyası |
| `storageKey` | Taslakların tarayıcıda tutulduğu ad. Sonradan değiştirme. |

Komut satırından `--mod`, `--config`, `--data`, `--host`, `--port` ve `--open` ile de verilebilir.

## Güvenlik

- Erişim anahtarı ilk açılışta `.studio_token` dosyasına yazılır. Anahtarı bilen herkes taslakları okuyup değiştirebilir. Yenilemek için dosyayı silip sunucuyu yeniden başlat.
- Sunucu şifreleme yapmaz. İnternetten erişeceksen Tailscale gibi HTTPS sağlayan bir araç kullan; portu doğrudan dışarı açma.
- `config.json`, `drafts/` ve `.studio_token` git'e eklenmez.

## Bilmen gerekenler

- Dışa aktarılan ağaçta `relative_position_id` yerine mutlak koordinatlar yazılır, yorum satırları taşınmaz.
- Ödülü boş odaklar `# TODO: ödül yazılmadı` satırıyla üretilir.
- Üretilen dosyalar `drafts/exports/<TAG>/` içindedir; moda kopyalamadan önce kontrol et.

## Yeni dil ekle

`lang/en.json` dosyasını iki harfli dil koduyla kopyala (örneğin `lang/de.json`) ve sağdaki metinleri çevir. Dil, sunucu yeniden başlayınca listede görünür.

## Testler

```
python -m unittest discover tests
```

Sayfa testleri gerçek bir tarayıcıda çalışır: `npm install --no-save playwright` ve `npx playwright install chromium` ister, yoksa atlanır.

---

Hearts of Iron IV, Paradox Interactive'in ticari markasıdır. Bu proje resmi değildir ve oyuna ait dosya içermez.
