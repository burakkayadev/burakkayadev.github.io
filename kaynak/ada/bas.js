// Baş betiği: <head> içinde satır içi çalışır, ilk boyamadan önce.
// derle.mjs bunu esbuild ile küçültüp satır içi yazar (FONT_YOLU yerine fontun özetli yolu,
// esbuild define); CSP'deki sha256 özeti derlemede bu içerikten hesaplanır (betikler/basliklar.mjs).
// Bütçe: küçültülmüş hali <= 600 bayt.
//
// 1. Tema: localStorage 'tema' = 'acik' | 'koyu' ise <html data-tema> yazılır; yoksa sistem
//    tercihi izlenir (CSS color-scheme). Anahtarı tema.js de kullanır.
// 2. JS açık işareti: <html class="js">. Yazı yüzü (lider kararı L-9): karar burada, ilk boyamadan
//    önce, görünüm başına bir kez verilir ve o görünüm boyunca değişmez (başka hiçbir betik .f1'e
//    dokunmaz). localStorage 'f1' bu derlemenin font yolunu (FONT_YOLU, derle.mjs yazar) gösteriyorsa
//    font bu tarayıcıda daha önce başarıyla yüklenmiştir ve HTTP önbelleğindedir: <html class="f1">,
//    sayfa ilk boyamadan itibaren web fontuyla dizilir. İşaret yoksa ya da eski bir font dosyasını
//    gösteriyorsa .f1 açılmaz; sayfa bu görünümde yedek yüzle kalır (sayfa.css: .f1 yokken web fontu
//    yığında hiç yer almaz, geç gelen font hiçbir kutuyu yeniden dizemez). İşareti tema.js yazar.
// 3. Dil: <html data-karsi> sayfanın öbür dildeki karşılığıdır.
//    - Açık seçim: ?lang=en|tr kayıtlı tercihi ezer; sayfa öbür dildeyse karşılığına gidilir.
//      Sorgu dizgisi (lang dahil) ve çapa taşınır: varılan sayfa aynı isteği görür, ikinci
//      yönlendirme olmaz. Kayıtlı tercih değişmez (eski sitedeki ?lang= gibi).
//    - Kayıtlı tercih ('dil' = 'en', dil.js yazar) yalnız siteye dışarıdan girişte uygulanır:
//      TR sayfası, yönlendiren aynı kökten değilse /en/ karşılığına alınır. Site içi gezinme
//      (ör. dil bağlantısıyla Türkçeye geçiş) geri yönlendirilmez. Tarayıcı dili okunmaz.
(() => {
  const kok = document.documentElement;
  const oku = (anahtar) => {
    try {
      return window.localStorage.getItem(anahtar);
    } catch {
      return null;
    }
  };

  const tema = oku('tema');
  if (tema === 'acik' || tema === 'koyu') kok.dataset.tema = tema;
  kok.classList.add('js');
  if (oku('f1') === FONT_YOLU) kok.classList.add('f1');

  const karsi = kok.dataset.karsi;
  if (!karsi) return;
  const ingilizce = kok.lang === 'en';
  const istenen = new URLSearchParams(location.search).get('lang');
  const siteIci = document.referrer.startsWith(`${location.origin}/`);
  const gec = istenen === 'en' || istenen === 'tr'
    ? (istenen === 'en') !== ingilizce
    : !ingilizce && !siteIci && oku('dil') === 'en';
  if (gec) location.replace(karsi + location.search + location.hash);
})();
