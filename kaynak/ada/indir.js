// İndirme adası (HEMEN_ADALAR): işletim sistemine göre indirme düğmesi (şartname bölüm 5 "İndir").
// JS kapalıyken düğmeler Windows dosyasına gider ve bütün platformlar İndirmeler tablosunda listelidir. JS açıkken
// UA-CH (yedek: UA) ile uygun dosya öne alınır: Windows .exe, Linux tar.gz (yalnız TL), Android APK; macOS ve
// iOS'ta TL için "Tarayıcıda oyna", araçlar için "Bu cihaz için sürüm yok" (tabloya gider). Veri ve metin sayfadaki
// #indir-veri bloğundan gelir (ortak.mjs indirVerisi). Düğmenin boyu ve yeri metinden bağımsızdır (sayfa.css).
// Bir dosya indirilince düğmenin altında "Sonraki adım" görünür: dosyayı aç, özetini doğrula (yalnız imzasız
// olduğu doğrulanan dosyada SmartScreen yönergesi verilir; bu dosyalar için doğrulanmadı, yönerge yok).
// Yazdırmada Doğrula alanları açılır: tablo tam adres ve özetle basılır.

export function isletimSistemi(gezgin = navigator) {
  const platform = (gezgin.userAgentData?.platform ?? '').toLowerCase();
  const ua = gezgin.userAgent ?? '';
  if (platform === 'android' || /Android/.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && gezgin.maxTouchPoints > 1)) return 'ios';
  if (platform === 'windows' || /Windows/.test(ua)) return 'windows';
  if (platform === 'macos' || /Mac OS X/.test(ua)) return 'mac';
  if (platform === 'chrome os' || /CrOS/.test(ua)) return 'diger';
  if (platform === 'linux' || /Linux/.test(ua)) return 'linux';
  return 'diger';
}

export default function indir(belge) {
  const kaynak = belge.getElementById('indir-veri');
  if (kaynak) {
    const veri = JSON.parse(kaynak.textContent);
    const os = isletimSistemi();
    for (const dugme of belge.querySelectorAll('[data-indir]')) {
      const proje = veri[dugme.dataset.indir];
      const s = proje?.[os] ?? proje?.diger;
      if (!s) continue;
      dugme.dataset.os = s === proje.diger ? 'diger' : os;
      if (os === 'windows' && s === proje.windows) continue;
      dugme.href = s.u;
      if ('kisa' in dugme.dataset) {
        dugme.querySelector('.indir-ad').textContent = s.r;
        continue;
      }
      dugme.querySelector('.indir-on').textContent = s.a;
      dugme.querySelector('.indir-eylem').textContent = s.e;
      dugme.querySelector('.indir-orta').textContent = s.b;
      dugme.querySelector('.indir-ek').textContent = s.k;
    }

    // Sonraki adım: yalnız dosya indiren düğmede, bir kez.
    belge.addEventListener('click', (olay) => {
      const dugme = olay.target.closest('.indir-dugme');
      const proje = dugme && veri[dugme.dataset.indir];
      const s = proje?.[dugme.dataset.os];
      if (!s?.f || dugme.nextElementSibling?.classList.contains('sonraki')) return;
      const not = belge.createElement('p');
      not.className = 'sonraki';
      not.setAttribute('role', 'status');
      const bag = belge.createElement('a');
      bag.href = `#${s.d}`;
      bag.textContent = veri.m.b;
      bag.addEventListener('click', () => {
        const alan = belge.getElementById(s.d);
        if (alan) alan.open = true;
      });
      not.append(`${veri.m.s} `, bag);
      dugme.after(not);
    });
  }

  const acilanlar = [];
  addEventListener('beforeprint', () => {
    for (const d of belge.querySelectorAll('.surum details:not([open])')) {
      d.open = true;
      acilanlar.push(d);
    }
  });
  addEventListener('afterprint', () => {
    for (const d of acilanlar.splice(0)) d.open = false;
  });
}
