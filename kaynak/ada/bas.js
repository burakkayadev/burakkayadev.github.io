// Baş betiği: <head> içinde satır içi çalışır, ilk boyamadan önce.
// derle.mjs bunu esbuild ile küçültüp satır içi yazar; CSP'deki sha256 özeti derlemede bu
// içerikten hesaplanır (betikler/basliklar.mjs). Bütçe: küçültülmüş hali <= 600 bayt.
//
// 1. Tema: localStorage 'tema' = 'acik' | 'koyu' ise <html data-tema> yazılır; yoksa sistem
//    tercihi izlenir (CSS color-scheme). Anahtarı tema.js de kullanır.
// 2. JS açık işareti: <html class="js">.
// 3. Dil: <html data-karsi> sayfanın öbür dildeki karşılığıdır. ?lang=en|tr öbür dile götürür;
//    parametre yoksa yalnız TR sayfasındaki, daha önce EN seçmiş ziyaretçi ('dil' = 'en')
//    /en/ karşılığına alınır. Tarayıcı dili okunmaz. Çapa (hash) korunur.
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

  const karsi = kok.dataset.karsi;
  if (!karsi) return;
  const ingilizce = kok.lang === 'en';
  const istenen = new URLSearchParams(location.search).get('lang');
  const gec = istenen === 'en' || istenen === 'tr'
    ? (istenen === 'en') !== ingilizce
    : !ingilizce && oku('dil') === 'en';
  if (gec) location.replace(karsi + location.hash);
})();
