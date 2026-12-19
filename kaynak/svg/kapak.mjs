// Kapak çizimi (şartname bölüm 1 "İmza 1"): TOUCHLINE 27 maç motorunun kaydındaki 20 sn'lik golün
// kuşbakışı satır içi SVG'si. Veri derlemede veri/motor-kaydi.json'dan okunur; elle yazılmış koordinat yoktur.
//
//   Saha 105 × 68 m, birim 0,1 m (desimetre). Gol atan takım soldan sağa hücum eder; y aşağı doğru artar.
//   viewBox kenarlarda 2,5 m pay bırakır (kaleler, kale çizgisinin gerisine geçen top).
//   Saha çizgileri mürekkebin %40'ı, 1 px; golü atan takımın izleri 1 px düz, rakibinkiler 1 px noktalı;
//   top yolu 3 px; çizgi kalınlıkları ölçekten bağımsızdır (vector-effect: non-scaling-stroke).
//   İzler Douglas-Peucker ile sadeleşir (KAPAK_TOLERANS). Top yolunun köşelerinin kare numaraları
//   data-kare'de durur: kapak hareketi topu motorun kendi zamanının 16 katı hızında çizer (tema.js).
//   Renk currentColor'dan gelir; aynı çizim TL bölümünde <use> ile yeniden kullanılır (KAPAK_KIMLIK).
//
// Dar ekranda (<1280) kapak bu SVG'nin hücum üçte biri şeridini (3:1) gösterir: sayfa.css SVG'yi -90°
// döndürüp kale çizgisi üste gelecek biçimde kırpar. O kırpmanın sabitleri VIEWBOX'a bağlıdır
// (sayfa.css "Kapak çizimi: dar ekran şeridi"); VIEWBOX değişirse ikisi birlikte güncellenir.

import { html, ham } from '../sablon/esc.mjs';

// betikler/motor-kaydi.mjs içe aktarılmaz: o modül derle.mjs'i içe aktarır, derleme ise şablonları kendi üst düzey
// await'i sürerken yükler; döngü kilitlenir (gorseller.mjs'teki not). izCoz'un aynısı (biçim sürüm 1):
// ilk kare mutlak, sonrakiler bir önceki kareye göre fark.
export function izCoz(dizi, boyut = 2) {
  if (dizi.length % boyut !== 0) throw new Error(`kapak: iz uzunluğu ${dizi.length}, ${boyut}'nin katı değil`);
  const kareler = [];
  for (let i = 0; i < dizi.length; i += boyut) {
    const onceki = kareler[kareler.length - 1];
    kareler.push(Array.from({ length: boyut }, (_, j) => (onceki ? onceki[j] : 0) + dizi[i + j]));
  }
  return kareler;
}

export const VIEWBOX = Object.freeze({ x: -25, y: -25, genislik: 1100, yukseklik: 730 });
export const KAPAK_KIMLIK = 'kapak-saha';
// Sadeleştirme toleransı (desimetre). 4 dm (0,4 m) kapak ölçeğinde (1 dm ≈ 0,3-1,6 px) gözle ayırt edilmez.
export const KAPAK_TOLERANS = 4;

const VE = 'non-scaling-stroke';

/** Douglas-Peucker: [[x, y, kare], ...] noktalarından tolerans içinde kalan köşeleri döndürür (uçlar korunur). */
export function sadelestir(noktalar, tolerans) {
  if (noktalar.length <= 2) return noktalar.slice();
  const tut = new Uint8Array(noktalar.length);
  tut[0] = 1;
  tut[noktalar.length - 1] = 1;
  const yigin = [[0, noktalar.length - 1]];
  while (yigin.length) {
    const [bas, son] = yigin.pop();
    const [ax, ay] = noktalar[bas];
    const [bx, by] = noktalar[son];
    const dx = bx - ax;
    const dy = by - ay;
    const uzunluk = Math.hypot(dx, dy);
    let enUzak = -1;
    let enUzakMesafe = 0;
    for (let i = bas + 1; i < son; i += 1) {
      const [px, py] = noktalar[i];
      const mesafe = uzunluk === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * px - dx * py + bx * ay - by * ax) / uzunluk;
      if (mesafe > enUzakMesafe) {
        enUzakMesafe = mesafe;
        enUzak = i;
      }
    }
    if (enUzak > -1 && enUzakMesafe > tolerans) {
      tut[enUzak] = 1;
      yigin.push([bas, enUzak], [enUzak, son]);
    }
  }
  return noktalar.filter((_, i) => tut[i]);
}

/** Göreli yol verisi: "m x y dx dy dx dy ..." (tamsayı desimetre). */
function yol(noktalar) {
  let [px, py] = noktalar[0];
  let d = `m${px} ${py}`;
  for (let i = 1; i < noktalar.length; i += 1) {
    const [x, y] = noktalar[i];
    const dx = x - px;
    const dy = y - py;
    d += `${dx < 0 ? '' : ' '}${dx}${dy < 0 ? '' : ' '}${dy}`;
    px = x;
    py = y;
  }
  return d;
}

// Saha çizgileri (IFAB ölçüleri, desimetre): dış çizgi, orta çizgi ve yuvarlak, ceza ve kale alanları,
// ceza yayları, kaleler, köşe yayları. Ceza yayı: noktadan 9,15 m, ceza alanı çizgisinin (16,5 m) dışında kalan kısım.
const YAY_Y = Math.sqrt(91.5 ** 2 - 55 ** 2).toFixed(1);
const CIZGILER = [
  'M0 0H1050V680H0Z',
  'M525 0V680',
  'M433.5 340a91.5 91.5 0 1 0 183 0a91.5 91.5 0 1 0-183 0',
  'M0 138.4H165V541.6H0',
  'M1050 138.4H885V541.6H1050',
  'M0 248.4H55V431.6H0',
  'M1050 248.4H995V431.6H1050',
  `M165 ${(340 - YAY_Y).toFixed(1)}A91.5 91.5 0 0 1 165 ${(340 + Number(YAY_Y)).toFixed(1)}`,
  `M885 ${(340 - YAY_Y).toFixed(1)}A91.5 91.5 0 0 0 885 ${(340 + Number(YAY_Y)).toFixed(1)}`,
  'M0 303.4H-20V376.6H0',
  'M1050 303.4H1070V376.6H1050',
  'M10 0A10 10 0 0 1 0 10M1040 0A10 10 0 0 0 1050 10M0 670A10 10 0 0 1 10 680M1050 670A10 10 0 0 0 1040 680',
].join('');
const NOKTALAR = 'M110 340h0M940 340h0M525 340h0';

/**
 * Motor kaydından kapak verisi: sadeleşmiş izler, top yolu (köşe kare numaralarıyla), son konumlar ve gol anı.
 * kayit: veri/motor-kaydi.json (sürüm 1).
 */
export function kapakVerisi(kayit, tolerans = KAPAK_TOLERANS) {
  if (kayit?.surum !== 1) throw new Error('kapak: motor kaydı sürümü 1 değil');
  const sonKare = kayit.kare - 1;
  const izler = kayit.iz.oyuncular.map((dizi, i) => {
    const kareler = izCoz(dizi, 2);
    if (kareler.length !== kayit.kare) throw new Error(`kapak: ${i}. oyuncunun izi ${kareler.length} kare`);
    const noktalar = kareler.map(([x, y], k) => [x, y, k]);
    return { taraf: i < 11 ? 0 : 1, noktalar: sadelestir(noktalar, tolerans), son: kareler[sonKare] };
  });
  const top = izCoz(kayit.iz.top, 3);
  const topNoktalari = sadelestir(top.map(([x, y], k) => [x, y, k]), tolerans / 2);
  const golKaresi = kayit.gol.kare;
  return { izler, top: topNoktalari, gol: top[golKaresi].slice(0, 2), golKaresi, kare: kayit.kare };
}

/** Kapak SVG'si (kök <svg>, içinde <g id=KAPAK_KIMLIK>). etiket: erişilebilir ad (dil metni). */
export function kapakSvg(kayit, { etiket, sinif = 'saha' } = {}) {
  const v = kapakVerisi(kayit);
  const ev = v.izler.filter((iz) => iz.taraf === 0);
  const dep = v.izler.filter((iz) => iz.taraf === 1);
  const iz = (liste, sinifAdi) => liste.map((p) => `<path class="${sinifAdi}" vector-effect="${VE}" d="${yol(p.noktalar)}"/>`).join('');
  const sonNokta = (liste) => liste.map((p) => `M${p.son[0]} ${p.son[1]}h0`).join('');
  const kareler = v.top.map((n) => n[2]).join(' ');
  const govde = [
    `<g id="${KAPAK_KIMLIK}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">`,
    `<path class="cizgi" vector-effect="${VE}" stroke-opacity=".4" d="${CIZGILER}"/>`,
    `<path class="cizgi" vector-effect="${VE}" stroke-opacity=".4" stroke-width="4" d="${NOKTALAR}"/>`,
    `<g class="izler-ev">${iz(ev, 'iz')}</g>`,
    `<g class="izler-dep" stroke-dasharray="1 4">${iz(dep, 'iz')}</g>`,
    `<path class="son-ev" vector-effect="${VE}" stroke-width="6" d="${sonNokta(ev)}"/>`,
    `<path class="son-dep" vector-effect="${VE}" stroke-width="4" d="${sonNokta(dep)}"/>`,
    `<path class="top" vector-effect="${VE}" stroke-width="3" d="M${v.top.map(([x, y]) => `${x} ${y}`).join('L')}" data-kare="${kareler}" data-kare-sayisi="${v.kare}" data-gol="${v.golKaresi}"/>`,
    `<path class="gol" vector-effect="${VE}" stroke-width="12" d="M${v.gol[0]} ${v.gol[1]}h0"/>`,
    '</g>',
  ].join('');
  return html`<svg class="${sinif}" viewBox="${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.genislik} ${VIEWBOX.yukseklik}" width="${VIEWBOX.genislik}" height="${VIEWBOX.yukseklik}" role="img" aria-label="${etiket}">${ham(govde)}</svg>`;
}

/** Aynı çizimin <use> kopyası (TL bölümü, dar ekran). */
export function kapakKopyasi({ etiket, sinif = 'saha' } = {}) {
  return html`<svg class="${sinif}" viewBox="${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.genislik} ${VIEWBOX.yukseklik}" width="${VIEWBOX.genislik}" height="${VIEWBOX.yukseklik}" role="img" aria-label="${etiket}"><use href="#${KAPAK_KIMLIK}"/></svg>`;
}
