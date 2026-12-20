#!/usr/bin/env node
// Derleme betiği: kaynak/ → dist/ (şartname "Teknik yığın"). Sitede çalışma anında kütüphane
// yüklenmez; esbuild ve Lightning CSS yalnız burada, derlemede çalışır.
//
//   npm run build                 dist/ klasörünü baştan yazar
//   node betikler/derle.mjs --cikti <geçici klasör>
//
// Sonraki paketlerin derle.mjs'e dokunmadan uyduğu sözleşmeler:
//   Sayfa şablonu  kaynak/sablon/<sablon>.mjs → `export default function (ctx)` şunu döndürür:
//                  { baslik, aciklama, govde: Ham, og?: { gorsel, genislik, yukseklik, alt },
//                    jsonld?: [nesne], dizinle?: boolean }
//                  ctx = { dil, t, metin: { tr, en }, yol, karsi, derleme, bicim, veri,
//                          gorseller, oyunAdresi }. Şablon dosyası yoksa iskelet gövde basılır.
//   Stil           kaynak/stil/*.css tek dosyada birleşir: belirtecler, temel, sayfa, adalar,
//                  sonra öbürleri ad sırasıyla. url() yalnız kökten (/...) ya da data:/https:.
//   Ada            kaynak/ada/<ad>.js (bas.js hariç). HEMEN_ADALAR ilk modüle gömülür ve
//                  `export default function (document)` bir kez çağrılır. Öbürleri ayrı parça
//                  olur: sayfada data-ada="<ad>" öğesi görünür alana yaklaşınca yüklenir ve
//                  `export default function (kok)` o öğeyle çağrılır.
//   Veri           veri/*.json → ctx.veri[<dosya adı>].
//   Görseller      betikler/gorseller.mjs varsa `export default async function ({ kok, cikti })`
//                  derlemede çağrılır; dönüşü ctx.gorseller olur.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brotliCompressSync, constants as zlibSabit } from 'node:zlib';

import * as esbuild from 'esbuild';
import { transform as cssDonustur } from 'lightningcss';

import { html } from '../kaynak/sablon/esc.mjs';
import { belge, bicimleyici, sozluk } from '../kaynak/sablon/yerlesim.mjs';
import { cspMetni, headersMetni, ozet } from './basliklar.mjs';

export const KOK = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KAYNAK = join(KOK, 'kaynak');

/**
 * Sürüm aralığı denetimi: "26.15.1" gibi bir sürüm, ">=26.13.0 <27" gibi boşlukla ayrılmış
 * koşulların hepsini sağlıyor mu? Eksik alt sürüm 0 sayılır; okunamayan aralık hata verir.
 */
export function surumAraligindaMi(surum, aralik) {
  const sayilar = (metin) => {
    const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?$/.exec(metin);
    if (!m) throw new Error(`Sürüm okunamadı: "${metin}"`);
    return [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
  };
  const fark = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  const surumSayilari = sayilar(surum);
  const kosullar = String(aralik ?? '').trim().split(/\s+/).filter(Boolean);
  if (!kosullar.length) throw new Error(`Sürüm aralığı okunamadı: "${aralik}"`);
  return kosullar.every((kosul) => {
    const m = /^(>=|<=|>|<|=)?(.+)$/.exec(kosul);
    const d = fark(surumSayilari, sayilar(m[2]));
    if (m[1] === '>=') return d >= 0;
    if (m[1] === '>') return d > 0;
    if (m[1] === '<=') return d <= 0;
    if (m[1] === '<') return d < 0;
    return d === 0;
  });
}

// Node.js sürümü: package.json engines.node tek kaynaktır; npm bu alanı zorlamaz. Bu modülü içe
// aktaran her betik (derle, dogrula, sınamalar) desteklenmeyen sürümde burada açık hatayla durur;
// eski Node'da import.meta.main tanımsız olduğu için betik sessizce 0 ile çıkmaz.
export const NODE_ARALIGI = JSON.parse(readFileSync(join(KOK, 'package.json'), 'utf8')).engines?.node;
if (!surumAraligindaMi(process.versions.node, NODE_ARALIGI)) {
  throw new Error(`Node.js ${process.versions.node} desteklenmiyor: package.json engines.node "${NODE_ARALIGI}" istiyor. .nvmrc'deki sürümü kurun (nvm install, nvm use).`);
}

// Hedef tarayıcılar, CSS ve JS için aynı: Chrome/Edge 111, Firefox 113, Safari 16.4.
export const HEDEF_CSS = Object.freeze({ chrome: 111 << 16, firefox: 113 << 16, safari: (16 << 16) | (4 << 8) });
export const HEDEF_JS = Object.freeze(['chrome111', 'firefox113', 'safari16.4']);

const STIL_SIRASI = ['belirtecler.css', 'temel.css', 'sayfa.css', 'adalar.css'];
export const HEMEN_ADALAR = Object.freeze(['tema', 'dil', 'kopyala', 'indir']);
const BAS_BETIGI = 'bas';
const GIRIS_ADI = 'site-giris.js';
const KOK_DOSYALARI = ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'icon-512.png', 'og.jpg', 'robots.txt', 'sitemap.xml'];
export const OYUN_ADRESI = 'https://touchline27.com/oyna/';
const FONT_ADRESI = '/fonts/bricolage-site.woff2';
const VARSAYILAN_OG = Object.freeze({ gorsel: '/og.jpg', genislik: 1200, yukseklik: 630 });

// Sayfa listesi. onYukle: true olan sayfalar Speculation Rules ile önceden yüklenir.
export const SAYFALAR = Object.freeze([
  { kimlik: 'ana', sablon: 'ana', yollar: { tr: '/', en: '/en/' } },
  { kimlik: '404', sablon: '404', yollar: { tr: '/404.html' }, ikiDilli: true, dizinle: false },
]);

export const dosyaYolu = (yol) => (yol.endsWith('/') ? `${yol}index.html` : yol).slice(1);
const ozetHex = (veri) => createHash('sha256').update(veri).digest('hex').slice(0, 10);

/** Commit ve tarihi: aynı commit her makinede aynı çıktıyı verir. Kirli ağaçta commit'e + eklenir. */
export function derlemeBilgisi() {
  try {
    const [uzun, tarih] = execFileSync('git', ['log', '-1', '--format=%H%n%cI'], { cwd: KOK, encoding: 'utf8' }).trim().split('\n');
    const kirli = execFileSync('git', ['status', '--porcelain'], { cwd: KOK, encoding: 'utf8' }).trim() !== '';
    const yil = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Europe/Istanbul' }).format(new Date(tarih));
    return { commit: `${uzun.slice(0, 7)}${kirli ? '+' : ''}`, tarih, yil };
  } catch {
    const tarih = new Date().toISOString();
    return { commit: 'yerel', tarih, yil: tarih.slice(0, 4) };
  }
}

// --- Tarayıcı tarafı: ada yükleyici --------------------------------------------------------

/**
 * Tarayıcıda çalışır; derle.mjs bu işlevin kaynağını ilk modüle gömer, dış değişken kullanmaz.
 * Yükleme 300 ms'yi aşarsa "Yükleniyor" yazar ve aria-busy açar (dönen simge yok); hata olursa
 * şartnamedeki mesajı ve oyunun adresini gösterir.
 */
export function adalariKur(yukleyiciler, metin) {
  const koklar = document.querySelectorAll('[data-ada]');
  if (!koklar.length) return;
  const m = metin[document.documentElement.lang === 'en' ? 'en' : 'tr'];
  const durum = (kok) => {
    let p = kok.querySelector(':scope > [data-ada-durum]');
    if (!p) {
      p = document.createElement('p');
      p.setAttribute('data-ada-durum', '');
      p.setAttribute('role', 'status');
      kok.append(p);
    }
    return p;
  };
  const kur = async (kok) => {
    const sayac = setTimeout(() => {
      kok.setAttribute('aria-busy', 'true');
      durum(kok).textContent = m.yukleniyor;
    }, 300);
    try {
      const yukle = yukleyiciler[kok.dataset.ada];
      if (!yukle) throw new Error(kok.dataset.ada);
      await (await yukle()).default(kok);
      kok.querySelector(':scope > [data-ada-durum]')?.remove();
    } catch {
      const bag = document.createElement('a');
      bag.href = metin.adres;
      bag.textContent = m.hataBag;
      durum(kok).replaceChildren(`${m.hata} `, bag);
    } finally {
      clearTimeout(sayac);
      kok.removeAttribute('aria-busy');
    }
  };
  if (!('IntersectionObserver' in window)) {
    koklar.forEach(kur);
    return;
  }
  const gozcu = new IntersectionObserver((girdiler) => {
    for (const girdi of girdiler) {
      if (!girdi.isIntersecting) continue;
      gozcu.unobserve(girdi.target);
      kur(girdi.target);
    }
  }, { rootMargin: '200px 0px' });
  koklar.forEach((kok) => gozcu.observe(kok));
}

// --- İskelet sayfalar (kaynak/sablon/ana.mjs ve 404.mjs gelene kadar) ----------------------

function kunye({ t, bicim, derleme }) {
  return html`<footer class="alt kap">
<p class="kunye-yazi">${t('kunye.telif', { yil: derleme.yil })} ${t('kunye.derleme')} <time datetime="${bicim.isoTarih(derleme.tarih)}">${bicim.tarih(derleme.tarih)}</time>, ${derleme.commit}.</p>
</footer>`;
}

const ISKELET = {
  ana(ctx) {
    const { t, dil, karsi } = ctx;
    const obur = dil === 'tr' ? 'en' : 'tr';
    return {
      baslik: t('ana.baslik'),
      aciklama: t('ana.aciklama'),
      govde: html`<header class="ust kap">
<div class="sira sira-uc"><a class="imza" href="${karsi[dil]}">${t('site.ad')}</a><a class="dokunma" href="${karsi[obur]}" hreflang="${obur}" lang="${obur}">${t('dil.karsiAd')}</a></div>
</header>
<main id="icerik" class="kap bolum yigin">
<h1>${t('ana.h1')}</h1>
<p class="spot">${t('ana.spot')}</p>
<div class="sira"><a class="dugme dugme-birincil" href="${ctx.oyunAdresi}">${t('ana.oyna')}</a></div>
</main>
${kunye(ctx)}`,
    };
  },
  404(ctx) {
    const { tr, en } = ctx.metin;
    return {
      baslik: `${tr('nf.baslik')} / ${en('nf.baslik')}`,
      aciklama: tr('nf.aciklama'),
      govde: html`<header class="ust kap">
<a class="imza" href="/">${tr('site.ad')}</a>
</header>
<main id="icerik" class="kap bolum yigin">
<h1>${tr('nf.h1')}</h1>
<p class="spot" lang="en">${en('nf.h1')}</p>
<div class="sira"><a class="dugme dugme-birincil" href="/">${tr('nf.ana')}</a><a class="dugme dugme-ikincil" href="/en/" hreflang="en" lang="en">${en('nf.ana')}</a></div>
</main>
${kunye(ctx)}`,
    };
  },
};

// --- Derleme adımları --------------------------------------------------------------------

/**
 * Karşılaştırma için kanonik yol: var olan en derin üst klasör gerçek yoluna çevrilir, kalan
 * parçalar eklenir. Windows'ta 8.3 kısa adlar (C:\Users\BURAKK~1, os.tmpdir() böyle dönebilir),
 * bağlantılar ve harf farkı karşılaştırmayı bozmaz.
 */
function gercekYol(yol) {
  const kalan = [];
  let ust = resolve(yol);
  while (!existsSync(ust) && dirname(ust) !== ust) {
    kalan.unshift(basename(ust));
    ust = dirname(ust);
  }
  let tam;
  try {
    tam = join(realpathSync.native(ust), ...kalan);
  } catch {
    tam = resolve(yol);
  }
  return process.platform === 'win32' ? tam.toLowerCase() : tam;
}

/**
 * Çıktı klasörü derlemede silinir; bu yüzden yalnız dist/ ya da işletim sisteminin geçici klasörü
 * altında, depoyla kesişmeyen bir klasör olabilir. Depo geçici klasördeyse (CI, WSL) depo kökü ve
 * onu içeren klasörler de reddedilir. Yollar gerçek yollarıyla karşılaştırılır.
 */
export function ciktiyiDogrula(cikti) {
  const hedef = gercekYol(cikti);
  const kok = gercekYol(KOK);
  const icinde = (ust, alt) => {
    const yol = relative(ust, alt);
    return yol !== '' && !yol.startsWith('..') && !isAbsolute(yol);
  };
  if (hedef === join(kok, 'dist')) return;
  const uygun = icinde(gercekYol(tmpdir()), hedef) && hedef !== kok && !icinde(hedef, kok) && !icinde(kok, hedef);
  if (!uygun) throw new Error(`Çıktı klasörü yalnız dist/ ya da depo dışında, geçici klasör altında olabilir: ${resolve(cikti)}`);
}

async function yaz(cikti, yol, icerik) {
  const dosya = join(cikti, ...yol.slice(1).split('/'));
  await mkdir(dirname(dosya), { recursive: true });
  await writeFile(dosya, icerik);
}

async function jsonOku(dosya) {
  return JSON.parse(await readFile(dosya, 'utf8'));
}

async function veriOku() {
  const dizin = join(KOK, 'veri');
  if (!existsSync(dizin)) return {};
  const veri = {};
  for (const ad of (await readdir(dizin)).filter((d) => d.endsWith('.json')).sort()) {
    veri[ad.slice(0, -5)] = await jsonOku(join(dizin, ad));
  }
  return veri;
}

/** Kökten yerel varlık: içerik özetli ada eşlenir ve kopya listesine yazılır. */
function yerelVarlik(adres, kopyalar) {
  if (kopyalar.has(adres)) return kopyalar.get(adres);
  const parcalar = adres.slice(1).split('/');
  if (parcalar.some((p) => p === '' || p === '.' || p === '..')) return null;
  const dosya = join(KOK, ...parcalar);
  if (!existsSync(dosya)) return null;
  const uzanti = extname(adres);
  const hedef = `${adres.slice(0, adres.length - uzanti.length)}.${ozetHex(readFileSync(dosya))}${uzanti}`;
  kopyalar.set(adres, hedef);
  return hedef;
}

async function stilDerle(kopyalar) {
  const dizin = join(KAYNAK, 'stil');
  const dosyalar = (await readdir(dizin)).filter((d) => d.endsWith('.css'));
  const sira = [
    ...STIL_SIRASI.filter((d) => dosyalar.includes(d)),
    ...dosyalar.filter((d) => !STIL_SIRASI.includes(d)).sort(),
  ];
  const kod = (await Promise.all(sira.map((d) => readFile(join(dizin, d), 'utf8')))).join('\n');
  const sorunlu = [];
  const { code, warnings } = cssDonustur({
    filename: 'site.css',
    code: Buffer.from(kod),
    minify: true,
    targets: HEDEF_CSS,
    visitor: {
      Url(adres) {
        if (/^(data:|https:)/.test(adres.url)) return adres;
        const yeni = adres.url.startsWith('/') ? yerelVarlik(adres.url, kopyalar) : null;
        if (!yeni) {
          sorunlu.push(adres.url);
          return adres;
        }
        return { ...adres, url: yeni };
      },
    },
  });
  if (sorunlu.length) throw new Error(`CSS: çözülemeyen adres (kökten /... yazın, dosya var olmalı): ${sorunlu.join(', ')}`);
  if (warnings.length) throw new Error(`Lightning CSS uyarısı: ${warnings.map((u) => u.message).join('; ')}`);
  return { css: Buffer.from(code), sira };
}

/**
 * Baş betiği: küçültülmüş, satır içi yazılacak metin. fontYol: web fontunun özetli yolu; betikteki
 * FONT_YOLU yerine yazılır (lider kararı L-9: yazı yüzü işareti bu dosyaya bağlıdır).
 */
export async function basBetigiDerle(fontYol) {
  if (typeof fontYol !== 'string' || !/^\/fonts\/[\w.-]+\.woff2$/.test(fontYol)) throw new Error(`Baş betiği: font yolu geçersiz (${fontYol})`);
  const kaynak = await readFile(join(KAYNAK, 'ada', `${BAS_BETIGI}.js`), 'utf8');
  const { code } = await esbuild.transform(kaynak, {
    minify: true,
    target: [...HEDEF_JS],
    legalComments: 'none',
    charset: 'utf8',
    define: { FONT_YOLU: JSON.stringify(fontYol) },
  });
  const kod = code.trim();
  if (/<\/script|<!--/i.test(kod)) throw new Error('Baş betiği satır içi yazılamaz: </script ya da <!-- içeriyor');
  return kod;
}

/** İlk modülün giriş kaynağı (esbuild stdin). */
export function modulGirisi(adalar, adaMetni) {
  const hemen = adalar.filter((a) => HEMEN_ADALAR.includes(a));
  const gec = adalar.filter((a) => !HEMEN_ADALAR.includes(a));
  return [
    ...hemen.map((a, i) => `import hemen${i} from './${a}.js';`),
    `const yukleyiciler = {${gec.map((a) => `${JSON.stringify(a)}: () => import('./${a}.js')`).join(', ')}};`,
    ...hemen.map((_, i) => `hemen${i}(document);`),
    `(${adalariKur})(yukleyiciler, ${JSON.stringify(adaMetni)});`,
  ].join('\n');
}

async function modulDerle(cikti, metinler) {
  const dizin = join(KAYNAK, 'ada');
  const adalar = (await readdir(dizin))
    .filter((d) => d.endsWith('.js'))
    .map((d) => d.slice(0, -3))
    .filter((a) => a !== BAS_BETIGI)
    .sort();
  for (const ad of adalar) {
    if (!/^[a-z0-9-]+$/.test(ad) || ad === 'site') throw new Error(`Ada adı geçersiz: ${ad}.js`);
  }
  const adaMetni = { adres: OYUN_ADRESI, tr: metinler.tr.ada, en: metinler.en.ada };
  const sonuc = await esbuild.build({
    stdin: { contents: modulGirisi(adalar, adaMetni), resolveDir: dizin, sourcefile: GIRIS_ADI, loader: 'js' },
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    target: [...HEDEF_JS],
    outdir: join(cikti, 'js'),
    entryNames: 'site.[hash]',
    chunkNames: '[name].[hash]',
    write: false,
    metafile: true,
    legalComments: 'none',
    charset: 'utf8',
    logLevel: 'silent',
  });
  let giris = null;
  for (const [cikis, bilgi] of Object.entries(sonuc.metafile.outputs)) {
    if (bilgi.entryPoint && bilgi.entryPoint.endsWith(GIRIS_ADI)) giris = `/js/${basename(cikis)}`;
  }
  if (!giris) throw new Error('esbuild: giriş modülü bulunamadı');
  for (const dosya of sonuc.outputFiles) await yaz(cikti, `/js/${basename(dosya.path)}`, dosya.contents);
  return { giris, adalar, gec: adalar.filter((a) => !HEMEN_ADALAR.includes(a)) };
}

/** Speculation Rules: onYukle sayfalarına üzerine gelince önceden yükleme (moderate). */
export function spekKurallari(sayfalar) {
  const yollar = sayfalar.filter((s) => s.onYukle).flatMap((s) => Object.values(s.yollar));
  if (!yollar.length) return null;
  return JSON.stringify({ prerender: [{ where: { href_matches: yollar }, eagerness: 'moderate' }] });
}

async function sablonYukle(ad) {
  const dosya = join(KAYNAK, 'sablon', `${ad}.mjs`);
  if (existsSync(dosya)) return { islev: (await import(pathToFileURL(dosya).href)).default, iskelet: false };
  if (!ISKELET[ad]) throw new Error(`Şablon yok: kaynak/sablon/${ad}.mjs`);
  return { islev: ISKELET[ad], iskelet: true };
}

async function gorselAdimi(cikti) {
  const dosya = join(KOK, 'betikler', 'gorseller.mjs');
  if (!existsSync(dosya)) return {};
  const { default: gorseller } = await import(pathToFileURL(dosya).href);
  return (await gorseller({ kok: KOK, cikti })) ?? {};
}

function adaAdlariniDenetle(metin, yol, gec) {
  for (const [, ad] of metin.matchAll(/data-ada="([^"]*)"/g)) {
    if (!gec.includes(ad)) throw new Error(`${yol}: data-ada="${ad}" için kaynak/ada/${ad}.js yok`);
  }
}

const brotli = (veri) => brotliCompressSync(veri, { params: { [zlibSabit.BROTLI_PARAM_QUALITY]: 11 } }).length;

/** Derler; dönüş testler ve dogrula.mjs içindir. */
export async function derle({ cikti = join(KOK, 'dist'), sessiz = false } = {}) {
  ciktiyiDogrula(cikti);
  await rm(cikti, { recursive: true, force: true });
  await mkdir(cikti, { recursive: true });

  const metinler = {
    tr: await jsonOku(join(KAYNAK, 'metin', 'tr.json')),
    en: await jsonOku(join(KAYNAK, 'metin', 'en.json')),
  };
  const derleme = derlemeBilgisi();
  const veri = await veriOku();

  const kopyalar = new Map();
  const { css, sira: stilSirasi } = await stilDerle(kopyalar);
  const cssYol = `/css/site.${ozetHex(css)}.css`;
  await yaz(cikti, cssYol, css);
  const fontYol = kopyalar.get(FONT_ADRESI);
  if (!fontYol) throw new Error(`CSS ${FONT_ADRESI} dosyasını kullanmıyor; ön yükleme bağlantısı kurulamaz`);
  for (const [kaynak, hedef] of kopyalar) {
    await mkdir(dirname(join(cikti, hedef)), { recursive: true });
    await copyFile(join(KOK, ...kaynak.slice(1).split('/')), join(cikti, ...hedef.slice(1).split('/')));
  }

  const bas = await basBetigiDerle(fontYol);
  const modul = await modulDerle(cikti, metinler);
  const gorseller = await gorselAdimi(cikti);

  const spek = spekKurallari(SAYFALAR);
  const ozetler = [ozet(bas), ...(spek ? [ozet(spek)] : [])];
  const cspMeta = cspMetni(ozetler, { meta: true });

  const sozlukler = { tr: sozluk('tr', metinler.tr), en: sozluk('en', metinler.en) };
  const sayfaDosyalari = [];
  const iskeletler = [];
  for (const sayfa of SAYFALAR) {
    const { islev, iskelet } = await sablonYukle(sayfa.sablon);
    if (iskelet) iskeletler.push(sayfa.sablon);
    for (const dil of Object.keys(sayfa.yollar)) {
      const ctx = {
        dil,
        t: sozlukler[dil],
        metin: sozlukler,
        yol: sayfa.yollar[dil],
        karsi: sayfa.ikiDilli ? null : sayfa.yollar,
        derleme,
        bicim: bicimleyici(dil),
        veri,
        gorseller,
        oyunAdresi: OYUN_ADRESI,
      };
      const s = islev(ctx);
      const metin = belge({
        dil,
        yol: ctx.yol,
        karsi: ctx.karsi,
        dizinle: sayfa.dizinle ?? s.dizinle,
        baslik: s.baslik,
        aciklama: s.aciklama,
        og: { ...VARSAYILAN_OG, alt: sozlukler[dil]('og.alt'), ...s.og },
        varliklar: { css: cssYol, js: modul.giris, font: fontYol },
        satirIci: { bas, spek },
        csp: cspMeta,
        derleme,
        jsonld: s.jsonld,
        govde: s.govde,
        atla: sozlukler[dil]('atla'),
      });
      adaAdlariniDenetle(metin, ctx.yol, modul.gec);
      const dosya = dosyaYolu(ctx.yol);
      await yaz(cikti, `/${dosya}`, metin);
      sayfaDosyalari.push(dosya);
    }
  }

  // Metin dosyaları LF'ye çevrilir: Windows'ta core.autocrlf ile CRLF çıkmış kopya, çıktıyı
  // makineye göre değiştirmesin.
  for (const ad of KOK_DOSYALARI) {
    const kaynak = join(KOK, ad);
    if (!existsSync(kaynak)) continue;
    if (['.svg', '.txt', '.xml'].includes(extname(ad))) await writeFile(join(cikti, ad), (await readFile(kaynak, 'utf8')).replace(/\r\n/g, '\n'));
    else await copyFile(kaynak, join(cikti, ad));
  }
  await yaz(cikti, '/_headers', headersMetni(ozetler));

  const sonuc = { cikti, cssYol, jsYol: modul.giris, fontYol, bas, spek, ozetler, derleme, sayfaDosyalari, stilSirasi, adalar: modul.adalar, iskeletler };
  if (!sessiz) ozetYaz(sonuc);
  return sonuc;
}

function ozetYaz(s) {
  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  const satir = (ad, veri) => console.log(`  ${ad.padEnd(44)} ${kb(veri.length).padStart(9)}   br ${kb(brotli(veri)).padStart(8)}`);
  console.log(`dist/ yazıldı (${relative(KOK, s.cikti) || '.'}), derleme ${s.derleme.commit} ${s.derleme.tarih}`);
  for (const d of s.sayfaDosyalari) satir(d, readFileSync(join(s.cikti, d)));
  satir(s.cssYol.slice(1), readFileSync(join(s.cikti, s.cssYol.slice(1))));
  satir(s.jsYol.slice(1), readFileSync(join(s.cikti, s.jsYol.slice(1))));
  satir(s.fontYol.slice(1), readFileSync(join(s.cikti, s.fontYol.slice(1))));
  console.log(`  baş betiği (satır içi)                       ${Buffer.byteLength(s.bas)} B`);
  console.log(`  stil sırası: ${s.stilSirasi.join(', ')}; adalar: ${s.adalar.join(', ') || '(yok)'}`);
  if (s.iskeletler.length) console.log(`  bilgi: şablonu olmayan sayfa(lar) iskeletle basıldı: ${s.iskeletler.join(', ')}`);
}

if (import.meta.main) {
  const i = process.argv.indexOf('--cikti');
  try {
    await derle(i > -1 ? { cikti: resolve(process.argv[i + 1]) } : {});
  } catch (hata) {
    console.error(`Derleme başarısız: ${hata.message}`);
    process.exit(1);
  }
  // L-7: sürüm ve lig denetimi (surumDerlemeDenetimi, ligDerlemeDenetimi) derleme çıktısına basılır: "Son doğrulama",
  // farkta UYARI; yazmazlar, ağ yokken de çıkış 0. Alt süreçle: iki betik KOK için bu modülü içe aktarır.
  for (const betik of ['surumleri-cek.mjs', 'taktik-verisi.mjs']) {
    try { execFileSync(process.execPath, [join(KOK, 'betikler', betik), '--derleme'], { stdio: 'inherit' }); } catch { process.exit(1); }
  }
}
