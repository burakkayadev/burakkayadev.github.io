#!/usr/bin/env node
// Doğrulama: derlenmiş dist/ ve depo değişmezleri (şartname yayın akışı adım 3, 1. paket kabulü).
//
//   npm run build && npm run dogrula
//   node betikler/dogrula.mjs --dist <yol>
//
// Her denetim TAMAM ya da HATA satırı yazar; bir HATA bile varsa çıkış kodu 1.
//
// Lider kararları (19.12.2026; L-9..L-11 20.12.2026). Şartnameyle çelişirse bunlar geçerlidir; şartname dosyası
// değişmez, kararlar burada kayıtlıdır ve aşağıdaki denetimlerle zorlanır. Kusur sayılmazlar.
//   L-2  Font kayması: geç gelen web fontu yerleşimi hiç değiştirmez. Tek font dosyası
//        <link rel="preload"> ile istenir ve font-display: optional'dır (ilk boyamaya yetişirse
//        kullanılır, yetişmezse o görünümde yedek kalır, sonraki görünümde önbellekten gelir).
//        Yedek yazı tipinin metrik eşlemesi (size-adjust, ascent-override, descent-override)
//        korunur; swap ile geç değişim yoktur. Denetim: 'yazı tipi yükleme (L-2)'.
//        Firefox, yığındaki ilk yüz (web fontu) yüklenirken sonraki yerel yedek yüzleri yüklemez
//        ve genel yazı tipiyle çizer; yedekler sonra yüklenince yerleşim değişir. Bu yüzden her
//        sayfada gövdenin ilk öğesi, akış içinde, görünmez bir astardır: her yerel yedek yüzü ilk
//        yerleşimde ister (temel.css '.astar', yerlesim.mjs ASTAR). Mutlak konumlu astar yetmez:
//        Firefox onu akıştan sonra dizer, ilk yerleşim yine genel yazı tipiyle olur. Denetim:
//        'yedek yüz astarı (L-2)'. Windows'taki WebKit local() adını aile adı olarak çözdüğü için
//        kalın yedek yüzlerin sonunda local("Arial") vardır (temel.css notu). Ölçüm: woff2 1,5 s
//        geciktirilmişken 320-2560 px 18 genişlikte, TR ve EN'de Chrome CLS 0; Firefox ve
//        WebKit'te ilk yerleşimdeki (DOMContentLoaded) ve 650 ms'deki öğe kutuları, font geldikten
//        sonrakilerle aynı (fark 0 px). Yani "görünüm içinde kayma yok" yalnız geç gelen font için
//        doğrudur. Eski kalıntı (L-5: Firefox ve WebKit'te ~100 ms'lik blok süresinde gelen fontla
//        görünüm içi kayma) L-9 ile kökten kapandı.
//   L-9  (20.12) Yazı yüzü kararı ilk boyamadan önce, görünüm başına bir kez verilir ve o görünüm
//        boyunca hiç değişmez; zamanlamaya bağlı karar yoktur. Baş betiği (bas.js) localStorage 'f1'
//        bu derlemenin font yolunu gösteriyorsa kökte .f1 açar (font daha önce başarıyla yüklendi,
//        HTTP önbelleğinde); yoksa sayfa o görünümde yedek yüzle kalır. .f1 yokken web fontu hiçbir
//        yığında yoktur (sayfa.css ':root:not(.f1)'), geç gelen font hiçbir kutuyu yeniden dizemez.
//        İşareti tema.js, belgedeki @font-face yüzü yüklenince yazar (Firefox fontu yalnız bu yolla
//        sonraki görünümün ilk yerleşimine yetiştirir), yüklenemezse siler; kök sınıfına dokunmaz.
//        JS kapalıyken yedek yüz. Preload kalır (sonraki görünüm için önbellek). Denetim: 'yazı yüzü
//        kararı (L-9)'; tarayıcı ölçümü sinama/ana.spec.mjs 'L-9' sınamaları (3 motor).
//   L-10 (20.12) Mobil TBT <= 50 ms gevşetilmez. Lighthouse (simulate) ilk modülün görevine düşen ilk
//        tam yerleşimi gecikmeli ağ zamanında, FCP'den sonra sayar; kaldıraç ekran altı bölümlerde
//        content-visibility: auto (sayfa.css, yalnız JS açıkken) ve çapa / klavye / adreste çapa
//        varken tema.js'in <main>'e koyduğu .tam (bölümler bir kez çizilir, çapa sapmaz).
//   L-11 (20.12) Sürüm tabloları ortak ızgarada (table-layout: fixed); tarihler bölünmez boşlukla
//        (ortak.mjs tarihMetni); "Sürüm notları" etkin alanı 44 px (satır içi istisna değil). Şartname
//        sapmaları kabul: "Read in English" etiketi yalnız >= 768 px'te (dar ekranda "English");
//        "Tarayıcıda oyna" altında ölçülmüş boyut yokken mevcut cümle kalır.
//   L-3a --sinir mürekkebin %56'sı. Şartnamedeki %55 kendi eşiğiyle çelişiyor: bu betiğin
//        ölçümüyle %55'te sınır / sarı 3,42 (< 3,46). Denetim: 'belirteç hex değerleri' tam %56
//        ister; eşikler 'kontrast (kabul: 9 eşik)' denetiminde.
//   L-3b OpenType özellikleri 13 değil 7: kern, case, frac, locl, pnum, sups, tnum. liga ve calt
//        kaynak fontta yok; lnum, ccmp, mark ve mkmk bu karakter kümesinde boş kaldığı için alt
//        kümede düşer. Denetim: yazi-tipi.py --denetle bu yediyi ister ('yazı tipi (fontTools)').

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, posix, relative, resolve } from 'node:path';
import { brotliCompressSync, constants as zlibSabit } from 'node:zlib';

import { HtmlValidate } from 'html-validate';

import { cspMetni, EK_BASLIKLAR, etkinBasliklar, headersCoz, ONBELLEK, ozet } from './basliklar.mjs';
// derle.mjs içe aktarılırken Node sürümü package.json engines.node'a göre denetlenir;
// desteklenmeyen sürümde bu betik de açık hatayla 1 döner (aşağıdaki import.meta.main'e varmadan).
import { KOK } from './derle.mjs';

const SITE = 'https://burakkayadev.com';

// Bütçeler (şartname bölüm 7). KB = 1000 bayt (sıkı yorum).
export const BUTCE = Object.freeze({ htmlBr: 16_000, cssBr: 12_000, ilkJsBr: 4_000, basBetigi: 600, font: 72_000 });

// Bölüm 3 hex değerleri ve kontrast eşikleri. kabul: 1. paket kabul satırındaki dokuz değer.
export const BEKLENEN_HEX = Object.freeze({
  '--zemin': ['#F6F6F3', '#121110'],
  '--yuzey': ['#F6F6F3', '#1D1C1A'],
  '--murekkep': ['#1A1815', '#F3F2EE'],
  '--hata': ['#B42318', '#FF8A7A'],
  '--sari': '#FFC42E',
  '--gece': '#121110',
  '--gece-derin': '#0A0908',
  '--gece-murekkep': '#F3F2EE',
});
export const ESIKLER = Object.freeze([
  ['mürekkep / zemin (açık)', ['--murekkep', 0], ['--zemin', 0], 16.36, true],
  ['mürekkep / sarı', ['--murekkep', 0], ['--sari'], 11.12, true],
  ['ikincil / zemin (açık)', ['--ikincil', 0], ['--zemin', 0], 6.27, true],
  ['ikincil / sarı', ['--ikincil', 0], ['--sari'], 5.2, true],
  ['sınır / zemin (açık)', ['--sinir', 0], ['--zemin', 0], 3.86, true],
  ['sınır / sarı', ['--sinir', 0], ['--sari'], 3.46, true],
  ['gece-mürekkep / gece', ['--gece-murekkep'], ['--gece'], 16.84, true],
  ['ikincil / zemin (koyu)', ['--ikincil', 1], ['--zemin', 1], 8.52, true],
  ['sınır / zemin (koyu)', ['--sinir', 1], ['--zemin', 1], 5.68, true],
  ['gece-mürekkep / gece-derin', ['--gece-murekkep'], ['--gece-derin'], 17.76, false],
  ['mürekkep / yüzey (koyu)', ['--murekkep', 1], ['--yuzey', 1], 15.2, false],
  ['hata / zemin (açık)', ['--hata', 0], ['--zemin', 0], 6.07, false],
  ['hata / zemin (koyu)', ['--hata', 1], ['--zemin', 1], 8.23, false],
  ['birincil düğme sarısı / zemin (koyu)', ['--dugme-zemin', 1], ['--zemin', 1], 11.84, false],
]);
// Saydam tonlar mürekkebin yüzdesidir: ikincil %70, çizgi %16 (bölüm 3), sınır %56 (lider kararı L-3a).
export const SAYDAMLIK = Object.freeze({ '--ikincil': 0.7, '--sinir': 0.56, '--cizgi': 0.16 });

// Şartname paleti: derlenmiş CSS'teki her renk bunlardan biri (saydamlık serbest). #fff yalnız
// birincil düğmenin basılı rengini açmak için karışımda; #000 yalnız saydam (#0000).
const PALET = new Set(['F6F6F3', '1A1815', 'FFC42E', '121110', '0A0908', 'F3F2EE', '1D1C1A', 'B42318', 'FF8A7A', 'FFFFFF', '000000']);
const YASAK_CSS = [
  [/backdrop-filter/i, 'backdrop-filter'],
  [/gradient\(/i, 'gradyan'],
  [/box-shadow/i, 'box-shadow'],
  [/text-shadow/i, 'text-shadow'],
  [/drop-shadow\(/i, 'drop-shadow'],
  [/999px/, '999px hap köşe'],
  [/transition(-property)?:\s*all\b/i, 'transition: all'],
];
// Canlanabilen özellikler (bölüm 4): hareket transform/opacity/clip-path/stroke-dashoffset; renk
// geçişleri; dialog ve details için ayrık geçişler ve interpolate-size.
const GECIS_IZINLI = new Set([
  'none', 'transform', 'translate', 'scale', 'rotate', 'opacity', 'clip-path', 'stroke-dashoffset',
  'color', 'background-color', 'border-color', 'outline-color', 'text-decoration-color',
  'text-decoration-thickness', 'fill', 'stroke', 'display', 'overlay', 'content-visibility',
  'block-size', 'height',
]);

const PAKET_YOLLARI = ['package.json', 'package-lock.json', '.nvmrc', '.gitignore', '.gitattributes', 'betikler', 'kaynak', 'sinama', '.github'];
const METIN_UZANTI = new Set(['.html', '.css', '.js', '.mjs', '.json', '.xml', '.txt', '.svg', '.yml', '.yaml', '.py', '.md', '']);
const ESKI_YAYIN = ['index.html', '404.html', 'css', 'js', 'fonts/bricolage-var.woff2'];

// --- Yardımcılar -----------------------------------------------------------------------------

export function dosyalar(dizin, kok = dizin) {
  if (!existsSync(dizin)) return [];
  const sonuc = [];
  for (const ad of readdirSync(dizin)) {
    const yol = join(dizin, ad);
    if (ad === 'node_modules' || ad === '.git') continue;
    if (statSync(yol).isDirectory()) sonuc.push(...dosyalar(yol, kok));
    else sonuc.push(relative(kok, yol).split('\\').join('/'));
  }
  return sonuc.sort();
}

const VARLIK = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
export function varlikCoz(metin) {
  return metin.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tam, govde) => {
    if (govde[0] === '#') {
      const kod = govde[1].toLowerCase() === 'x' ? parseInt(govde.slice(2), 16) : parseInt(govde.slice(1), 10);
      return String.fromCodePoint(kod);
    }
    return VARLIK[govde.toLowerCase()] ?? tam;
  });
}

/** Etiketler ve öznitelikleri (çift tırnaklı değerler; şablonlarımız yalnız bunu üretir). */
export function etiketler(htmlMetni) {
  const sonuc = [];
  const govde = htmlMetni.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (s) => s.replace(/>[\s\S]*<\//, '></'));
  for (const [, ad, oz] of govde.matchAll(/<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*\/?>/g)) {
    const oznitelik = {};
    for (const [, a, d] of oz.matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) oznitelik[a.toLowerCase()] = d === undefined ? '' : varlikCoz(d);
    sonuc.push({ ad: ad.toLowerCase(), oz: oznitelik });
  }
  return sonuc;
}

/** Çalışan satır içi betikler (JSON-LD gibi veri blokları hariç). */
export function satirIciBetikler(htmlMetni) {
  const sonuc = [];
  for (const [, oz, icerik] of htmlMetni.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\ssrc=/.test(oz)) continue;
    const tur = /\stype="([^"]*)"/.exec(oz)?.[1]?.toLowerCase() ?? '';
    if (['', 'module', 'text/javascript', 'speculationrules'].includes(tur)) sonuc.push({ tur: tur || 'klasik', icerik });
  }
  return sonuc;
}

export function gorunurMetin(htmlMetni) {
  return varlikCoz(htmlMetni
    .replace(/<head\b[\s\S]*?<\/head>/i, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' '));
}

/** Virgülle ayrılmış CSS değerini üst düzeyde böler (cubic-bezier(a, b) içini bölmez). */
export function ustDuzeyBol(deger) {
  const parcalar = [];
  let derinlik = 0;
  let bas = 0;
  for (let i = 0; i < deger.length; i += 1) {
    if (deger[i] === '(') derinlik += 1;
    else if (deger[i] === ')') derinlik -= 1;
    else if (deger[i] === ',' && derinlik === 0) {
      parcalar.push(deger.slice(bas, i));
      bas = i + 1;
    }
  }
  parcalar.push(deger.slice(bas));
  return parcalar;
}

const br = (veri) => brotliCompressSync(veri, { params: { [zlibSabit.BROTLI_PARAM_QUALITY]: 11 } }).length;
const sha256 = (veri) => createHash('sha256').update(veri).digest('hex');

function git(...arg) {
  return execFileSync('git', arg, { cwd: KOK, encoding: 'buffer', stdio: ['ignore', 'pipe', 'pipe'] });
}

function anaRef() {
  for (const ref of ['main', 'origin/main']) {
    if (spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: KOK }).status === 0) return ref;
  }
  throw new Error('main ya da origin/main bulunamadı (CI: actions/checkout fetch-depth: 0)');
}

/**
 * media/*.mp4 korunuyor mu: HEAD'deki adlar ve sayı ana daldakiyle aynı, hepsi diskte var.
 * ana, head: depo yolları (media/...); eksik: HEAD'de olup diskte bulunmayanlar.
 */
export function mp4Denetimi({ ref, ana, head, eksik }) {
  const ad = (d) => posix.basename(d);
  const ayni = JSON.stringify([...ana].sort()) === JSON.stringify([...head].sort());
  const fark = ayni ? '' : ` (yalnız ${ref}: ${ana.filter((d) => !head.includes(d)).map(ad).join(', ') || '-'}; yalnız HEAD: ${head.filter((d) => !ana.includes(d)).map(ad).join(', ') || '-'})`;
  return {
    tamam: ayni && eksik.length === 0,
    ayrinti: `${head.length} dosya (${head.map(ad).join(', ')}); ${ref} ile ad ve sayı ${ayni ? 'aynı' : `FARKLI${fark}`}; diskte ${eksik.length ? `EKSİK: ${eksik.map(ad).join(', ')}` : 'hepsi var'}`,
  };
}

/**
 * Yazı tipi yükleme kuralı (lider kararı L-2). css: derlenmiş CSS metni; sayfalar: [{ d, metin }]
 * HTML'ler; fontlar: dist'teki özetli woff2 yolları (fonts/...). Hata listesi döner (boşsa tamam):
 * url() kaynaklı tek @font-face ve onda font-display: optional; her yerel yedek yüzde size-adjust,
 * ascent-override ve descent-override; her sayfada stil dosyasından önce o fonta tek preload
 * (as=font, type=font/woff2, crossorigin).
 */
export function yaziTipiYukleme({ css, sayfalar, fontlar }) {
  const hatalar = [];
  const yuzler = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  const web = yuzler.filter((y) => /src:\s*url\(/.test(y));
  const yedek = yuzler.filter((y) => /src:\s*local\(/.test(y) && !/url\(/.test(y));
  if (web.length !== 1) hatalar.push(`url() kaynaklı @font-face ${web.length} (beklenen 1)`);
  const adresler = [];
  for (const y of web) {
    const gosterim = /font-display:\s*([a-z-]+)/.exec(y)?.[1] ?? 'yok';
    if (gosterim !== 'optional') hatalar.push(`web fontunda font-display: ${gosterim} (beklenen optional)`);
    const adres = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(y)?.[1] ?? '';
    adresler.push(adres);
    if (!fontlar.includes(adres.replace(/^\//, ''))) hatalar.push(`web fontunun adresi dist'te yok: ${adres || '-'}`);
  }
  if (!yedek.length) hatalar.push('yerel yedek @font-face yok');
  for (const y of yedek) {
    const eksik = ['size-adjust', 'ascent-override', 'descent-override'].filter((o) => !new RegExp(`(^|;)\\s*${o}:`).test(y));
    if (eksik.length) hatalar.push(`yedek yüzde metrik eşleme eksik (${eksik.join(', ')}): ${/font-family:\s*([^;]+)/.exec(y)?.[1] ?? '?'}`);
  }
  for (const { d, metin } of sayfalar) {
    const onYukleme = etiketler(metin).filter((e) => e.ad === 'link' && e.oz.rel === 'preload' && e.oz.as === 'font');
    if (onYukleme.length !== 1) {
      hatalar.push(`${d}: font preload ${onYukleme.length} (beklenen 1)`);
      continue;
    }
    const { oz } = onYukleme[0];
    if (!adresler.includes(oz.href) || oz.type !== 'font/woff2' || !('crossorigin' in oz)) {
      hatalar.push(`${d}: preload href/type/crossorigin web fontuyla eşleşmiyor (${oz.href})`);
    }
    const stil = metin.search(/<link\b[^>]*rel="stylesheet"/);
    if (stil < 0 || metin.search(/<link\b[^>]*rel="preload"[^>]*as="font"/) > stil) hatalar.push(`${d}: font preload stil dosyasından önce değil`);
  }
  return hatalar;
}

/** Bildirim bloğunda bir özelliğin değeri (son tanım geçerli); yoksa null. */
function bildirimDegeri(blok, ozellik) {
  const eslesmeler = [...blok.matchAll(new RegExp(`(?:^|;)\\s*${ozellik}\\s*:\\s*([^;]+)`, 'g'))];
  return eslesmeler.length ? eslesmeler.at(-1)[1].trim() : null;
}

/** font-family listesinin ilk ailesi, tırnaksız ve tek boşluklu. */
function ilkAile(deger) {
  return deger ? ustDuzeyBol(deger)[0].trim().replace(/^(["'])(.*)\1$/, '$2').replace(/\s+/g, ' ') : null;
}

/** font-weight: '400', '600 1000', 'normal', 'bold' -> [en az, en çok]; tanımsızsa normal. */
function agirlikAraligi(deger) {
  const sayi = (s) => (s === 'normal' ? 400 : s === 'bold' ? 700 : Number(s));
  const parca = (deger ?? 'normal').trim().split(/\s+/).map(sayi);
  return parca.some(Number.isNaN) ? null : [parca[0], parca[1] ?? parca[0]];
}

/**
 * Yedek yüz astarı (lider kararı L-2, Firefox). css: derlenmiş CSS; sayfalar: [{ d, metin }].
 * Firefox yığındaki ilk yüz (web fontu) yüklenirken sonraki yerel yedek yüzleri yüklemez; astar
 * her yerel yüzü ilk yerleşimde ister (temel.css '.astar'). Firefox mutlak konumlu öğeleri akıştan
 * sonra dizdiği için astar akış içinde olmalıdır. Hata listesi döner (boşsa tamam): her yerel
 * yedek @font-face yüzü için font-family'si o aile, font-weight'i yüzün aralığında bir .astar-*
 * sınıfı; '.astar > span::before' içeriği; .astar görünmez ve akışta (block-size 0, overflow
 * hidden ya da clip; position absolute/fixed, display none, visibility hidden, content-visibility
 * yok); her sayfada gövdenin ilk öğesi aria-hidden="true" ve .astar taşıyan kap (sınıflarından
 * hiçbiri mutlak konum vermez), içinde yalnız boş <span class="astar-*">, her yerel yüz için biri.
 */
export function yedekAstari({ css, sayfalar }) {
  const hatalar = [];
  const yuzler = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1])
    .filter((y) => /src:\s*local\(/.test(y) && !/url\(/.test(y))
    .map((y) => ({ aile: ilkAile(bildirimDegeri(y, 'font-family')), aralik: agirlikAraligi(bildirimDegeri(y, 'font-weight')) }));
  const ad = (y) => `${y.aile} ${y.aralik ? y.aralik.join('-') : '?'}`;
  if (!yuzler.length) hatalar.push('yerel yedek @font-face yok');

  const siniflar = new Map();
  const konum = new Map();
  let karakter = false;
  let kapBlok = null;
  for (const [, seciciler, blok] of css.replace(/@font-face\s*\{[^}]*\}/g, '').matchAll(/([^{}@;]+)\{([^{}]*)\}/g)) {
    for (const secici of ustDuzeyBol(seciciler).map((s) => s.replace(/\s+/g, '').replace('::', ':'))) {
      if (secici === '.astar>span:before' && /^(["'])[^"']+\1$/.test(bildirimDegeri(blok, 'content') ?? '')) karakter = true;
      if (secici === '.astar') kapBlok = `${kapBlok ?? ''};${blok}`;
      const basit = /^\.([\w-]+)$/.exec(secici)?.[1];
      if (basit && bildirimDegeri(blok, 'position') !== null) konum.set(basit, bildirimDegeri(blok, 'position'));
      const sinif = /^\.(astar-[\w-]+)$/.exec(secici)?.[1];
      if (sinif) {
        const onceki = siniflar.get(sinif) ?? {};
        const aile = ilkAile(bildirimDegeri(blok, 'font-family')) ?? onceki.aile;
        const agirlik = bildirimDegeri(blok, 'font-weight') !== null ? agirlikAraligi(bildirimDegeri(blok, 'font-weight'))?.[0] : onceki.agirlik;
        siniflar.set(sinif, { aile, agirlik });
      }
    }
  }
  if (!karakter) hatalar.push('astar karakteri yok (.astar > span::before content)');
  const kapDegeri = (ozellik) => (kapBlok === null ? null : bildirimDegeri(kapBlok, ozellik));
  if (!/^0(px)?$/.test(kapDegeri('block-size') ?? kapDegeri('height') ?? '') || !/^(hidden|clip)$/.test(kapDegeri('overflow') ?? '')) {
    hatalar.push('.astar görünmez değil (block-size: 0 ve overflow: hidden bekleniyor)');
  }
  if (/^(absolute|fixed)$/.test(kapDegeri('position') ?? '')) hatalar.push(`.astar akışta değil (position: ${kapDegeri('position')})`);
  if (kapDegeri('display') === 'none' || kapDegeri('visibility') === 'hidden' || kapDegeri('content-visibility') !== null) {
    hatalar.push('.astar dizilmiyor (display: none, visibility: hidden ya da content-visibility)');
  }
  const karsilayan = new Map(yuzler.map((y) => [y, [...siniflar].filter(([, s]) => s.aile === y.aile && y.aralik
    && Number.isFinite(s.agirlik) && s.agirlik >= y.aralik[0] && s.agirlik <= y.aralik[1]).map(([sinif]) => sinif)]));
  for (const [y, liste] of karsilayan) if (!liste.length) hatalar.push(`yedek yüzün astar sınıfı yok: ${ad(y)}`);

  for (const { d, metin } of sayfalar) {
    const kap = /<body\b[^>]*>\s*<div\b([^>]*)>([\s\S]*?)<\/div>/.exec(metin);
    const oz = kap ? Object.fromEntries([...kap[1].matchAll(/([^\s=]+)="([^"]*)"/g)].map(([, a, v]) => [a, v])) : {};
    const sinifListesi = (oz.class ?? '').split(/\s+/);
    if (!kap || !sinifListesi.includes('astar')) {
      hatalar.push(`${d}: astar gövdenin ilk öğesi değil`);
      continue;
    }
    if (oz['aria-hidden'] !== 'true') hatalar.push(`${d}: astar aria-hidden="true" değil`);
    const mutlak = sinifListesi.filter((c) => /^(absolute|fixed)$/.test(konum.get(c) ?? ''));
    if (mutlak.length) hatalar.push(`${d}: astar akışta değil (.${mutlak.join(', .')} mutlak konum veriyor)`);
    const ogeler = [...kap[2].matchAll(/<span class="(astar-[\w-]+)"><\/span>/g)].map((m) => m[1]);
    if (kap[2].replace(/<span class="astar-[\w-]+"><\/span>/g, '').trim()) hatalar.push(`${d}: astarda boş <span class="astar-*"> dışında içerik var`);
    for (const [y, liste] of karsilayan) {
      if (liste.length && !liste.some((s) => ogeler.includes(s))) hatalar.push(`${d}: astarda yüz yok: ${ad(y)}`);
    }
  }
  return hatalar;
}

// --- Renk ve kontrast ------------------------------------------------------------------------

function renkCoz(metin) {
  const m = metin.trim();
  let r = /^#([0-9a-f]{6})$/i.exec(m);
  if (r) return { rgb: [0, 2, 4].map((i) => parseInt(r[1].slice(i, i + 2), 16)), alfa: 1 };
  r = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\s*\)$/i.exec(m);
  if (r) return { rgb: [r[1], r[2], r[3]].map(Number), alfa: Number(r[4]) };
  throw new Error(`Renk çözülemedi: ${metin}`);
}

/** belirtecler.css'teki renk belirteçleri: { ad: [açık, koyu] } (sabitler iki temada aynı). */
export function belirtecleriOku(css) {
  const sonuc = {};
  for (const [, ad, deger] of css.matchAll(/(--[a-z-]+):\s*([^;]+);/g)) {
    if (ad in sonuc) continue;
    const ld = /^light-dark\((.+),\s*(.+)\)$/.exec(deger.trim());
    try {
      sonuc[ad] = ld ? [renkCoz(ld[1]), renkCoz(ld[2])] : [renkCoz(deger), renkCoz(deger)];
    } catch {
      // renk olmayan belirteç
    }
  }
  return sonuc;
}

const dogrusal = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const parlaklik = ([r, g, b]) => 0.2126 * dogrusal(r) + 0.7152 * dogrusal(g) + 0.0722 * dogrusal(b);

/** WCAG 2 kontrast oranı (opak iki renk). */
export function kontrast(a, b) {
  const [x, y] = [parlaklik(a), parlaklik(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Tarayıcının boyadığı renk: saydamlık 8 bit, kanallar tamsayı. */
export function bindir({ rgb, alfa }, arka) {
  const a = Math.round(alfa * 255);
  return rgb.map((c, i) => Math.round((c * a + arka[i] * (255 - a)) / 255));
}

export function kontrastlariOlc(css) {
  const b = belirtecleriOku(css);
  return ESIKLER.map(([ad, [on, onTema = 0], [arka, arkaTema = 0], hedef, kabul]) => {
    const arkaRenk = bindir(b[arka][arkaTema], [255, 255, 255]);
    const deger = kontrast(bindir(b[on][onTema], arkaRenk), arkaRenk);
    return { ad, deger, hedef, kabul, tamam: Math.round(deger * 100) / 100 >= hedef };
  });
}

// --- Denetimler ------------------------------------------------------------------------------

/**
 * Yazı yüzü kararı (lider kararı L-9). css: derlenmiş CSS; sayfalar: [{ d, metin }] HTML'ler; modul: ilk modülün
 * metni; fontYol: '/fonts/...woff2'. Hata listesi döner (boşsa tamam):
 * - web fontu ailesi CSS'te yalnız @font-face'te ve --yazi / --yazi-h1 özel özelliklerinde geçer (doğrudan
 *   font-family / font bildiriminde değil); ':root:not(.f1)' --yazi'yi, ':root:not(.f1) :lang(en)' ve
 *   ':root:not(.f1):lang(en)' --yazi-h1'i web fontu olmayan bir yığına çevirir (.f1 yokken web fontu yığında yok);
 * - her sayfanın baş betiği .f1'i yalnız 'f1' işareti bu derlemenin font yolunu gösterirken açar;
 * - ilk modül kökte .f1 ya da eski .yedek sınıfını açıp kapatmaz (karar görünüm boyunca değişmez).
 */
export function yaziYuzuKarari({ css, sayfalar, modul, fontYol }) {
  const hatalar = [];
  const WEB = 'Bricolage Site';
  const kurallar = [...css.replace(/@font-face\s*\{[^}]*\}/g, '').matchAll(/([^{}@;]+)\{([^{}]*)\}/g)]
    .map(([, seciciler, blok]) => ({ seciciler: ustDuzeyBol(seciciler).map((s) => s.trim().replace(/\s+/g, ' ')), blok }));
  const webli = (deger) => deger !== null && deger.replace(/["']/g, '').includes(WEB);
  for (const { seciciler, blok } of kurallar) {
    for (const ozellik of ['font-family', 'font']) {
      if (webli(bildirimDegeri(blok, ozellik))) hatalar.push(`${seciciler.join(', ')}: ${ozellik} web fontunu doğrudan adlandırıyor (yalnız --yazi / --yazi-h1)`);
    }
    for (const [, ad] of blok.matchAll(/(?:^|;)\s*(--[\w-]+)\s*:/g)) {
      if (!['--yazi', '--yazi-h1'].includes(ad) && webli(bildirimDegeri(blok, ad))) hatalar.push(`${seciciler.join(', ')}: ${ad} web fontunu içeriyor`);
    }
  }
  const gecersiz = (secici, ozellik) => {
    const kural = kurallar.find((k) => k.seciciler.includes(secici) && bildirimDegeri(k.blok, ozellik) !== null);
    if (!kural) return `'${secici}' ${ozellik} tanımı yok`;
    const deger = bildirimDegeri(kural.blok, ozellik);
    if (webli(deger)) return `'${secici}' ${ozellik} web fontunu içeriyor`;
    if (!/Bricolage Yedek/.test(deger)) return `'${secici}' ${ozellik} yedek yüzü adlandırmıyor`;
    return null;
  };
  for (const [secici, ozellik] of [[':root:not(.f1)', '--yazi'], [':root:not(.f1):lang(en)', '--yazi-h1'], [':root:not(.f1) :lang(en)', '--yazi-h1']]) {
    const h = gecersiz(secici, ozellik);
    if (h) hatalar.push(h);
  }
  for (const { d, metin } of sayfalar) {
    const bas = satirIciBetikler(metin).find((b) => b.tur === 'klasik')?.icerik ?? '';
    const esit = new RegExp(`\\("f1"\\)===${JSON.stringify(fontYol).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}&&\\w+\\.classList\\.add\\("f1"\\)`);
    if (!esit.test(bas)) hatalar.push(`${d}: baş betiği .f1'i 'f1' işareti = ${fontYol} koşuluna bağlamıyor`);
  }
  if (/classList\.(add|remove|toggle|replace)\([^)]*["'](f1|yedek)["']/.test(modul)) hatalar.push('ilk modül kökün .f1 / .yedek sınıfını değiştiriyor');
  return hatalar;
}

export async function dogrula({ dist = join(KOK, 'dist') } = {}) {
  const sonuclar = [];
  const kaydet = (ad, tamam, ayrinti) => sonuclar.push({ ad, tamam, ayrinti });
  const oku = (yol) => readFileSync(join(dist, yol));
  if (!existsSync(dist)) throw new Error(`${dist} yok; önce npm run build`);

  const tum = dosyalar(dist);
  const htmller = tum.filter((d) => d.endsWith('.html'));
  const metinDosyalari = tum.filter((d) => METIN_UZANTI.has(extname(d)) || d === '_headers');

  // 1. Gerekli çıktı
  const css = tum.filter((d) => /^css\/[a-z0-9-]+\.[0-9a-f]{10}\.css$/.test(d));
  const js = tum.filter((d) => /^js\/[a-z0-9-]+\.[A-Z0-9]{8}\.js$/.test(d));
  const fontlar = tum.filter((d) => /^fonts\/[a-z0-9-]+\.[0-9a-f]{10}\.woff2$/.test(d));
  const gerekli = ['index.html', 'en/index.html', '404.html', '_headers'];
  const eksik = gerekli.filter((d) => !tum.includes(d));
  kaydet('dist dosyaları', !eksik.length && css.length === 1 && js.length >= 1 && fontlar.length >= 1,
    `${gerekli.join(', ')} ${eksik.length ? `EKSİK: ${eksik.join(', ')}` : 'var'}; hash'li css ${css.length}, js ${js.length}, font ${fontlar.length}`);

  // 2. ?v= kalmadı
  const vSayisi = metinDosyalari.reduce((n, d) => n + (oku(d).toString('utf8').match(/\?v=/g)?.length ?? 0), 0);
  kaydet('?v= eşleşmesi', vSayisi === 0, `${vSayisi}`);

  // 3. Hash'li adlar içerikle eşleşir
  const hashHatasi = [...css, ...fontlar].filter((d) => !d.includes(`.${sha256(oku(d)).slice(0, 10)}.`));
  kaydet('içerik özetli adlar', hashHatasi.length === 0, hashHatasi.length ? hashHatasi.join(', ') : `${css.length + fontlar.length} dosya sha256 ile eşleşiyor; js adları esbuild özeti`);

  // 4. CSP: tek kaynak ve satır içi betik özetleri
  const headersMetin = oku('_headers').toString('utf8');
  const kurallar = headersCoz(headersMetin);
  const baslikCsp = etkinBasliklar(kurallar, '/').get('content-security-policy') ?? '';
  const sayfaBetikleri = htmller.map((d) => ({ d, metin: oku(d).toString('utf8') }));
  const gercekOzetler = new Set();
  for (const { metin } of sayfaBetikleri) for (const b of satirIciBetikler(metin)) gercekOzetler.add(ozet(b.icerik));
  const beklenenBaslik = cspMetni([...gercekOzetler]);
  const beklenenMeta = cspMetni([...gercekOzetler], { meta: true });
  const metaHatalari = [];
  for (const { d, metin } of sayfaBetikleri) {
    const ets = etiketler(metin);
    const meta = ets.find((e) => e.ad === 'meta' && e.oz['http-equiv']?.toLowerCase() === 'content-security-policy');
    if (!meta) {
      metaHatalari.push(`${d}: meta CSP yok`);
      continue;
    }
    if (meta.oz.content !== beklenenMeta) metaHatalari.push(`${d}: meta CSP basliklar.mjs çıktısından farklı`);
    const siraMeta = metin.indexOf('http-equiv="Content-Security-Policy"');
    const ilkBetik = metin.search(/<script\b/);
    const ilkStil = metin.search(/<link\b[^>]*rel="stylesheet"/);
    if (siraMeta > ilkBetik || siraMeta > ilkStil) metaHatalari.push(`${d}: meta CSP ilk betikten/stilden sonra`);
  }
  const unsafe = [headersMetin, ...sayfaBetikleri.map((s) => s.metin)].join('\n').match(/'unsafe-(inline|eval|hashes)'/g)?.length ?? 0;
  kaydet('CSP tek kaynak (basliklar.mjs)', baslikCsp === beklenenBaslik && !metaHatalari.length,
    baslikCsp === beklenenBaslik ? `_headers ve ${htmller.length} meta CSP aynı yönerge listesinden${metaHatalari.length ? `; ${metaHatalari.join('; ')}` : ''}` : '_headers CSP basliklar.mjs çıktısından farklı');
  kaydet("CSP'de 'unsafe-*'", unsafe === 0, `${unsafe}`);
  const cspOzetleri = new Set(baslikCsp.match(/'sha256-[^']+'/g) ?? []);
  const fazla = [...cspOzetleri].filter((o) => !gercekOzetler.has(o));
  const eksikOzet = [...gercekOzetler].filter((o) => !cspOzetleri.has(o));
  kaydet('satır içi betik özetleri', !fazla.length && !eksikOzet.length && gercekOzetler.size > 0,
    `${gercekOzetler.size} betik özeti gerçek içerikle eşleşiyor (${[...gercekOzetler].join(' ')}); fazla ${fazla.length}, eksik ${eksikOzet.length}`);

  // 5. Satır içi stil ve olay özniteliği yok
  let stil = 0;
  let olay = 0;
  for (const { metin } of sayfaBetikleri) {
    for (const e of etiketler(metin)) {
      if ('style' in e.oz) stil += 1;
      olay += Object.keys(e.oz).filter((a) => /^on[a-z]+$/.test(a)).length;
    }
    stil += metin.match(/<style\b/gi)?.length ?? 0;
  }
  const sablonlar = [...dosyalar(join(KOK, 'kaynak')).map((d) => join(KOK, 'kaynak', d)), join(KOK, 'betikler', 'derle.mjs')]
    .filter((d) => /\.(m?js|html)$/.test(d));
  const sablonOlay = sablonlar.reduce((n, d) => n + (readFileSync(d, 'utf8').match(/\bon(click|error|load)\s*=/gi)?.length ?? 0), 0);
  kaydet('satır içi stil ve olay özniteliği', stil === 0 && olay === 0 && sablonOlay === 0,
    `dist: style ${stil}, on*= ${olay}; şablon ve kaynakta onclick=/onerror=/onload= ${sablonOlay}`);

  // 6. Etkin başlıklar (Cloudflare birleştirme kuralıyla)
  const baslikHatalari = [];
  if (kurallar.length > 100) baslikHatalari.push(`kural sayısı ${kurallar.length} > 100`);
  for (const satir of headersMetin.split('\n')) if (satir.length > 2000) baslikHatalari.push('2000 karakteri aşan satır');
  for (const yol of ['/', '/en/', '/404.html', '/og.jpg']) {
    const b = etkinBasliklar(kurallar, yol);
    if (b.get('cache-control') !== ONBELLEK.html) baslikHatalari.push(`${yol} Cache-Control: ${b.get('cache-control')}`);
    for (const [ad, deger] of EK_BASLIKLAR) if (b.get(ad.toLowerCase()) !== deger) baslikHatalari.push(`${yol} ${ad}`);
  }
  for (const d of [...css, ...js, ...fontlar]) {
    const cc = etkinBasliklar(kurallar, `/${d}`).get('cache-control');
    if (cc !== ONBELLEK.kalici) baslikHatalari.push(`/${d} Cache-Control: ${cc}`);
  }
  kaydet('etkin başlıklar', !baslikHatalari.length, baslikHatalari.length ? baslikHatalari.join('; ')
    : `HTML "${ONBELLEK.html}", ${css.length + js.length + fontlar.length} özetli dosya "${ONBELLEK.kalici}"; ${EK_BASLIKLAR.length} güvenlik başlığı`);

  // 7. İç bağlantılar
  const kirik = [];
  let icBag = 0;
  let disBag = 0;
  const kimlikler = new Map(sayfaBetikleri.map(({ d, metin }) => [d, new Set(etiketler(metin).map((e) => e.oz.id).filter(Boolean))]));
  const hedefDosya = (yol) => {
    const temiz = decodeURIComponent(yol);
    if (temiz.endsWith('/')) return `${temiz.slice(1)}index.html`;
    const d = temiz.slice(1);
    if (tum.includes(d)) return d;
    if (tum.includes(`${d}/index.html`)) return `${d}/index.html`;
    return d;
  };
  for (const { d, metin } of sayfaBetikleri) {
    const sayfaAdresi = new URL(`/${d.replace(/index\.html$/, '')}`, SITE);
    for (const e of etiketler(metin)) {
      const adresler = [];
      for (const a of ['href', 'src', 'poster']) if (e.oz[a] !== undefined) adresler.push(e.oz[a]);
      if (e.oz.srcset) adresler.push(...e.oz.srcset.split(',').map((p) => p.trim().split(/\s+/)[0]));
      if (e.ad === 'meta' && ['og:image', 'og:url'].includes(e.oz.property)) adresler.push(e.oz.content);
      for (const adres of adresler) {
        if (/^javascript:/i.test(adres)) {
          kirik.push(`${d}: javascript: adresi`);
          continue;
        }
        if (/^(mailto|tel|data):/i.test(adres)) continue;
        const url = new URL(adres, sayfaAdresi);
        if (url.origin !== SITE) {
          disBag += 1;
          continue;
        }
        icBag += 1;
        const hedef = hedefDosya(url.pathname);
        if (!tum.includes(hedef)) {
          kirik.push(`${d} → ${adres}`);
          continue;
        }
        if (url.hash && hedef.endsWith('.html') && !kimlikler.get(hedef)?.has(decodeURIComponent(url.hash.slice(1)))) {
          kirik.push(`${d} → ${adres} (çapa yok)`);
        }
      }
    }
  }
  for (const d of js) {
    for (const [, parca] of oku(d).toString('utf8').matchAll(/(?:from|import\()\s*"\.\/([^"]+)"/g)) {
      icBag += 1;
      if (!tum.includes(`js/${parca}`)) kirik.push(`${d} → ./${parca}`);
    }
  }
  for (const d of css) {
    for (const [, adres] of oku(d).toString('utf8').matchAll(/url\(\s*"?([^")]+)"?\s*\)/g)) {
      if (/^(data|https):/.test(adres)) continue;
      icBag += 1;
      if (!tum.includes(adres.replace(/^\//, ''))) kirik.push(`${d} → ${adres}`);
    }
  }
  kaydet('kırık iç bağlantı', kirik.length === 0, kirik.length ? kirik.join('; ') : `0 (${icBag} iç bağlantı denetlendi, ${disBag} dış bağlantı atlandı)`);

  // 8. TR/EN metin anahtarları
  const metinler = Object.fromEntries(['tr', 'en'].map((dil) => [dil, JSON.parse(readFileSync(join(KOK, 'kaynak', 'metin', `${dil}.json`), 'utf8'))]));
  const duz = (nesne, on = '') => Object.entries(nesne).flatMap(([a, d]) => (d && typeof d === 'object' ? duz(d, `${on}${a}.`) : [[`${on}${a}`, d]]));
  const anahtar = Object.fromEntries(['tr', 'en'].map((dil) => [dil, new Map(duz(metinler[dil]))]));
  const yalnizTr = [...anahtar.tr.keys()].filter((k) => !anahtar.en.has(k));
  const yalnizEn = [...anahtar.en.keys()].filter((k) => !anahtar.tr.has(k));
  const ortak = [...anahtar.tr.keys()].filter((k) => anahtar.en.has(k));
  const sorunlu = [];
  for (const k of ortak) {
    const tr = anahtar.tr.get(k);
    const en = anahtar.en.get(k);
    if (typeof tr !== 'string' || typeof en !== 'string' || !tr.trim() || !en.trim()) sorunlu.push(`${k}: boş ya da metin değil`);
    const yer = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    if (yer(tr) !== yer(en)) sorunlu.push(`${k}: yer tutucular farklı`);
  }
  const toplam = new Set([...anahtar.tr.keys(), ...anahtar.en.keys()]).size;
  const oran = (ortak.length / toplam) * 100;
  kaydet('TR/EN anahtar eşitliği', oran === 100 && !sorunlu.length,
    `%${oran.toFixed(0)} (${ortak.length}/${toplam})${yalnizTr.length ? `; yalnız TR: ${yalnizTr.join(', ')}` : ''}${yalnizEn.length ? `; yalnız EN: ${yalnizEn.join(', ')}` : ''}${sorunlu.length ? `; ${sorunlu.join('; ')}` : ''}`);
  const yerTutucuKalan = sayfaBetikleri.flatMap(({ d, metin }) => (gorunurMetin(metin).match(/\{\w+\}/g) ?? []).map((m) => `${d}: ${m}`));
  kaydet('doldurulmamış yer tutucu', yerTutucuKalan.length === 0, yerTutucuKalan.join('; ') || '0');

  // 9. Yazı tipi (fontTools) ve sayfa metninin kapsanması
  const fontYolu = join(KOK, 'fonts', 'bricolage-site.woff2');
  const fontBayt = statSync(fontYolu).size;
  const denetim = pythonFontDenetimi(fontYolu);
  if (denetim.hata) {
    kaydet('yazı tipi (fontTools)', false, denetim.hata);
  } else {
    const j = denetim.sonuc;
    const eksen = j.eksenler.map((e) => `${e.etiket} ${e.min}-${e.max}`).join(', ');
    const opentype = [...new Set(Object.values(j.ozellikler).flat())].sort();
    kaydet('yazı tipi (fontTools)', j.hatalar.length === 0 && fontBayt <= BUTCE.font,
      `${fontBayt} B <= ${BUTCE.font}; fvar: ${eksen}; wdth: ${typeof j.wdth === 'string' ? j.wdth : JSON.stringify(j.wdth)}; Türkçe ${Object.entries(j.turkce).filter(([, v]) => v).map(([c]) => c).join(' ')}; OpenType ${opentype.join(' ')} (${opentype.length}/13, L-3b)${j.hatalar.length ? `; ${j.hatalar.join('; ')}` : ''}`);
    const cmap = new Set(j.cmap);
    const metinKaynagi = [...sayfaBetikleri.map(({ metin }) => gorunurMetin(metin)), ...[...anahtar.tr.values(), ...anahtar.en.values()].map(String)].join('');
    const disarida = [...new Set([...metinKaynagi].filter((c) => !/\s/.test(c) && !cmap.has(c.codePointAt(0))))];
    kaydet('metin karakterleri fontta', disarida.length === 0,
      disarida.length ? `fontta olmayan: ${disarida.map((c) => `${c} U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`).join(', ')}` : `${new Set(metinKaynagi).size} farklı karakterin hepsi cmap'te`);
  }

  // 10. Belirteçler, kontrast, palet ve yasak desenler
  const belirtecCss = readFileSync(join(KOK, 'kaynak', 'stil', 'belirtecler.css'), 'utf8');
  const okunan = belirtecleriOku(belirtecCss);
  const hexHatalari = [];
  const hex = (r) => `#${r.rgb.map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  for (const [ad, beklenen] of Object.entries(BEKLENEN_HEX)) {
    const [acik, koyu] = Array.isArray(beklenen) ? beklenen : [beklenen, beklenen];
    if (!okunan[ad] || hex(okunan[ad][0]) !== acik || hex(okunan[ad][1]) !== koyu) hexHatalari.push(`${ad} ${okunan[ad] ? `${hex(okunan[ad][0])}/${hex(okunan[ad][1])}` : 'yok'} ≠ ${acik}/${koyu}`);
  }
  for (const [ad, alfa] of Object.entries(SAYDAMLIK)) {
    if (!okunan[ad] || okunan[ad].some((r) => r.alfa !== alfa)) hexHatalari.push(`${ad} saydamlığı ${alfa} değil${ad === '--sinir' ? ' (lider kararı L-3a)' : ''}`);
  }
  kaydet('belirteç hex değerleri (bölüm 3)', hexHatalari.length === 0, hexHatalari.join('; ') || `${Object.keys(BEKLENEN_HEX).length} renk belirteci şartnamedeki hex değerinde; ikincil %70, sınır %56 (L-3a), çizgi %16`);
  const olcumler = kontrastlariOlc(belirtecCss);
  const yaz = (o) => `${o.ad} ${o.deger.toFixed(2)}${o.tamam ? '' : ` < ${o.hedef}`}`;
  kaydet('kontrast (kabul: 9 eşik)', olcumler.filter((o) => o.kabul).every((o) => o.tamam), olcumler.filter((o) => o.kabul).map(yaz).join(' | '));
  kaydet('kontrast (bölüm 3, ek)', olcumler.filter((o) => !o.kabul).every((o) => o.tamam), olcumler.filter((o) => !o.kabul).map(yaz).join(' | '));
  const cssMetin = css.map((d) => oku(d).toString('utf8')).join('\n');
  const paletDisi = [...new Set([...cssMetin.matchAll(/#([0-9a-f]{3,8})\b/gi)].map((m) => {
    let h = m[1].toUpperCase();
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    return h.slice(0, 6);
  }))].filter((h) => !PALET.has(h));
  const fonksiyonRenk = cssMetin.match(/\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi) ?? [];
  kaydet('palet (şartname dışı renk 0)', paletDisi.length === 0 && fonksiyonRenk.length === 0,
    paletDisi.length || fonksiyonRenk.length ? `şartname dışı: ${paletDisi.map((h) => `#${h}`).join(', ')} ${fonksiyonRenk.join(', ')}` : 'derlenmiş CSS yalnız şartname renklerini kullanıyor');
  const yasakBulunan = YASAK_CSS.filter(([kalip]) => kalip.test(cssMetin)).map(([, ad]) => ad);
  const gecisDisi = new Set();
  for (const [, deger] of cssMetin.matchAll(/transition(?:-property)?:([^;}]+)/g)) {
    for (const parca of ustDuzeyBol(deger)) {
      const ozellik = parca.trim().split(/\s+/)[0];
      if (ozellik && !/^var\(/.test(ozellik) && !GECIS_IZINLI.has(ozellik)) gecisDisi.add(ozellik);
    }
  }
  kaydet('yasak CSS desenleri ve geçişler', !yasakBulunan.length && !gecisDisi.size,
    `${yasakBulunan.length ? `bulunan: ${yasakBulunan.join(', ')}` : 'backdrop-filter, gradyan, gölge, 999px, transition: all 0'}${gecisDisi.size ? `; izinsiz geçiş: ${[...gecisDisi].join(', ')}` : '; geçişler izinli özelliklerde'}`);

  // 11. Bütçeler
  const butceHata = [];
  const htmlBr = htmller.map((d) => [d, br(oku(d))]);
  for (const [d, n] of htmlBr) if (n > BUTCE.htmlBr) butceHata.push(`${d} ${n} B br`);
  const cssBr = br(Buffer.from(cssMetin));
  if (cssBr > BUTCE.cssBr) butceHata.push(`CSS ${cssBr} B br`);
  const ana = oku('index.html').toString('utf8');
  const basBetigi = satirIciBetikler(ana).find((b) => b.tur === 'klasik')?.icerik ?? '';
  const modulYolu = /<script type="module" src="\/([^"]+)"/.exec(ana)?.[1];
  const ilkJsBr = br(Buffer.from(basBetigi)) + (modulYolu ? br(oku(modulYolu)) : 0);
  const basBayt = Buffer.byteLength(basBetigi);
  if (basBayt > BUTCE.basBetigi) butceHata.push(`baş betiği ${basBayt} B`);
  if (ilkJsBr > BUTCE.ilkJsBr) butceHata.push(`ilk JS ${ilkJsBr} B br`);
  if (fontBayt > BUTCE.font) butceHata.push(`font ${fontBayt} B`);
  kaydet('bütçeler (bölüm 7)', butceHata.length === 0, butceHata.join('; ')
    || `HTML en çok ${Math.max(...htmlBr.map(([, n]) => n))} B br (<= ${BUTCE.htmlBr}); CSS ${cssBr} B br (<= ${BUTCE.cssBr}); ilk JS ${ilkJsBr} B br (<= ${BUTCE.ilkJsBr}); baş betiği ${basBayt} B (<= ${BUTCE.basBetigi}); font ${fontBayt} B (<= ${BUTCE.font})`);

  // 12. Korunan yollar: Quietvox TWA doğrulaması, videolar ve eski yayın dosyaları
  try {
    const ref = anaRef();
    const assetlinks = '.well-known/assetlinks.json';
    const anaOzet = sha256(git('show', `${ref}:${assetlinks}`));
    const headOzet = sha256(git('show', `HEAD:${assetlinks}`));
    const agacTemiz = git('status', '--porcelain', '--', '.well-known', '.nojekyll').length === 0;
    kaydet('.well-known/assetlinks.json', anaOzet === headOzet && agacTemiz,
      `sha256 HEAD ${headOzet.slice(0, 16)}… ${anaOzet === headOzet ? '=' : '≠'} ${ref} ${anaOzet.slice(0, 16)}…; çalışma ağacı ${agacTemiz ? 'değişmemiş' : 'DEĞİŞMİŞ'}`);
    const mp4 = (r) => git('ls-tree', '-r', '--name-only', r, '--', 'media').toString('utf8').split('\n').filter((d) => d.endsWith('.mp4'));
    const headMp4 = mp4('HEAD');
    const m = mp4Denetimi({ ref, ana: mp4(ref), head: headMp4, eksik: headMp4.filter((d) => !existsSync(join(KOK, d))) });
    kaydet('media/*.mp4', m.tamam, m.ayrinti);
    const eskiVar = ESKI_YAYIN.every((d) => existsSync(join(KOK, d)));
    const eskiAyni = spawnSync('git', ['diff', '--quiet', ref, 'HEAD', '--', ...ESKI_YAYIN], { cwd: KOK }).status === 0
      && git('status', '--porcelain', '--', ...ESKI_YAYIN).length === 0;
    kaydet('eski yayın dosyaları korunuyor', eskiVar && eskiAyni, `${ESKI_YAYIN.join(', ')}: ${eskiVar ? 'duruyor' : 'EKSİK'}, ${eskiAyni ? `${ref} ile aynı` : 'DEĞİŞMİŞ'}`);
  } catch (hata) {
    kaydet('korunan yollar', false, hata.message);
  }

  // 13. Satır sonları LF
  const crDosyalari = [];
  for (const yol of PAKET_YOLLARI) {
    const tam = join(KOK, yol);
    if (!existsSync(tam)) continue;
    const liste = statSync(tam).isDirectory() ? dosyalar(tam).map((d) => join(tam, d)) : [tam];
    for (const d of liste) if (METIN_UZANTI.has(extname(d)) && readFileSync(d).includes(13)) crDosyalari.push(relative(KOK, d));
  }
  for (const d of metinDosyalari) if (oku(d).includes(13)) crDosyalari.push(`dist/${d}`);
  kaydet('satır sonları LF', crDosyalari.length === 0, crDosyalari.length ? `CR içeren: ${crDosyalari.join(', ')}` : `${PAKET_YOLLARI.join(', ')} ve dist metin dosyalarında CR 0`);

  // 14. HTML geçerliliği
  const hv = new HtmlValidate({ extends: ['html-validate:recommended'] });
  const gecersiz = [];
  for (const { d, metin } of sayfaBetikleri) {
    const rapor = await hv.validateString(metin, d);
    for (const r of rapor.results) for (const m of r.messages) gecersiz.push(`${d}:${m.line}:${m.column} ${m.ruleId} ${m.message}`);
  }
  kaydet('html-validate', gecersiz.length === 0, gecersiz.join('; ') || `${htmller.length} sayfa, 0 hata`);

  // 15. Sözdizimi: bütün betiklerde node --check, Python için py_compile
  const betikler = [...dosyalar(join(KOK, 'betikler')).map((d) => join(KOK, 'betikler', d)),
    ...dosyalar(join(KOK, 'kaynak')).map((d) => join(KOK, 'kaynak', d)),
    ...dosyalar(join(KOK, 'sinama')).map((d) => join(KOK, 'sinama', d))].filter((d) => /\.(m?js)$/.test(d));
  const sozdizimi = betikler.filter((d) => spawnSync(process.execPath, ['--check', d]).status !== 0).map((d) => relative(KOK, d));
  const pyler = dosyalar(join(KOK, 'betikler')).filter((d) => d.endsWith('.py')).map((d) => join(KOK, 'betikler', d));
  const py = pythonBul();
  const pyHata = py ? pyler.filter((d) => spawnSync(py, ['-c', 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())', d]).status !== 0) : pyler;
  kaydet('sözdizimi (node --check)', sozdizimi.length === 0 && pyHata.length === 0,
    sozdizimi.length || pyHata.length ? `geçmeyen: ${[...sozdizimi, ...pyHata.map((d) => relative(KOK, d))].join(', ')}` : `${betikler.length} JS/MJS dosyası node --check, ${pyler.length} Python dosyası ast ile geçti`);

  // 16. Yazı tipi yükleme (lider kararı L-2): geç gelen font yerleşimi değiştirmez
  const yukleme = yaziTipiYukleme({ css: cssMetin, sayfalar: sayfaBetikleri, fontlar });
  kaydet('yazı tipi yükleme (L-2)', yukleme.length === 0, yukleme.join('; ')
    || `tek web fontu font-display: optional; yedek yüzlerde metrik eşleme; ${htmller.length} sayfada stil dosyasından önce tek preload (${fontlar.join(', ')})`);

  // 17. Yedek yüz astarı (lider kararı L-2, Firefox): her yerel yedek yüz ilk yerleşimde istenir
  const astar = yedekAstari({ css: cssMetin, sayfalar: sayfaBetikleri });
  const yerelYuz = [...cssMetin.matchAll(/@font-face\s*\{([^}]*)\}/g)].filter((m) => /src:\s*local\(/.test(m[1]) && !/url\(/.test(m[1])).length;
  kaydet('yedek yüz astarı (L-2)', astar.length === 0, astar.join('; ')
    || `${yerelYuz} yerel yedek yüzün her biri için .astar-* sınıfı (aile ve ağırlık aralığı eşleşiyor); ${htmller.length} sayfada gövdenin ilk öğesi aria-hidden, akış içinde, görünmez astar`);

  // 18. Yazı yüzü kararı (lider kararı L-9): ilk boyamadan önce bir kez, görünüm boyunca değişmez
  const anaHtml = oku('index.html').toString('utf8');
  const ilkModul = /<script type="module" src="\/([^"]+)"/.exec(anaHtml)?.[1];
  const karar = yaziYuzuKarari({ css: cssMetin, sayfalar: sayfaBetikleri, modul: ilkModul ? oku(ilkModul).toString('utf8') : '', fontYol: fontlar.length === 1 ? `/${fontlar[0]}` : '' });
  kaydet('yazı yüzü kararı (L-9)', karar.length === 0, karar.join('; ')
    || `web fontu yalnız @font-face ve --yazi / --yazi-h1'de; .f1 yokken iki yığın da yedek yüzde; ${htmller.length} sayfada baş betiği .f1'i 'f1' = font yolu koşuluna bağlıyor; ilk modül kök sınıfına dokunmuyor`);

  return sonuclar;
}

let pythonOnbellek;
function pythonBul() {
  if (pythonOnbellek !== undefined) return pythonOnbellek;
  const adaylar = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
  pythonOnbellek = adaylar.find((p) => spawnSync(p, ['-c', 'import fontTools, brotli'], { encoding: 'utf8' }).status === 0) ?? null;
  return pythonOnbellek;
}

function pythonFontDenetimi(yol) {
  const py = pythonBul();
  if (!py) return { hata: 'fonttools ve brotli kurulu bir Python bulunamadı (pip install fonttools==4.69.1 brotli==1.2.1)' };
  const r = spawnSync(py, [join(KOK, 'betikler', 'yazi-tipi.py'), '--denetle', yol], {
    encoding: 'utf8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
  });
  try {
    return { sonuc: JSON.parse(r.stdout) };
  } catch {
    return { hata: `yazi-tipi.py --denetle çıktısı okunamadı: ${r.stderr || r.stdout}` };
  }
}

if (import.meta.main) {
  const i = process.argv.indexOf('--dist');
  try {
    const sonuclar = await dogrula(i > -1 ? { dist: resolve(process.argv[i + 1]) } : {});
    for (const s of sonuclar) console.log(`${s.tamam ? 'TAMAM' : 'HATA '}  ${s.ad}: ${s.ayrinti}`);
    const hatali = sonuclar.filter((s) => !s.tamam).length;
    console.log(`\n${sonuclar.length} denetim, ${hatali} hata`);
    process.exit(hatali ? 1 : 0);
  } catch (hata) {
    console.error(`Doğrulama yapılamadı: ${hata.message}`);
    process.exit(1);
  }
}
