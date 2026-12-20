// Görünüm adası (HEMEN_ADALAR: ilk modüle gömülür, sayfa açılırken bir kez çalışır).
//   1. Yazı yüzü işareti (lider kararı L-9). Yazı yüzü kararı baş betiğinde (bas.js) ilk boyamadan önce verilir ve
//      görünüm boyunca değişmez; bu ada kökün sınıfına dokunmaz, zamanlamaya bakmaz. Yalnız sonraki görünüm için
//      işareti tutar: web fontu başarıyla yüklenince localStorage 'f1' = font yolu (ön yükleme bağlantısının href'i)
//      yazılır. Dosya o an HTTP önbelleğindedir; sonraki görünümde bas.js kökte .f1 açar ve font ilk boyamadan
//      itibaren kullanılır. Yüklenemezse (ağ hatası, bozuk dosya) işaret silinir. .f1 yokken font belgeye eklenmeyen
//      ayrı bir FontFace ile yüklenir (ön yüklenen yanıt kullanılır): belgenin yazı tipi kümesi değişmez, hiçbir kutu
//      yeniden dizilmez. .f1 açıkken belgedeki yüzün sonucu beklenir; font önbellekten gelmediyse (önbellek silinmiş)
//      o görünüm yine değişmez (font-display: optional) ve işaret bu yüklemenin sonucuyla doğrulanır ya da silinir.
//   2. Tema düğmesi: etiket geçilecek temadır (CSS seçer); tıklayınca kayıt 'tema' (bas.js ilk boyamadan önce
//      okur) ve -8° eğik silme (startViewTransition, 320 ms). Hareket azaltmada anında.
//   3. Kapak çizimi (sitenin tek orkestralı anı): oturumda bir kez, çizim görünür olunca (yazı yüzü ilk boyamadan
//      önce kesinleştiği için font beklenmez);
//      izler 400 ms opaklıkla oyuncu başına 12 ms kademeli, top yolu motorun kendi zamanının 16 katı hızında
//      (20 sn -> 1250 ms) stroke-dashoffset ile, gol noktası 120 ms. Varsayılan hal her zaman tam çizimdir:
//      hareket azaltmada, JS kapalıyken ve oturumun sonraki görünümlerinde çizim olduğu gibi durur.

const hareketAz = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const CIKIS = 'cubic-bezier(.23,1,.32,1)';

function yaziYuzuIsareti(belge, kok) {
  const yol = belge.querySelector('link[rel="preload"][as="font"]')?.getAttribute('href');
  if (!yol || typeof FontFace !== 'function') return;
  const isaretle = (yuklendi) => {
    try {
      if (yuklendi) localStorage.setItem('f1', yol);
      else localStorage.removeItem('f1');
    } catch {
      // kayıt yoksa her görünüm yedek yüzle açılır
    }
  };
  let yuz = null;
  belge.fonts.forEach((f) => {
    if (f.family.replace(/["']/g, '') === 'Bricolage Site') yuz = f;
  });
  // Ayrı yüz, temel.css'teki @font-face ile aynı aile ve tanımlayıcılarla kurulur (font-display hariç: optional,
  // Firefox ve WebKit'te ~100 ms'yi aşan yüklemeyi başarısız sayar; işaret yalnız gerçek yükleme hatasında silinmeli).
  (yuz ?? new FontFace('Bricolage Site', `url("${yol}") format("woff2")`, { weight: '400 800', style: 'normal' }))
    .load().then(() => isaretle(true), () => isaretle(false));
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

function kapak(belge) {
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
}

// 4. Ekran altı bölümler (lider kararı L-10): sayfa.css onları ilk yerleşimde atlar (content-visibility: auto).
//    Çapaya gidilirken tahmini boy hedefi saptırmasın diye adreste çapa varsa hemen, yoksa ilk çapa tıklamasında ya
//    da ilk tuşta <main>'e .tam konur: bölümlerin hepsi bir kez çizilir, kaydırma gerçek boylarla hesaplanır.
//    Kökün (<html>) sınıfına dokunulmaz.
function bolumler(belge) {
  const ana = belge.querySelector('main');
  if (!ana) return;
  const ac = () => ana.classList.add('tam');
  if (location.hash) {
    ac();
    return;
  }
  belge.addEventListener('click', (olay) => {
    if (olay.target instanceof Element && olay.target.closest('a[href*="#"]')) ac();
  }, { capture: true });
  belge.addEventListener('keydown', ac, { once: true, capture: true });
}

export default function tema(belge) {
  const kok = belge.documentElement;
  yaziYuzuIsareti(belge, kok);
  temaDugmesi(belge, kok);
  kapak(belge);
  bolumler(belge);
}
