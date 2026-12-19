// Ortak belge iskeleti: <head> (CSP, dil karşılıkları, paylaşım etiketleri, varlıklar) ve <body>
// kabuğu. Metin kaynak/metin/{tr,en}.json'dan, her değer esc() üzerinden gelir.

import { html, ham } from './esc.mjs';

export const SITE = Object.freeze({
  adres: 'https://burakkayadev.com',
  ad: 'Burak Kaya',
  twitter: '@burakkayadev',
});

// Yedek yüz astarı (lider kararı L-2, temel.css '.astar'): her yerel yedek @font-face yüzü için
// bir sınıf; gövdenin ilk öğesi olarak, akış içinde (mutlak konumsuz) her sayfaya basılır. Yüz
// eklenirse buraya ve temel.css'e sınıfı eklenir; eksiğini dogrula.mjs ('yedek yüz astarı (L-2)')
// hata sayar.
export const ASTAR = Object.freeze(['govde', 'spot', 'kalin', 'h1en', 'govde-r', 'spot-r', 'kalin-r', 'h1en-r']);

const YEREL = Object.freeze({ tr: 'tr-TR', en: 'en-GB' });
const OG_YEREL = Object.freeze({ tr: 'tr_TR', en: 'en_GB' });
// Tarih her makinede aynı günü göstersin diye sabit saat dilimi (CI UTC'de çalışır).
const SAAT_DILIMI = 'Europe/Istanbul';

/**
 * Dil için metin işlevi: t('ana.h1') ya da t('nf.oneri', { proje: 'KolayKur' }).
 * Eksik anahtar ya da eksik yer tutucu değeri derlemeyi durdurur.
 */
export function sozluk(dil, metinler) {
  return (anahtar, degiskenler = {}) => {
    let deger = metinler;
    for (const parca of anahtar.split('.')) deger = deger?.[parca];
    if (typeof deger !== 'string') throw new Error(`Metin yok: ${dil}.${anahtar}`);
    return deger.replace(/\{(\w+)\}/g, (_, ad) => {
      if (!(ad in degiskenler)) throw new Error(`Yer tutucu değeri yok: ${dil}.${anahtar} {${ad}}`);
      return String(degiskenler[ad]);
    });
  };
}

/** Dile göre biçimleyiciler: 15.12.2026 / 15 Dec 2026; 0,31 / 0.31; 482 MB (1024 tabanı). */
export function bicimleyici(dil) {
  const yerel = YEREL[dil];
  const gun = new Intl.DateTimeFormat(yerel, dil === 'tr'
    ? { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: SAAT_DILIMI }
    : { day: 'numeric', month: 'short', year: 'numeric', timeZone: SAAT_DILIMI });
  const isoGun = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: SAAT_DILIMI,
  });
  const sayi = (n, secenek) => new Intl.NumberFormat(yerel, secenek).format(n);
  return {
    tarih: (zaman) => gun.format(new Date(zaman)),
    isoTarih: (zaman) => isoGun.format(new Date(zaman)),
    sayi,
    boyut(bayt) {
      const birimler = ['B', 'KB', 'MB', 'GB'];
      let deger = bayt;
      let i = 0;
      while (deger >= 1024 && i < birimler.length - 1) {
        deger /= 1024;
        i += 1;
      }
      const basamak = i > 0 && deger < 10 ? 1 : 0;
      return `${sayi(deger, { maximumFractionDigits: basamak, minimumFractionDigits: basamak })} ${birimler[i]}`;
    },
  };
}

const mutlak = (yol) => new URL(yol, SITE.adres).href;

function jsonLd(nesne) {
  // </script> kapanışı JSON içinde oluşamasın.
  return JSON.stringify(nesne).replace(/</g, '\\u003c');
}

/**
 * Tam HTML belgesi.
 * s.dil 'tr' | 'en'; s.yol sayfanın yolu; s.karsi { tr, en } dil karşılıkları (404'te yok);
 * s.dizinle false ise noindex ve canonical yok; s.og { gorsel, genislik, yukseklik, alt };
 * s.varliklar { css, js, font }; s.satirIci { bas, spek? }; s.csp meta CSP metni;
 * s.derleme { commit, tarih }; s.jsonld nesne dizisi; s.govde Ham; s.atla atlama bağlantısı metni.
 */
export function belge(s) {
  const karsiYol = s.karsi ? s.karsi[s.dil === 'tr' ? 'en' : 'tr'] : null;
  const dizinle = s.dizinle !== false;
  const kanonik = mutlak(s.yol);
  const ogYerelBaska = s.dil === 'tr' ? OG_YEREL.en : OG_YEREL.tr;
  return `${html`<!DOCTYPE html>
<html lang="${s.dil}"${karsiYol ? html` data-karsi="${karsiYol}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${s.csp}">
<script>${ham(s.satirIci.bas)}</script>
<title>${s.baslik}</title>
<meta name="description" content="${s.aciklama}">
${dizinle ? html`<link rel="canonical" href="${kanonik}">
` : html`<meta name="robots" content="noindex">
`}${s.karsi ? html`<link rel="alternate" hreflang="tr" href="${mutlak(s.karsi.tr)}">
<link rel="alternate" hreflang="en" href="${mutlak(s.karsi.en)}">
<link rel="alternate" hreflang="x-default" href="${mutlak(s.karsi.en)}">
` : ''}<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#F6F6F3" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#121110" media="(prefers-color-scheme: dark)">
<link rel="preload" href="${s.varliklar.font}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${s.varliklar.css}">
<script type="module" src="${s.varliklar.js}"></script>
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE.ad}">
<meta property="og:url" content="${kanonik}">
<meta property="og:title" content="${s.baslik}">
<meta property="og:description" content="${s.aciklama}">
<meta property="og:image" content="${mutlak(s.og.gorsel)}">
<meta property="og:image:width" content="${s.og.genislik}">
<meta property="og:image:height" content="${s.og.yukseklik}">
<meta property="og:image:alt" content="${s.og.alt}">
<meta property="og:locale" content="${OG_YEREL[s.dil]}">
<meta property="og:locale:alternate" content="${ogYerelBaska}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="${SITE.twitter}">
<meta name="twitter:creator" content="${SITE.twitter}">
<meta name="derleme" content="${s.derleme.commit} ${s.derleme.tarih}">
${(s.jsonld ?? []).map((nesne) => html`<script type="application/ld+json">${ham(jsonLd(nesne))}</script>
`)}${s.satirIci.spek ? html`<script type="speculationrules">${ham(s.satirIci.spek)}</script>
` : ''}</head>
<body>
<div class="astar" aria-hidden="true">${ASTAR.map((a) => html`<span class="astar-${a}"></span>`)}</div>
<a class="atla" href="#icerik">${s.atla}</a>
${s.govde}
</body>
</html>
`}`;
}
