// Görünüm adası (HEMEN_ADALAR: ilk modüle gömülür, sayfa açılırken bir kez çalışır).
//   1. Yazı yüzü kararı (lider kararı L-5): L-2'ye göre web fontu ilk boyamaya yetişirse kullanılır, yetişmezse o
//      görünümde yedek kalır. Chromium önceden yüklenen optional fontu ilk boyamaya kadar bekler ve geç geleni o
//      görünümde kullanmaz. Firefox ve WebKit ise ~100 ms'lik blok süresinde gelen fontu yerleşime alır; satır
//      sayısı yedekle ayrışan her metin kutusu kayar. Bu motorlarda font bu betik çalışırken hazır değilse kökte
//      .yedek açılır (sayfa.css): yığından web fontu çıkar, sayfa baştan sona yedekle kalır, hiçbir kutu yer
//      değiştirmez. Font önbellekteyse (sonraki görünüm) load() eşzamanlı biter ve web fontu kullanılır.
//      Bu modül Firefox'ta ilk boyamadan sonra çalışır: font ikisinin arasında geldiyse o an "loaded" görünür
//      ama ilk kare yedekle boyanmıştır. Bu yüzden karar yalnız "şimdi yüklü mü"ye değil, fontun ağdan
//      bitişinin (Resource Timing responseEnd) ilk boyamadan (Paint Timing) önce olup olmadığına da bakar;
//      sonra geldiyse yine .yedek açılır ve sayfa ilk karedeki yerleşimde kalır. Ölçü yoksa eski karar geçer.
//      Tek istisna: modül fonttan çok sonra çalıştıysa (belge zaman çizelgesinin son karesi fontun inişinden
//      100 ms ileride) web fontlu kare çoktan çizilmiştir; geri almak ikinci kayma olur, web fontu kalır.
//   2. Tema düğmesi: etiket geçilecek temadır (CSS seçer); tıklayınca kayıt 'tema' (bas.js ilk boyamadan önce
//      okur) ve -8° eğik silme (startViewTransition, 320 ms). Hareket azaltmada anında.
//   3. Kapak çizimi (sitenin tek orkestralı anı): oturumda bir kez, yazı yüzü kesinleşince ve çizim görünürken;
//      izler 400 ms opaklıkla oyuncu başına 12 ms kademeli, top yolu motorun kendi zamanının 16 katı hızında
//      (20 sn -> 1250 ms) stroke-dashoffset ile, gol noktası 120 ms. Varsayılan hal her zaman tam çizimdir:
//      hareket azaltmada, JS kapalıyken ve oturumun sonraki görünümlerinde çizim olduğu gibi durur.

const hareketAz = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const CIKIS = 'cubic-bezier(.23,1,.32,1)';

/** Font ilk boyamadan sonra indi ve o andan beri web fontlu kare çizilmedi mi? Ölçüler yoksa false. */
function boyamadanSonraGeldi(belge) {
  const bag = belge.querySelector('link[rel="preload"][as="font"]');
  const kaynak = bag ? performance.getEntriesByName(bag.href)[0] : null;
  const boyamalar = performance.getEntriesByType('paint').map((g) => g.startTime);
  if (!kaynak || !kaynak.responseEnd || !boyamalar.length) return false;
  if (kaynak.responseEnd <= Math.min(...boyamalar)) return false;
  const sonKare = Number(belge.timeline?.currentTime);
  return !(sonKare > kaynak.responseEnd + 100);
}

function yaziYuzu(belge, kok) {
  if (navigator.userAgentData) return;
  let yuz = null;
  belge.fonts.forEach((f) => {
    if (f.family.replace(/["']/g, '') === 'Bricolage Site') yuz = f;
  });
  if (!yuz) return;
  if (yuz.status === 'unloaded') yuz.load().catch(() => {});
  if (yuz.status === 'loaded' && !boyamadanSonraGeldi(belge)) return;
  kok.classList.add('yedek');
}

function temaDugmesi(belge, kok) {
  const dugme = belge.querySelector('[data-tema-dugme]');
  if (!dugme) return;
  dugme.addEventListener('click', () => {
    const koyu = kok.dataset.tema ? kok.dataset.tema === 'koyu' : matchMedia('(prefers-color-scheme: dark)').matches;
    const yeni = koyu ? 'acik' : 'koyu';
    const uygula = () => {
      kok.dataset.tema = yeni;
      try {
        localStorage.setItem('tema', yeni);
      } catch {
        // kayıt yoksa yalnız bu görünümde geçerli
      }
    };
    if (!belge.startViewTransition || hareketAz()) {
      uygula();
      return;
    }
    kok.classList.add('tema-gecisi');
    belge.startViewTransition(uygula).finished.finally(() => kok.classList.remove('tema-gecisi'));
  });
}

function kapak(belge, kok) {
  const svg = belge.querySelector('.kapak .saha');
  const top = svg?.querySelector('.top');
  if (!top || !svg.animate || hareketAz()) return;
  try {
    if (sessionStorage.getItem('kapak')) return;
  } catch {
    return;
  }
  const animler = [];
  const izler = svg.querySelectorAll('.iz');
  izler.forEach((iz, i) => animler.push(iz.animate({ opacity: [0, 1] }, { duration: 400, delay: i * 12, easing: CIKIS, fill: 'backwards' })));
  svg.querySelectorAll('.son-ev, .son-dep').forEach((s) => animler.push(s.animate({ opacity: [0, 1] }, { duration: 400, delay: izler.length * 12, easing: CIKIS, fill: 'backwards' })));

  // Top yolu: köşe k, motorun data-kare[k]. karesinde; çizim o anda köşeye kadar ilerlemiş olur.
  const noktalar = top.getAttribute('d').slice(1).split('L').map((p) => p.split(' ').map(Number));
  const kareler = top.dataset.kare.split(' ').map(Number);
  const son = Number(top.dataset.kareSayisi) - 1;
  const uzunluk = [0];
  for (let i = 1; i < noktalar.length; i += 1) {
    uzunluk.push(uzunluk[i - 1] + Math.hypot(noktalar[i][0] - noktalar[i - 1][0], noktalar[i][1] - noktalar[i - 1][1]));
  }
  const toplam = uzunluk[uzunluk.length - 1];
  top.style.strokeDasharray = `${toplam} ${toplam}`;
  const SURE = 1250;
  const BAS = 150;
  animler.push(top.animate(noktalar.map((_, i) => ({ offset: kareler[i] / son, strokeDashoffset: toplam - uzunluk[i] })), { duration: SURE, delay: BAS, easing: 'linear', fill: 'backwards' }));
  const gol = svg.querySelector('.gol');
  if (gol) animler.push(gol.animate({ opacity: [0, 1] }, { duration: 120, delay: BAS + (SURE * Number(top.dataset.gol)) / son, easing: 'ease', fill: 'backwards' }));
  animler.forEach((a) => a.pause());

  const oynat = () => {
    animler.forEach((a) => a.play());
    try {
      sessionStorage.setItem('kapak', '1');
    } catch {
      // oturum kaydı yoksa bir sonraki görünüm yine oynatır
    }
  };
  const hazir = kok.classList.contains('yedek') || belge.fonts.status === 'loaded'
    ? Promise.resolve()
    : Promise.race([belge.fonts.ready, new Promise((r) => setTimeout(r, 400))]);
  hazir.then(() => {
    if (!('IntersectionObserver' in window)) {
      oynat();
      return;
    }
    const gozcu = new IntersectionObserver((girdiler) => {
      if (!girdiler.some((g) => g.isIntersecting)) return;
      gozcu.disconnect();
      oynat();
    });
    gozcu.observe(svg);
  });
}

export default function tema(belge) {
  const kok = belge.documentElement;
  yaziYuzu(belge, kok);
  temaDugmesi(belge, kok);
  kapak(belge, kok);
}
