// Güvenlik ve önbellek başlıklarının tek kaynağı (şartname bölüm 7 ve 8).
//
// Cloudflare Workers için dist/_headers ve GitHub Pages için <meta http-equiv=CSP> aynı yönerge
// listesinden üretilir. Satır içi betiklere yalnız sha256 özetiyle izin verilir; 'unsafe-inline'
// yoktur. frame-ancestors meta etiketinde geçersizdir (tarayıcı uyarı verir), yalnız başlıkta yazılır.

import { createHash } from 'node:crypto';

export const KOKENLER = Object.freeze({
  github: 'https://burakkayadev.github.io',
  cfBetik: 'https://static.cloudflareinsights.com',
  cfOlcum: 'https://cloudflareinsights.com',
});

// Meta etiketinde geçersiz olan yönergeler.
const YALNIZ_BASLIK = new Set(['frame-ancestors', 'report-uri', 'sandbox']);

/** Satır içi betik içeriğinin CSP kaynak ifadesi: 'sha256-<base64>'. */
export function ozet(icerik) {
  return `'sha256-${createHash('sha256').update(icerik, 'utf8').digest('base64')}'`;
}

function ozetleriDuzenle(ozetler) {
  return [...new Set(ozetler)].sort();
}

/** CSP yönergeleri, şartnamedeki sırayla. */
export function cspYonergeleri(ozetler = []) {
  return [
    ['default-src', ["'none'"]],
    ['script-src', ["'self'", ...ozetleriDuzenle(ozetler), KOKENLER.cfBetik]],
    ['style-src', ["'self'"]],
    ['img-src', ["'self'", 'data:']],
    ['media-src', [KOKENLER.github]],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", KOKENLER.cfOlcum]],
    ['frame-src', [KOKENLER.github]],
    ['base-uri', ["'none'"]],
    ['form-action', ["'none'"]],
    ['frame-ancestors', ["'none'"]],
  ];
}

/** CSP metni. meta: true ise yalnız başlıkta geçerli yönergeler çıkarılır. */
export function cspMetni(ozetler = [], { meta = false } = {}) {
  return cspYonergeleri(ozetler)
    .filter(([ad]) => !(meta && YALNIZ_BASLIK.has(ad)))
    .map(([ad, degerler]) => `${ad} ${degerler.join(' ')}`)
    .join('; ');
}

// Mevcut .com başlıklarından korunanlar (HSTS ve Permissions-Policy aynı değerde) ve şartnamenin
// eklediği COOP. HSTS'ye includeSubDomains onaysız eklenmez.
export const EK_BASLIKLAR = Object.freeze([
  ['X-Content-Type-Options', 'nosniff'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ['X-Frame-Options', 'DENY'],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'],
  ['Strict-Transport-Security', 'max-age=31536000'],
]);

export const ONBELLEK = Object.freeze({
  html: 'public, max-age=0, must-revalidate',
  kalici: 'public, max-age=31536000, immutable',
});

// İçerik özetli adla yazılan dosyaların klasörleri (derle.mjs). Buradaki her dosyanın adı
// içeriğiyle değişmelidir; yoksa kalıcı önbellek bayat dosya gösterir.
export const KALICI_YOLLAR = Object.freeze(['/css/*', '/fonts/*', '/js/*']);

/**
 * dist/_headers metni. Cloudflare aynı başlığı iki kuralda virgülle birleştirir; bu yüzden
 * kalıcı klasörlerde Cache-Control önce '! Cache-Control' ile ayrılır, sonra yeniden yazılır.
 * '/*' kuralı UTF-8 bayt sırasında '/css/*' vb. kurallardan önce çalışır ('*' 0x2A < 'c').
 */
export function headersMetni(ozetler = []) {
  const satirlar = [
    '# Uretici: betikler/derle.mjs, kaynak: betikler/basliklar.mjs. Elle duzenlemeyin.',
    '/*',
    `  Content-Security-Policy: ${cspMetni(ozetler)}`,
    ...EK_BASLIKLAR.map(([ad, deger]) => `  ${ad}: ${deger}`),
    `  Cache-Control: ${ONBELLEK.html}`,
    '',
  ];
  for (const yol of KALICI_YOLLAR) {
    satirlar.push(yol, '  ! Cache-Control', `  Cache-Control: ${ONBELLEK.kalici}`, '');
  }
  return satirlar.join('\n');
}

/** _headers metnini kurallara çözer: [{ desen, ayir: [ad], ata: [[ad, deger]] }]. */
export function headersCoz(metin) {
  const kurallar = [];
  let gecerli = null;
  for (const satir of metin.split('\n')) {
    if (!satir.trim() || satir.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(satir)) {
      gecerli = { desen: satir.trim(), ayir: [], ata: [] };
      kurallar.push(gecerli);
      continue;
    }
    if (!gecerli) throw new Error(`_headers: kuralsız başlık satırı: ${satir}`);
    const icerik = satir.trim();
    if (icerik.startsWith('! ')) {
      gecerli.ayir.push(icerik.slice(2).trim().toLowerCase());
      continue;
    }
    const iki = icerik.indexOf(':');
    if (iki < 1) throw new Error(`_headers: 'Ad: değer' biçiminde değil: ${satir}`);
    gecerli.ata.push([icerik.slice(0, iki).trim(), icerik.slice(iki + 1).trim()]);
  }
  return kurallar;
}

function desenUyar(desen, yol) {
  const kalip = desen.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${kalip}$`).test(yol);
}

/**
 * Bir yol için etkin başlıklar; Cloudflare Workers Static Assets kuralları:
 * eşleşen kurallar desenin UTF-8 bayt sırasıyla çalışır, her kuralda önce '!' ayırmaları,
 * sonra atamalar; aynı başlık iki kez atanırsa değerler ', ' ile birleşir.
 */
export function etkinBasliklar(kurallar, yol) {
  const sirali = kurallar
    .filter((k) => desenUyar(k.desen, yol))
    .sort((a, b) => Buffer.compare(Buffer.from(a.desen, 'utf8'), Buffer.from(b.desen, 'utf8')));
  const sonuc = new Map();
  for (const kural of sirali) {
    for (const ad of kural.ayir) sonuc.delete(ad);
    for (const [ad, deger] of kural.ata) {
      const anahtar = ad.toLowerCase();
      sonuc.set(anahtar, sonuc.has(anahtar) ? `${sonuc.get(anahtar)}, ${deger}` : deger);
    }
  }
  return sonuc;
}
