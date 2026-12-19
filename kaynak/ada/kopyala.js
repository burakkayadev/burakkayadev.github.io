// Kopyalama adası (HEMEN_ADALAR): data-kopyala="#hedef" düğmesi hedefin metnini panoya yazar. Etiket "Kopyala"
// -> "Kopyalandı" (aynı hücrede çapraz geçiş, 150 ms; 2000 ms sonra geri döner) ve sonuç ekran okuyucuya
// duyurulur. Pano reddedilirse hedef metin seçili hale gelir ve düğmenin data-elle metni duyurulur
// ("... Ctrl+C ile kopyala"). Metinlerin hepsi sayfadan gelir (kaynak/metin/{tr,en}.json).

export default function kopyala(belge) {
  const dugmeler = belge.querySelectorAll('[data-kopyala]');
  if (!dugmeler.length) return;
  let duyuru = null;
  const duyur = (metin) => {
    if (!duyuru) {
      duyuru = belge.createElement('p');
      duyuru.className = 'gizli';
      duyuru.setAttribute('role', 'status');
      belge.body.append(duyuru);
    }
    duyuru.textContent = '';
    setTimeout(() => {
      duyuru.textContent = metin;
    }, 50);
  };
  for (const dugme of dugmeler) {
    const hazir = dugme.querySelector('.kopya-hazir');
    const tamam = dugme.querySelector('.kopya-tamam');
    let sayac = 0;
    const gizle = (oge, evet) => (evet ? oge?.setAttribute('aria-hidden', 'true') : oge?.removeAttribute('aria-hidden'));
    const durum = (bitti) => {
      dugme.dataset.durum = bitti ? 'tamam' : '';
      gizle(hazir, bitti);
      gizle(tamam, !bitti);
    };
    dugme.addEventListener('click', async () => {
      const hedef = belge.querySelector(dugme.dataset.kopyala);
      if (!hedef) return;
      const metin = hedef.textContent.trim();
      try {
        await navigator.clipboard.writeText(metin);
        durum(true);
        duyur(tamam?.textContent ?? '');
        clearTimeout(sayac);
        sayac = setTimeout(() => durum(false), 2000);
      } catch {
        const aralik = belge.createRange();
        aralik.selectNodeContents(hedef);
        const secim = getSelection();
        secim.removeAllRanges();
        secim.addRange(aralik);
        duyur(dugme.dataset.elle ?? '');
      }
    });
  }
}
