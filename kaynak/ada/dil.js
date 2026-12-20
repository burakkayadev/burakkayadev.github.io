// Adres ve dil adası (HEMEN_ADALAR).
//   1. Başlıktaki dil bağlantısı aynı sayfanın karşılığına çapayı koruyarak gider ve seçimi 'dil' olarak kaydeder
//      (bas.js yalnız dışarıdan girişte okur; Türkçe seçimi de yazılır, kayıtlı 'en' Türkçeye geçince silinmiş olur).
//      Tarayıcı dili Türkçe değilse Türkçe sayfadaki bağlantı "Read in English" olur (sayfa.css: yeri baştan ayrılı,
//      dar ekranda kısa etiket). Geçiş -8° eğik silmeyle: sayfa kapak rengiyle örtülür, sonra karşı dile gidilir
//      (320 ms). Hareket azaltmada ya da yeni sekmede doğrudan gidilir.
//   2. 404: yoldan en yakın projeyi bulur, öneri cümlesini (data-oneri kalıbı) o projeye indirir. Yakın proje
//      yoksa üç proje listesi kalır. İki cümlenin ortak kabının yüksekliği korunur: cümleler birbirine yapışık
//      kalır, ayrılan boşluk kabın sonunda durur, altındaki hiçbir kutu yer değiştirmez.

const sade = (metin) => metin.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ç/g, 'c').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/[^a-z0-9]/g, '');

// Proje başına yolda aranan biçimler (sade).
const BICIMLER = { tl: ['touchline27', 'touchline', 'tl'], tt: ['tektikla', 'tt'], kk: ['kolaykur', 'kk'] };

function mesafe(a, b) {
  let onceki = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const simdi = [i];
    for (let j = 1; j <= b.length; j += 1) {
      simdi[j] = Math.min(onceki[j] + 1, simdi[j - 1] + 1, onceki[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    onceki = simdi;
  }
  return onceki[b.length];
}

/** Yoldaki parçalara en yakın proje; benzerlik %60'ın altındaysa null. */
export function enYakinProje(yol) {
  const parcalar = decodeURIComponent(yol).split(/[/._-]+/).map(sade).filter(Boolean);
  const tumu = sade(decodeURIComponent(yol));
  if (tumu) parcalar.push(tumu);
  let en = null;
  let skor = 0;
  for (const [kimlik, bicimler] of Object.entries(BICIMLER)) {
    for (const parca of parcalar) {
      for (const bicim of bicimler) {
        const s = bicim.length < 3 ? Number(parca === bicim) : 1 - mesafe(parca, bicim) / Math.max(parca.length, bicim.length);
        if (s > skor) {
          skor = s;
          en = kimlik;
        }
      }
    }
  }
  return skor >= 0.6 ? en : null;
}

function dilBaglantisi(belge, kok) {
  const bag = belge.querySelector('.ust a[hreflang]');
  if (!bag) return;
  if (kok.lang === 'tr' && !/^tr\b/i.test(navigator.language || '')) bag.classList.add('dil-uzun-acik');
  bag.addEventListener('click', (olay) => {
    try {
      localStorage.setItem('dil', bag.hreflang);
    } catch {
      // kayıt yoksa seçim bu gezinmeyle sınırlı
    }
    const adres = new URL(bag.getAttribute('href'), location.href);
    adres.hash = location.hash;
    bag.href = adres.href;
    if (olay.button !== 0 || olay.metaKey || olay.ctrlKey || olay.shiftKey || olay.altKey) return;
    if (!belge.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    olay.preventDefault();
    kok.classList.add('dil-gecisi');
    belge.startViewTransition(() => kok.classList.add('dil-ortu')).finished.finally(() => location.assign(adres.href));
  });
  addEventListener('pageshow', (olay) => {
    if (olay.persisted) kok.classList.remove('dil-ortu', 'dil-gecisi');
  });
}

function oneri(belge) {
  const cumleler = belge.querySelectorAll('[data-oneri]');
  if (!cumleler.length) return;
  const kimlik = enYakinProje(location.pathname);
  if (!kimlik) return;
  const kap = cumleler[0].parentElement;
  kap.style.minBlockSize = `${kap.getBoundingClientRect().height}px`;
  for (const p of cumleler) {
    const bag = p.querySelector(`a[data-proje="${kimlik}"]`);
    const [on, arka = ''] = p.dataset.oneri.split('{proje}');
    if (!bag) continue;
    p.replaceChildren(on, bag, arka);
  }
}

export default function dil(belge) {
  dilBaglantisi(belge, belge.documentElement);
  oneri(belge);
}
