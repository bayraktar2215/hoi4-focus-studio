# HOI4 Focus Studio

*A self-hosted, tablet-friendly editor for Hearts of Iron IV focus trees and events. Reads your mod live, never writes into it. The interface is in Turkish.*

Hearts of Iron IV modları için tarayıcıda çalışan odak ağacı ve event düzenleyicisi. Bilgisayarında küçük bir sunucu açar; telefon veya tabletten de bağlanıp ağacı sürükleyerek tasarlarsın.

- Mod klasörünü ve git dallarını canlı okur; odakları, eventleri, `.dds` ikonları ve lider portrelerini gösterir
- Taslakları ayrı bir `drafts/` klasöründe tutar, **mod dosyalarına hiçbir zaman yazmaz**
- VE/VEYA önkoşulları, dışlayıcılar, koşullar, ödüller, AI önceliği ve arama filtreleri
- `.txt` ağaçlarını içe alır; `focus_tree`, `shared_focus` ve `joint_focus` olarak oyuna hazır `.txt` + `.yml` üretir
- Aynı taslak iki cihazda değişirse hangisinin kalacağını sorar, diğerini yedekler

## Quick start (English)

1. Install Python 3.10+ and download this repository.
2. Try the bundled demo: `python server.py --mod examples/demo_mod`
3. Open the `http://127.0.0.1:8765/?token=...` link printed in the terminal.
4. For your own mod, copy `config.example.json` to `config.json`, set `modPath`, then run `python server.py`.

Your drafts stay in `drafts/`; the studio never changes your mod's files.

## Gerekenler

- Python 3.10 veya üstü
- İsteğe bağlı: `git` (dalları okumak için), `pip install pillow` (daha küçük ikonlar ve PNG/JPG → DDS çevirme)

## Hemen dene

```
python server.py --mod examples/demo_mod
```

Terminalde yazan `http://127.0.0.1:8765/?token=...` bağlantısını aç.

## Kendi modunla kullan

1. `config.example.json` dosyasını `config.json` adıyla kopyala.
2. `modPath` değerine mod klasörünün yolunu yaz (Windows'ta `/` kullan ya da `\\` yaz).
3. `python server.py` çalıştır. Windows'ta `run_studio.cmd`, sunucu kapanırsa yeniden de başlatır.

| Ayar | Anlamı |
| --- | --- |
| `modPath` | Mod klasörü. `common/national_focus` bunun içinde olmalı. |
| `host`, `port` | Dinlenecek adres. Yerel ağdan bağlanmak için `host` değerini `0.0.0.0` yap. |
| `countries` | TAG → listede görünecek ad, örneğin `{"DMO": "Demo Cumhuriyeti"}`. Boş bırakabilirsin; TAG'ler moddan okunur. |
| `defaultTag`, `defaultDraftTag`, `defaultEventTag` | Açılışta seçili ülkeler |
| `title`, `localLabel` | Pencere başlığı ve yerel dosyaların adı |
| `iconFilters` | İkon galerisindeki TAG düğmeleri |
| `leaderCrops` | TAG → `[x0, y0, x1, y1]`, portreden kesilecek yüz alanı |
| `promptRules` | "Değişiklikleri Kopyala" metninde anılacak kural dosyası |
| `storageKey` | Taslakların tarayıcıda tutulduğu ad. Sonradan değiştirme. |

Komut satırından `--mod`, `--config`, `--data`, `--host` ve `--port` ile de verilebilir.

## Güvenlik

- Erişim anahtarı ilk açılışta `.studio_token` dosyasına yazılır. Anahtarı bilen herkes taslakları okuyup değiştirebilir. Yenilemek için dosyayı silip sunucuyu yeniden başlat.
- Sunucu şifreleme yapmaz. İnternetten erişeceksen Tailscale gibi HTTPS sağlayan bir araç kullan; portu doğrudan dışarı açma.
- `config.json`, `drafts/` ve `.studio_token` git'e eklenmez.

## Bilmen gerekenler

- Dışa aktarılan ağaçta `relative_position_id` yerine mutlak koordinatlar yazılır, yorum satırları taşınmaz.
- Ödülü boş odaklar `# TODO: ödül yazılmadı` satırıyla üretilir.
- Üretilen dosyalar `drafts/exports/<TAG>/` içindedir; moda kopyalamadan önce kontrol et.

## Testler

```
python -m unittest discover tests
```

---

Hearts of Iron IV, Paradox Interactive'in ticari markasıdır. Bu proje resmi değildir ve oyuna ait dosya içermez.
