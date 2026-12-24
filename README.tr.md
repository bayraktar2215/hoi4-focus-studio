# HOI4 Focus Studio

[English](README.md)

Hearts of Iron IV modları için tarayıcıda çalışan odak ağacı ve event düzenleyicisi. Bilgisayarında küçük bir sunucu açar; telefon veya tabletten de bağlanıp ağacı sürükleyerek tasarlarsın.

- Mod klasörünü ve git dallarını canlı okur; odakları, eventleri, `.dds` ikonları ve lider portrelerini gösterir
- **Oyna** sekmesi: modunu oyunu açmadan dener. Yalnızca modunun ve senin yaptığın olur; eyaletlerdeki yapı yuvalarından savaşlara kadar her şeyi kurcalayabilirsin
- **Senaryolar**: adımlardan ve beklentilerden oluşan testler; mod değişince kendileri çalışır, bozulan yeri gösterir
- **Hazır dünya**: oyun kurulu olmasa da, hatta modun olmasa da 1936 veya 1939'dan başlayıp istediğin ülkeyi oynayabilirsin
- **Gözlemci modu**: bütün ülkeleri yapay zekâ oynar, sen haritadan izlersin; büyük dönüm noktaları **süper event** olarak ekrana gelir
- Taslakları ayrı bir `drafts/` klasöründe tutar, **mod dosyalarına hiçbir zaman yazmaz**
- VE/VEYA önkoşulları, dışlayıcılar, koşullar, ödüller, AI önceliği ve arama filtreleri
- `.txt` ağaçlarını içe alır; `focus_tree`, `shared_focus` ve `joint_focus` olarak oyuna hazır `.txt` + `.yml` üretir
- **Hızlı Bul** (`Ctrl+K`), hazır etki ve koşullar, **Otomatik Diz**, geri alma ve kaldığın yerden devam
- **Kontrol**: üst üste binen odakları, kopuk bağları ve birbirini bekleyen odakları bulur, çoğunu tek düğmeyle düzeltir
- Birden fazla odağı seçip birlikte taşıma; `.txt`, `.json` ve görselleri sayfaya sürükleyip bırakma
- Arayüz Türkçe ve İngilizce
- Aynı taslak iki cihazda değişirse hangisinin kalacağını sorar, diğerini yedekler
- Modunun **GitHub deposuna** bağlanır ve kopyasını güncel tutar; yalnızca okur, oraya hiçbir şey göndermez
- Bilgisayarında, bir [Windows sunucusunda](#windows-sunucusunda-vds) veya [Google Colab'da](#google-colabda) çalışır, tek düğmeyle güncellenir

## Gerekenler

- Python 3.10 veya üstü
- İsteğe bağlı: `git` (dalları okumak ve GitHub deposu bağlamak için), `pip install pillow` (daha küçük ikonlar ve PNG/JPG → DDS çevirme)

## Kurulum

1. Bu depoyu indir.
2. Windows'ta `run_studio.cmd` dosyasına çift tıkla; diğer sistemlerde terminalde `python launch.py --open` çalıştır.
3. Bilgisayarındaki modlar listelenir. Numarasını ya da modunun GitHub adresini yaz; seçimin `config.json` dosyasına kaydedilir. Yalnızca denemek için Enter'a bas, örnek mod açılır.
4. Stüdyo tarayıcıda açılır. İlk açılıştaki yardım penceresi gerisini anlatır; sonra `?` ile yeniden açabilirsin.

`launch.py` (`run_studio.cmd` bunu çalıştırır), sunucu kapanırsa ve güncellemeden sonra onu yeniden de başlatır.

### Modunun GitHub'ını bağla

Sağ üstteki bulut düğmesine deponun adresini yaz, örneğin `github.com/sen/modun`. Stüdyo bir kopyasını `mods/` klasörüne indirir, bütün dalları gösterir ve sen kullandıkça beş dakikada bir değişikliklere bakar. Depoya hiçbir zaman bir şey gönderilmez.

Özel depo için bir de GitHub anahtarı gerekir:

- **Kendi depon veya kendi fork'un:** [fine-grained anahtar](https://github.com/settings/personal-access-tokens/new). Yalnızca o depoyu seç, Permissions > Contents için Read-only seç.
- **Katkı yetkin olan, başkasının deposu:** `repo` izinli [classic anahtar](https://github.com/settings/tokens/new). GitHub bunun için daha darını sunmuyor ve bu anahtar erişebildiğin bütün depoları açar; bu yüzden bir bitiş tarihi ver.

Anahtar stüdyonun çalıştığı bilgisayarda, `.github_key` dosyasında kalır. Bir daha gösterilmez ve yalnızca bağladığın depo için kullanılır.

### Stüdyoyu güncelle

Yeni sürüm çıkınca üstte **Güncelle** düğmesi belirir. Tek tıkla kurulur ve stüdyo yeniden açılır; taslaklar, ayarlar ve bağlı mod kalır. Yeni sürüm açılmazsa eskisi kendiliğinden geri gelir ve pencere nedenini söyler. Stüdyonun kendi dosyalarını değiştirdiysen onlara dokunmaz, sana haber verir.

### Windows sunucusunda (VDS)

Stüdyo böylece gece gündüz açık kalır, telefonundan da açılır. Sunucuda PowerShell'i **Yönetici olarak çalıştır** ile aç ve yapıştır:

```
irm https://raw.githubusercontent.com/bayraktar2215/hoi4-focus-studio/main/install_vds.ps1 | iex
```

Stüdyoyu kendi Python'u ve git'iyle `C:\FocusStudio` klasörüne kurar, Windows ile birlikte açılmasını sağlar ve erişim anahtarını içeren bir bağlantı yazar. Bağlantının dışarıdan nasıl açılacağı elindekine bağlı:

- **Alan adın varsa:** önce onu sunucuya yönlendir, sonra sorulduğunda yaz. HTTPS, [Caddy](https://caddyserver.com) ile kendiliğinden kurulur. Sağlayıcının ayrı bir güvenlik duvarı varsa 80 ve 443 portlarını orada da aç.
- **Alan adın yoksa:** sunucuya ve cihazlarına [Tailscale](https://tailscale.com/download) kur, hepsinde giriş yap ve komutu yeniden çalıştır. Bağlantı yalnızca kendi cihazlarında açılır.
- **İkisi de yoksa:** bağlantı yalnızca sunucunun kendisinde, Uzak Masaüstü ile açılır.

Aynı komut kurulumu onarır, sonradan alan adı da ekler. Stüdyoyu sunucudan kaldırmak için `install_vds.ps1` dosyasını indirip `-Remove` ile çalıştır; taslakların klasörde kalır.

### Google Colab'da

[![Colab'da aç](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/bayraktar2215/hoi4-focus-studio/blob/main/colab.ipynb)

Defterdeki hücreyi çalıştır, stüdyo altında açılır. Taslakların Google Drive'ında durur, özel modun anahtarı Colab'ın **Secrets** bölümüne `GITHUB_KEY` adıyla girilir. Google ücretsiz planda defteri ağırlıklı olarak bir web arayüzü için kullanmaya [izin vermiyor](https://research.google.com/colaboratory/faq.html) ve oturumu uyarmadan kapatabilir; ücretli planlarda bu kısıt yok. Sürekli kullanım için sunucu daha doğru yer.

## Oyunu açmadan oyna

**Oyna** sekmesi (`5` tuşu) modundaki veya taslağındaki ağacı oyunun takviminde çalıştırır. Taslakta yaptığın değişiklik, süren oyuna hemen yansır. Modun yoksa **Hazır** düğmesi, seçtiğin ülkeyi stüdyonun kendi odak ağacıyla oynatır.

Üstteki iki düğme dünyanın nasıl davranacağını belirler:

- **Sakin** (varsayılan): bir deneme ortamı. Hiçbir ülke kendiliğinden bir şey yapmaz. Gördüğün her değişiklik modundan veya senden gelir.
- **Canlı**: öteki ülkeler de ittifak kurar, üretir ve savaşır. Süren oyun birinden ötekine geçer, kaybolmaz.

Her iki dünyada da yalnızca modunda yazanlar oynanır: oyunun kendi eventleri, kararları, odakları, danışmanları ve tarihî gidişat katılmaz. Oyundan yalnızca kurallar gelir: eyaletler, yasalar, teknolojiler, teçhizat.

- Modun oyunun bir eventini veya kararını çağırırsa o çalışmaz; adı günlüğe ve **Rapor**'a yazılır.
- Oyun kuruluysa, moduna oyundan değişmeden kopyalanmış event, karar ve `on_actions` parçaları da ayıklanır. Kurulu değilse **Rapor > Event dosyaları** listesinden kopya dosyaları kendin kapatabilirsin.
- Hepsini istersen **Rapor** ekranında **Modun dışındakiler de** seçeneğini aç. Oyun kurulu değilse aynı seçenek **Yeni Oyun** ekranında da vardır.

- Odağa çift tıklayınca başlar. **Buraya kadar oyna** dersen oraya giden yolu kendisi izler.
- Eventler oyundakine benzer bir pencerede açılır; tıklayarak veya `1`…`9` ile cevapla. `Boşluk` zamanı başlatıp durdurur, `→` sıradaki olaya atlar, `←` son hamlenden önceye döner.
- Politik Güç, istikrar, savaş desteği, insan gücü, parti destekleri, milli ruhlar, yasalar, liderler, değişkenler, bayraklar (flag), fabrikalar, eyaletler ve savaş durumu kodda yazdığı gibi değişir. Kararlar ve görevler de çalışır.
- **Sürekli odaklar** (`common/continuous_focus`): on odak bitince açılır, bırakana kadar sürer ve her gün Politik Güç harcar. Başka odak başlatınca biter. Modunda yoksa ancak **Modun dışındakiler de** açıkken hazır olanlar gelir.
- **Ortak odaklar**: `shared_focus` ve `joint_focus` hangi dosyada durursa dursun, onu alan ağacın içinde görünür. `joint_focus` bitince katılan her ülke kendi ödülünü alır. Bir dosyada birden çok ağaç olabilir; ülke, `country = { … }` ağırlığı en yüksek olanı alır.
- **Ülke** ekranındaki **Bütün değiştiriciler** her sayının nereden geldiğini yazar: hangi milli ruh, yasa, teknoloji, danışman veya odak ne kadar ekliyor. Hesaplanmayan veya yaklaşık hesaplananlar işaretlidir.
- **Hükümet**: danışman ata, görevden al, yasa değiştir, tasarımcı seç. Makamlar, bedeller, özellikler ve koşullar dosyalardan okunur.
- **Harita** (`M`): eyaletler ve sahipleri, modun veya oyunun `map/provinces.bmp` dosyasından çizilir. Eyalet el değiştirince harita da değişir; savaşı, ilişkileri, yönetimleri, çekirdekleri, sanayiyi, kaynakları ve nüfusu da gösterir. Yaklaştıkça şehirler görünür. `Ctrl+F` eyalet, ülke veya şehir bulur, `W` `A` `S` `D` haritayı kaydırır. Bir eyalete dokununca bilgileri açılır, oraya bina dikebilirsin. Odak da söz ettiği eyaletleri haritada gösterir. Sunucu haritanın resmini yalnızca bir kez paketler; tarayıcı onu saklar ve ekran kartıyla, ekran kartı yoksa arka planda çizer.
- **Ekonomi**: tüketim malları, inşaat sırası, kaynaklar ve bonuslarıyla araştırma.
- **Üretim**: verimi ve eksik kaynaklarıyla üretim hatları, stok ve pazardan alınan kaynaklar.
- **Ordu**: tümen şablonları, insan ve teçhizatla eğitim, eldeki tümenler. Teçhizat ve birlik veren ya da alan etkiler buraya işler, bunları soran koşullar da buradan cevaplanır.
- **Savaş**: tümenler haritadaki eyaletlerde durur, ikmal alır, savaşır, geri çekilir ve toprak alır. Savaş görünümünde tümenlerine dokun, sonra **Emir ver** düğmesine ve hedefe bas (sağ tık da olur). İstersen işi generallere bırakıp yalnızca her cephenin nasıl davranacağını seç. Arazi, tahkimat, ikmal, teçhizat ve denizden çıkarma hesaba katılır. Çok toprak kaybeden ülke teslim olur, topraklarını barış masasında paylaşırsın. Modun bunun için bedel ve istek belirliyorsa (`common/peace_conference`) masada onlar da sayılır.
- **Hava ve deniz**: uçaklar bölgelerde uçar, gemiler denizlerde dolaşır. Orada kimin güçlü olduğu muharebelerin gidişini, konvoyların ulaşmasını ve çıkarma yapılıp yapılamayacağını belirler. Bombardıman uçakları fabrikaları vurur, denizaltılar konvoy avlar. Gücünü bilgisayar paylaştırır, istersen nereye ne kadar gideceğini sen söylersin. İki harita görünümü kimin üstün olduğunu gösterir.
- **Yakıt, komutanlar, doktrinler**: tanklar, gemiler ve uçaklar petrolden üretilen yakıtı harcar. Generaller, mareşaller ve amiraller bir cepheyi veya donanmayı yönetir, savaştıkça beceri kazanır. Doktrinler savaşta ve tatbikatta kazanılan tecrübeyle alınır.
- **Diplomasi**: her ülkenin gücünü, savaşlarını ve sana bakışını gösteren bir sayfası var. Savaş gerekçesi hazırla, savaş ilan et, ittifak kur veya katıl, garanti ver, pakt veya barış öner; yapılamayan şeyin nedeni yanında yazar. Öteki ülkeler de ittifak kurup savaşır ve sana mektup yazar. Bunu kapatabilirsin. Modunun kendi diplomasi eylemleri (`common/scripted_diplomatic_actions`) de ötekilerin arasında durur; bedeli, koşulu ve karşı ülkenin kabul veya ret nedenleri yanında yazar.
- **Ekranlar**: modun kendi eklediği pencereler (`common/scripted_guis` ile `.gui` ve `.gfx` dosyaları) çizilir, düğmeleri çalışır; kaydırılan listeler de buna dahildir. Seçilen bir ülkeye veya eyalete bağlı pencereler onun sayfasından açılır. **Hepsi birlikte** açık pencerelerin tümünü oyundaki yerlerinde gösterir. Güç dengeleri de gösterilir.
- **Birden çok oyuncu**: bir ülkenin sayfasında **Bu ülkeyi de ben oynayayım** düğmesine bas. Onun eventleri, kararları ve pencereleri de sana sorulur, tek tıkla ülke değiştirirsin. Modunun oyuncular arasında yaptıklarını (mektup, takas, oyun gibi) denemek içindir.
- **Müzik ve ses**: `play_song` ve `sound_effect` modunun dosyalarını (`music/` ve `sound/`) çalar. **Sustur** şarkıyı durdurur, **Süper** sayfasındaki anahtar bütün sesi kapatır.
- Atamaları, inşaatı, üretimi, eğitimi ve araştırmayı ayrı ayrı bilgisayara bırakabilirsin.
- Rapordaki **Yapay zeka denemesi** ağacı AI ağırlıklarıyla yüzlerce kez oynar; her odağın ne sıklıkta ve ne zaman alındığını gösterir. Hiç ulaşılamayan odakları bulur.
- **Karşılaştırma**: her deneme aynı oyunları aynı şansla oynar, bu yüzden iki deneme arasındaki fark yalnızca senin değişikliğinden gelir. Bir denemeyi kıyas noktası yap, modunu değiştir ve yeniden dene; ya da **Önce şu odağa git** alanıyla iki yolu dene. Odakların, eventlerin, ruhların, fabrikaların ve değişkenlerin nasıl değiştiği yan yana görünür.
- **İşgal**: alınan toprağın halkı zamanla uyum sağlar veya direnir. Uyum fabrikaları çalıştırır, direniş durdurur; askersiz kalan huzursuz eyalet, ülkesi hâlâ savaşıyorsa ayaklanıp ona geçebilir. Haritanın **Direniş** görünümü bunu renkle gösterir. `compliance` ve `resistance` ile ilgili etkiler ve koşullar da buraya bağlıdır.
- **Müdahale et**: bir ülkenin sayfasından onu güçlendirebilir, zayıflatabilir, yönetimini değiştirebilir, savaşa sokabilir, barıştırabilir, bir ittifaka katabilir veya ikiye bölebilirsin. `←` geri alır. Modunun başka bir dünyada nasıl davrandığını denemek içindir.
- **İç savaş**: `start_civil_war` ülkeyi ikiye böler; topraklar, ordu, uçaklar ve gemiler paylaşılır. Kazanan taraf ülkenin tamamını alır.

### Gözlemci modu ve süper eventler

Ülke seçme ekranındaki **Gözlemci modu** kartı veya üstteki **Gözlemci** düğmesi hiçbir ülkeyi sana vermez. Bütün ülkeler odaklarını, eventlerini, kararlarını, yasalarını, danışmanlarını, üretimini ve savaşlarını yapay zekâyla yürütür.

- **Kamera** (`C`) olayların ve cephelerin peşinden gider. Haritayı kendin oynatırsan bir süre bekler, sonra devam eder.
- **Dünya** sayfasında güçlerin yıllara göre grafiği, savaşların iki tarafı ve ittifaklar vardır. Bir ülkeye dokununca odağı, danışmanları ve kararları açılır; **Ağacını aç** odak ağacının neresinde olduğunu gösterir. Haritanın **İttifaklar** görünümü blokları boyar.
- **Süper eventler**: dünya savaşı, teslim olan büyük ülke, düşen başkent, iç savaş, yeni ittifak, büyük kuşatma, atom bombası, barış ve benzerleri kendi resmi ve müziğiyle ekrana gelir. `Boşluk` sıradakine geçer, `Esc` hepsini kapatır. **Süper** sayfasında hepsi birikir; hepsini mi, yalnızca en büyükleri mi göreceğini ve sesi oradan seçersin. Resimler ve sesler tarayıcıda çizilip çalınır, hiçbiri oyundan alınmadı.
- **Modunun süper eventleri** de aynı pencerede açılır: ID'sinde, resminde veya başlık anahtarında `super_event` ya da `superevent` geçen eventler böyle sayılır.
- **Atla** sıradaki süper evente, takvim ise seçtiğin güne kadar olabildiğince hızlı ilerler. `←` geri sarar.
- **Dünya filmi** (`F`): başından bugüne haritanın nasıl değiştiğini oynatır. Hızını seçer, istediğin güne sarar, **Video** düğmesiyle dosya olarak indirirsin. Bir ülkeyi oynarken de çalışır.
- Bir ülkeyi kendin oynarken ötekilerin de ağaçlarını oynamasını istersen ülke seçerken **Tam yapay zekâ**yı aç. **Taslaklarım da oynasın** açıkken yapay zekâ, taslağı olan ülkeleri senin taslağınla oynar.

Tarihî gidişat açıkken bile her oyun farklı biter: Almanya bazen 1944'te, bazen hiç yenilmez. Oyun kuruluysa odak ağacını yalnızca modunda ağacı olan ülkeler oynar.

### Modunu dene

**Deneme** düğmesi (`T`) üç sayfalık bir laboratuvar açar:

- **Eyalet**: eyaletin yapı yuvalarını tek tek gösterir: dolu, hasarlı, inşa edilen, boş ve kilitli. Yuvaya dokunup bina ekler, yıkar, hasar verir, onarır veya dönüştürürsün. Yuva sayısının nereden geldiğini satır satır yazar: eyalet kategorisi, teknoloji, yasa, modifier. Kategoriyi, nüfusu, kaynakları, çekirdekleri, sahibini, bayrakları, değişkenleri ve modifier'ları da değiştirebilirsin.
- **Senaryolar**: "şu odağı bitir, 30 gün geçir, istikrar 0,5'ten büyük olmalı" gibi testler yazarsın. Yaptıklarından, bir odaktan veya bir karardan kendisi de yazar. Tıklayarak yaptıklarının çoğu da satır olarak yazılır: odağı bırakmak, danışman, kuruluş özelliği, özel proje, üretim, ticaret, doktrin. Yazılamayanlar açıklama satırı olarak kalır. Dosyalar değişince hepsi yeniden çalışır. Senaryolar `drafts/` klasöründe durur, modun değişmez.
- **Araçlar**: koşullara bakma, bedelsiz yap, hemen araştır, hemen inşa et gibi kolaylıklar.

- **Mod kontrolü**: **Rapor** modunun dosyalarını okur ve hataları dosya ve satırıyla yazar: kapanmayan parantez veya tırnak, olmayan odak, event veya milli ruh adları, iki kez tanımlanmış ID'ler, eksik `add_namespace`, yazılmamış metinler, olmayan komut ve değiştirici adları, yanlış kapsamda kullanılan komutlar (eyalet komutunu ülkede çalıştırmak gibi), koşul yerine yazılmış komutlar, tek taraflı `mutually_exclusive`, kimsenin çağırmadığı eventler, hiçbir ağacın almadığı ortak odaklar. Yakın bir ad varsa onu önerir. "Belki" işaretliler modunda bulunamadı; oyunun kendisinde varsa sorun değildir.
- **Hata ayıklayıcı** (takvim düğmesi):
  - **İz**: çalışan her kodu satır satır yazar: hangi satır neyi değiştirdi, hangi `if` dalı neden seçildi, `random_list` neyi çekti, event'i kim çağırdı, çağrılan bir event neden çıkmadı. **Sorunlular** yalnızca işlemeyenleri gösterir.
  - **İzlenenler**: bir değişken, değer veya koşul yaz (`benim_param`, `stability`, `has_war = yes`). Ne zaman, hangi satırla değiştiğini görürsün.
  - **Duraklar**: `benim_param > 100` gibi bir koşul sağlanınca veya yazdığın event, odak ya da karar çalışınca oyun durur.
  - **Nerede**: bir adın modunda geçtiği bütün satırları dosyası ve bloğuyla listeler.
- **Ne kadarı hesaplanıyor**: Rapor'daki gösterge modunun kullandığı komut, koşul, değiştirici ve `on_action`ların ne kadarının hesaplandığını, ne kadarının yaklaşık olduğunu söyler. Hesaplanmayanları dosya ve satırıyla listeler; oyunda denemen gerekenler bunlardır.
- **Kurumlar** (`K`): modundaki askeri sanayi kuruluşlarını, özel projeleri, istihbarat teşkilatını ve ittifak hedeflerini çalıştırır. Kuruluşların özellik ağacını ve politikalarını, projelerin deneme ödüllerini, teşkilatın geliştirmelerini ve ittifak şablonlarını ekrandan seçersin. Her birinin yanında, koşula bakmadan denemek için ayrı bir düğme vardır.
- **Ajanlar ve operasyonlar** (`K` > İstihbarat): teşkilat kurulunca ajanlar gelir. Onlara ülke ve görev verirsin; ağ kurar, propaganda yapar, karşı istihbarat yürütürler. Modundaki operasyonlar ağ, ajan, teçhizat ve koşul ister, bitince sızıntı ve sonuç getirir. **Denemek için başlat** hepsini atlar.
- **Gönüllüler ve ataşeler**: **Dünya** ekranında, savaştaki bir ülkeye gönüllü tümen veya ataşe gönderebilirsin. Savaş bitince tümenler döner. Canlı dünyada büyük güçler de gönderir.
- **Kapsama** (Senaryolar ekranında): oynadığın oyunun, senaryoların ve otomatik oyunların modun hangi odağına, event seçeneğine ve kararına hiç dokunmadığını listeler. **Dokunulmayanlar için senaryo yaz** eksikleri kendisi tamamlar.
- **Otomatik oyunlar** seçtiğin dünyada oynanır: sakin dünyada yalnızca modun ve senin ülken, canlı dünyada herkes.
- **Ağaç değişimi**: `load_focus_tree` gerçekten yeni ağaca geçer, ekrandaki ağaç da değişir. `←` eskisini geri getirir.
- **Her şeyi dene**: her odak ödülünü, kararı ve event seçeneğini oyunun bir kopyasında birer kez çalıştırır, yanlış yazılmış komutları bulur. Süren oyunun değişmez.
- **Komut satırı**: **Dünya** düğmesinin **Deneme** sayfasına oyunun kodunu yaz (`add_stability = 0.05`), `Enter` ile çalıştır. Altında neyin değiştiğini görürsün. `gün 30` gibi kısa komutlar da var.
- **Canlı yenileme**: dosyayı kendi düzenleyicinde kaydet. Stüdyo açık duruyorsa birkaç saniyede kendisi fark eder, oyun kaldığı yerden yeni dosyalarla sürer.

Basitleştirilenler: muharebeler il (province) değil, eyalet düzeyinde hesaplanır. Uçaklar ve gemiler tek tek değil, bölge ve deniz olarak hesaplanır; komutanların özel yetenekleri yoktur. Garnizon şablonları yoktur; direnişi eyaletteki birlikler bastırır. Öteki ülkeler odak ağaçlarını yalnızca **Tam yapay zekâ** açıkken veya gözlemci modunda oynar. Yapay zeka denemesi savaşları yapmaz.

Hesaplanmayanlar: baskınlar. Bunlara bağlı koşullar "bilinmiyor" görünür, cevabını sen seçersin. Mod dosyalarında yazmayan sayılar, örneğin bir kuruluşun büyümesi için gereken fon veya bir projenin kuruluş süresi, stüdyonun tahminidir ve ekranda öyle belirtilir. Stüdyonun tanımadığı her komut raporda listelenir, hiçbiri sessizce atlanmaz.

### Hazır dünya

Oyunun dosyaları bulunmazsa stüdyo kendi dünyasını kullanır (`world/` klasörü). Modunun dosyaları bunun üstüne biner; mod hangi eyaleti, ülkeyi, teknolojiyi veya yasayı değiştiriyorsa onunki geçerli olur. Hazır odaklar, danışmanlar ve tarihî gidişat yalnızca mod açık değilken veya **Modun dışındakiler de** seçiliyken oynanır. Oyun kuruluysa onun dosyaları okunur ve hazır dünya kullanılmaz (bkz. `gamePath`).

- Oyunun 1081 eyaletinin tamamı kendi numarasıyla ve 81 ülke, 1936 ve 1939 başlangıcı. Almanya, Sovyetler Birliği, Birleşik Krallık, ABD, Fransa, İtalya, Japonya, Çin, Polonya ve Türkiye'nin kendi odakları, bütün ülkelerin ortak bir ağacı var.
- 118 teknoloji, 80 teçhizat, yasalar, danışmanlar, tümenler ve ordular.
- **Tarih**: Anschluss, Polonya'nın işgali veya Barbarossa gibi olaylar kendi günlerinde yaşanır ve manşetten duyurulur. İspanya 1936'da ikiye bölünür. Kendi ülkenin kararlarını sen verirsin. **Dünya** düğmesinden veya ülke seçerken kapatırsan herkes kendi yoluna gider.
- Hiç modun yoksa `python server.py --no-mod` ile başla ya da açılıştaki listede `0` yaz.

Hazır dünyada oyunun hiçbir dosyası yoktur. Harita, [Natural Earth](https://www.naturalearthdata.com/)'ün kamu malı verisinden 1936 sınırlarına göre çizildi. Nüfuslar, fabrikalar, ordular ve teknolojiler stüdyonun kendi tahminleridir, oyundaki sayılarla aynı değildir. Yasaların etkileri oyundakine yakın olsun diye hafızadan yazıldı. Eyaletler oyundaki numaralarını taşır (örneğin 64 Berlin) ve oyundaki yerlerindedir, ama sınırları yeniden çizildiği için ayrıntıda farklıdır. İçlerindeki bölgelerin (province) numaraları stüdyoya özgüdür: oyunun bir bölge numarasını anan betik, eyaletini ancak modunun `history/states` dosyaları o bölgeyi listeliyorsa bulur. `tools/world/build.py` bu dünyayı yeniden üretir.

<details>
<summary>Kullanılan kurallar</summary>

- Odak, maliyet × 7 gün sürer ve günde 1 Politik Güç harcar. Temel kazanç günde 2'dir.
- İstikrar, Politik Güç kazancını etkiler: %0'da −%50, %50'de etkisiz, %100'de +%20.
- İktidar partisinin desteği istikrara en çok %15 ekler. Savaş %20 düşürür.
- `bypass`, odağı ödülsüz tamamlar. `cancel_if_invalid`, `continue_if_invalid`, `allow_branch`, `cancelable`, `available_if_capitulated` ve `bypass_if_unavailable` uygulanır. Son üçünün anlamı adından çıkarıldı. Sürekli odakların alan adları da hafızadan yazıldı.
- AI her odağın `ai_will_do` değerini rastgele bir sayıyla çarpar ve en yükseğini alır; son biten odağın devamı 1,5 kat sayılır.
- Oyunun `common/defines` klasöründe tuttuğu sayılar (odak günü, fabrika hızı, verim, araştırma...) oradan okunur; önce oyununki, sonra modunki. İkisinde de yoksa aşağıdaki değerler kullanılır.
- Hafızadan veya internetteki rehberlerden yazıldı, oyunun güncel sürümüyle karşılaştırılmadı:
  - Sivil fabrika günde 5 üretim verir, bir yapıda en çok 15'i çalışır, altyapının her seviyesi inşaatı %20 hızlandırır. Oyunun dosyaları yoksa yapı maliyetleri de hafızadandır.
  - Askeri fabrika günde 4,5 × hattın verimi kadar üretir; verim %10'dan başlar, %50'ye çıkar. Tersane günde 2,5 üretir. Eksik her birim kaynak üretimi %5 düşürür.
  - Bir sivil fabrika 8 birim kaynak alır. Diğer ülkeler ellerindekinin yarısını satar.
  - Tümen, eğitim günleri dolunca ve teçhizatı tamamlanınca göreve hazır olur.
  - Muharebeyi örgütlenmesi önce tükenen taraf kaybeder; saldırı, savunma, yarma, örgütlenme ve mevcut değerleri taburlardan ve teçhizatlarından gelir. Bir eyalet birkaç il (province) derinliğinde sayılır, bu yüzden tek bir ilden daha yavaş düşer.
  - Ülke, zafer puanlarının %80'ini kaybedince teslim olur; savaş desteği %50'nin altındaysa daha erken. Ülkelerin birbirine bakışı, ittifakları ve savaş kararları stüdyonun kendi tahminidir, oyunun yapay zekası değildir.
  - Teknoloji 100 gün × `research_cost` sürer. Zamanından erken her yıl onu %200 yavaşlatır. Alt teknolojiler, bağlı oldukları teknolojiden sonra araştırılır.
  - Oyuncunun ülkesine, seçilen bir ülkeye veya eyalete, bir karar grubuna veya odak ekranına bağlı scripted GUI pencereleri çizilir. Animasyonlar ve `ai_` blokları atlanır.
  - Barış masasında modun bedel çarpanları birbiriyle çarpılır, bilgisayar için yazdığı istekler toplanır. ROOT bir şey alan ülke, FROM onu elde eden, FROM.FROM kaybeden, FROM.FROM.FROM ise eyalettir. Diplomasi eyleminde ROOT gönderendir, geri kalan her şey alan ülkeye sorulur.
  - İlişkileri geliştirmek ayda 10 puan ekler ve günde 0,2 ile 0,4 arası Politik Güç harcar.
  - Modun bir ideolojisi, `ai_democratic`, `ai_fascist`, `ai_communist` veya `ai_neutral` anahtarıyla andığı ideoloji gibi davranır.
  - `mean_time_to_happen` içeren eventler 20 günde bir denenir.

Kurallar `sim.js` içindedir. Oyunda farklı işleyen bir şey görürsen oyuna güven ve bir issue aç.

</details>

## Ayarlar

Hepsi isteğe bağlıdır ve `config.json` içindedir. Örnek için `config.example.json` dosyasına bak.

| Ayar | Anlamı |
| --- | --- |
| `modPath` | Mod klasörü. `common/national_focus` bunun içinde olmalı. Windows'ta `/` kullan ya da `\\` yaz. |
| `modRepo` | Modun GitHub deposu, bulut düğmesi yazar: `{"repo": "sen/modun", "branch": "main", "auto": true}`. `modPath`'ten önce gelir; `auto: false` düzenli bakmayı kapatır. |
| `updateCheck` | `false` ise stüdyo yeni sürüm için kendiliğinden GitHub'a sormaz. |
| `gamePath` | Kurulu oyunun klasörü, **Oyna** sekmesi kullanır. Boşsa Steam klasörlerinde aranır. `false` ise oyunun dosyaları okunmaz. Hiçbiri değiştirilmez. |
| `readyWorld` | `false` yaparsan oyun bulunmadığında hazır dünya kullanılmaz, stüdyo yalnızca modunun içindekileri bilir. |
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

Komut satırından `--mod`, `--no-mod`, `--mod-repo`, `--mod-branch`, `--config`, `--data`, `--host`, `--port` ve `--open` ile de verilebilir.

## Güvenlik

- Erişim anahtarı ilk açılışta `.studio_token` dosyasına yazılır. Anahtarı bilen ya da onu içeren bir bağlantısı olan herkes stüdyonun tamamını kullanabilir: taslakları okuyup değiştirir, başka mod bağlar, güncelleme kurar. Yenilemek için dosyayı silip sunucuyu yeniden başlat.
- Sunucu şifreleme yapmaz. İnternetten erişeceksen Tailscale veya Caddy gibi HTTPS sağlayan bir araç kullan (`install_vds.ps1` ikisini de kurabilir); portu doğrudan dışarı açma.
- Windows sunucusunda stüdyo, sunucunun geri kalanında yetkisi olmayan bir hesapla çalışır; klasörünü yalnızca yöneticiler ve o hesap okuyabilir.
- `config.json`, `drafts/`, `mods/`, `.studio_token` ve `.github_key` git'e eklenmez.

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

Sayfa testleri gerçek bir tarayıcıda çalışır: `npm install --no-save playwright` ve `npx playwright install chromium` ister, yoksa atlanır. **Oyna** sekmesinin kuralları Node.js ile denenir (`node tests/sim_checks.js`).

---

## Yasal uyarı

- Bu, resmî olmayan ve ücretsiz bir hayran projesidir. Paradox Interactive ile bağlantısı yoktur; Paradox tarafından desteklenmemiş veya onaylanmamıştır. Hearts of Iron IV ve Paradox Interactive sahiplerinin ticari markalarıdır, burada yalnızca aracın ne işe yaradığını anlatmak için geçer.
- Depoda oyuna ait dosya yoktur: görsel, ses, yazı tipi, metin veya betik. Örnek modun görselleri bu proje için çizildi, hazır dünyanın haritası Natural Earth verisinden geliyor.
- Oyun kuruluysa stüdyo dosyalarını yalnızca kendi bilgisayarında okur. Bu dosyaları depoya ekleme, başkalarına dağıtma.
- Betiklerde geçen adlar (`civilian_economy`, `infantry_equipment_1` gibi) modların kullanmak zorunda olduğu adlardır. Ekranda görünen adlar bu proje için yazıldı; "Hafif Tank I" gibi sıradan terimler yine de aynı olabilir.
- Stüdyoyla yaptığın modlar Paradox'un [Kullanıcı Sözleşmesi](https://legal.paradoxplaza.com/eula)'ne tabidir: ücretsiz olmalı, ticari amaç taşımamalıdır.
- [MIT lisansı](LICENSE) bu projenin kendi kodunu ve verisini kapsar, oyun üzerinde hak vermez.
