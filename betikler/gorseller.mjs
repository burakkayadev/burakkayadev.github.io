#!/usr/bin/env node
// Görsel varlıklar (şartname bölüm 3 "Görüntü" ve "Logo", bölüm 8 "SEO"; 3. paket). Tek kaynak
// kaynak/gorsel/kaynak.json: her görselin özgün dosyası, nereden ve hangi komutla alındığı (tarih, sürüm), TR ve EN alt
// metni, sürümü yazan altyazısı, türevleri ve sayfa başına OG görselleri.
//
//   derleme   derle.mjs bu modülün varsayılan işlevini çağırır (sözleşme: derle.mjs başı). kaynak.json denetlenir; türevler
//             dist/gorsel/, OG görselleri dist/og/ altına içerik özetli adla kopyalanır; dönüş ctx.gorseller olur:
//             { kareler, og, resim(kimlik, secenek) }. Özgün ya da türev dosya eksikse, boyutu ya da SHA-256'sı kaynak.json'dan
//             ayrılırsa derleme durur: bayat türev yayına çıkmaz. Derleme sharp ya da tarayıcı istemez.
//   node betikler/gorseller.mjs --ozgun <girdi.json>   ana kopyalardan (ör. 3840x2160 PNG) özgün kareleri yazar
//   node betikler/gorseller.mjs --turev                özgünlerden AVIF ve WebP türevlerini yazar (480/960/1440/1920/2560,
//                                                     özgün genişliğe kadar)
//   node betikler/gorseller.mjs --og                   sayfa başına 1200x630 OG görsellerini ve kökteki og.jpg'yi yazar
//   node betikler/gorseller.mjs --simge                favicon.svg, favicon.ico, apple-touch-icon.png ve icon-512.png
//   node betikler/gorseller.mjs --uret                 --turev, --og ve --simge sırayla (--yalniz <kimlik,...> türevi sınırlar)
//   node betikler/gorseller.mjs --denetle              kaynak.json'u dosyalarla karşılaştırır (derlemenin denetimi)
//
// Üretim kipleri sharp ve playwright (Chromium) ister; ikisi de depoya bağımlılık olarak girmez. Kurulu oldukları klasör
// GORSEL_ARAC ortam değişkeniyle verilir (npm i sharp@0.35.5 playwright@1.66.0; npx playwright install chromium ya da
// GORSEL_TARAYICI=<chrome.exe>). Simge
// kipi ayrıca python ve fontTools ister (yazi-tipi.py ile aynı). Türevler depoya girer (kaynak/gorsel/turev): derleme ve
// CI aynı baytları kopyalar, makineye göre değişen kodlayıcı çıktısı yayına karışmaz.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { html } from '../kaynak/sablon/esc.mjs';

// derle.mjs içe aktarılmaz: derleme bu modülü kendi üst düzey await'i sürerken yükler, döngü kilitlenir.
export const KOK = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const GORSEL = join(KOK, 'kaynak', 'gorsel');
export const KAYNAK_JSON = join(GORSEL, 'kaynak.json');

export const GENISLIKLER = Object.freeze([480, 960, 1440, 1920, 2560]);
export const BICIMLER = Object.freeze(['avif', 'webp']);
// Bayt sınırları ondalık (1,5 MB = 1 500 000 B; 200 KB = 200 000 B): 1024 tabanlı okumayı da sağlar.
export const OZGUN_SINIRI = 1_500_000;
export const OG_SINIRI = 200_000;
export const OG_BOYUT = Object.freeze({ genislik: 1200, yukseklik: 630 });
export const SAYFALAR = Object.freeze(['ana', 'touchline-27', 'tektikla', 'kolaykur']);
export const DILLER = Object.freeze(['tr', 'en']);
export const SIMGELER = Object.freeze([
  { dosya: 'favicon.svg', tur: 'svg' },
  { dosya: 'favicon.ico', tur: 'ico', boyutlar: [16, 32, 48] },
  { dosya: 'apple-touch-icon.png', tur: 'png', boyut: 180 },
  { dosya: 'icon-512.png', tur: 'png', boyut: 512 },
]);

// Belirteçler (kaynak/stil/belirtecler.css ile aynı değerler; OG ve simge çiziminde kullanılır).
export const RENK = Object.freeze({
  zemin: '#F6F6F3', murekkep: '#1A1815', sari: '#FFC42E', gece: '#121110', geceDerin: '#0A0908', geceMurekkep: '#F3F2EE',
});

const sha256 = (veri) => createHash('sha256').update(veri).digest('hex');
const ozetHex = (hex) => hex.slice(0, 10);
const dosyaYolu = (goreli) => join(GORSEL, ...goreli.split('/'));

/** kaynak.json okunur; yoksa boş iskelet. */
export function manifestOku(dosya = KAYNAK_JSON) {
  if (!existsSync(dosya)) return { surum: 1, gorseller: [], og: [], simgeler: [] };
  return JSON.parse(readFileSync(dosya, 'utf8'));
}

async function manifestYaz(manifest, dosya = KAYNAK_JSON) {
  await writeFile(dosya, `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Özgün genişliğe göre türev genişlikleri: standart genişliklerden özgüne eşit ya da küçük olanlar. */
export function turevGenislikleri(ozgunGenislik) {
  return GENISLIKLER.filter((g) => g <= ozgunGenislik);
}

const dolu = (m) => typeof m === 'string' && m.trim().length > 0;

/**
 * kaynak.json'u ve dosyaları denetler; dönüş hata metinleri dizisi (boşsa geçerli). dosyalar: false ise yalnız yapı
 * (sınamalar için). Her görselde TR ve EN alt metni ile altyazı, kaynak alanında komut, tarih ve sürüm zorunludur.
 */
export function manifestDenetle(manifest, { kok = KOK, dosyalar = true } = {}) {
  const hatalar = [];
  const gorsel = join(kok, 'kaynak', 'gorsel');
  const dosyaDenetle = (goreli, beklenen, etiket, { taban = gorsel } = {}) => {
    if (!dosyalar) return;
    const yol = join(taban, ...goreli.split('/'));
    if (!existsSync(yol)) {
      hatalar.push(`${etiket}: dosya yok (${goreli})`);
      return;
    }
    const veri = readFileSync(yol);
    if (beklenen.bayt !== undefined && veri.length !== beklenen.bayt) hatalar.push(`${etiket}: boyut ${veri.length} B, kaynak.json ${beklenen.bayt} B (${goreli})`);
    if (beklenen.sha256 !== undefined && sha256(veri) !== beklenen.sha256) hatalar.push(`${etiket}: SHA-256 kaynak.json ile aynı değil (${goreli}); türevi yeniden üretin`);
  };
  const kimlikler = new Set();
  for (const g of manifest.gorseller ?? []) {
    const e = `görsel ${g.kimlik}`;
    if (!/^[a-z0-9-]+$/.test(g.kimlik ?? '')) hatalar.push(`${e}: kimlik geçersiz`);
    if (kimlikler.has(g.kimlik)) hatalar.push(`${e}: kimlik tekrar ediyor`);
    kimlikler.add(g.kimlik);
    for (const dil of DILLER) {
      if (!dolu(g.alt?.[dil])) hatalar.push(`${e}: ${dil} alt metni yok`);
      if (!dolu(g.altyazi?.[dil])) hatalar.push(`${e}: ${dil} altyazısı yok`);
    }
    if (!Array.isArray(g.kopyalar) || !g.kopyalar.length) {
      hatalar.push(`${e}: kopya yok`);
      continue;
    }
    const kopyaDilleri = g.kopyalar.map((k) => k.dil);
    if (new Set(kopyaDilleri).size !== kopyaDilleri.length) hatalar.push(`${e}: aynı dilde iki kopya`);
    if (!(kopyaDilleri.includes('ortak') || DILLER.every((d) => kopyaDilleri.includes(d)))) hatalar.push(`${e}: TR ve EN kopyası ya da ortak kopya yok`);
    for (const k of g.kopyalar) {
      const ek = `${e} (${k.dil})`;
      if (![...DILLER, 'ortak'].includes(k.dil)) hatalar.push(`${ek}: dil geçersiz`);
      for (const alan of ['komut', 'tarih', 'surum']) if (!dolu(k.kaynak?.[alan])) hatalar.push(`${ek}: kaynak.${alan} yok`);
      for (const alan of ['komut', 'tarih', 'surum']) if (!dolu(k.turevUretim?.[alan])) hatalar.push(`${ek}: turevUretim.${alan} yok`);
      if (!Number.isInteger(k.genislik) || !Number.isInteger(k.yukseklik) || k.genislik <= 0 || k.yukseklik <= 0) hatalar.push(`${ek}: genişlik ya da yükseklik yok`);
      if (!(k.bayt > 0 && k.bayt <= OZGUN_SINIRI)) hatalar.push(`${ek}: özgün ${k.bayt} B, sınır ${OZGUN_SINIRI} B`);
      dosyaDenetle(k.ozgun ?? '', k, `${ek} özgün`);
      const beklenenG = turevGenislikleri(k.genislik);
      const turevG = (k.turevler ?? []).map((t) => t.genislik);
      if (JSON.stringify(turevG) !== JSON.stringify(beklenenG)) hatalar.push(`${ek}: türev genişlikleri ${turevG.join('/') || 'yok'}, beklenen ${beklenenG.join('/')}`);
      for (const t of k.turevler ?? []) {
        const oran = Math.round((k.yukseklik * t.genislik) / k.genislik);
        if (t.yukseklik !== oran) hatalar.push(`${ek} ${t.genislik}: yükseklik ${t.yukseklik}, oranla ${oran}`);
        for (const b of BICIMLER) {
          if (!t[b]) {
            hatalar.push(`${ek} ${t.genislik}: ${b} yok`);
            continue;
          }
          if (!t[b].dosya?.endsWith(`.${b}`)) hatalar.push(`${ek} ${t.genislik}: ${b} dosya adı`);
          dosyaDenetle(t[b].dosya ?? '', t[b], `${ek} ${t.genislik} ${b}`);
        }
      }
    }
  }
  const ogAnahtarlari = new Set();
  for (const o of manifest.og ?? []) {
    const e = `OG ${o.sayfa}-${o.dil}`;
    ogAnahtarlari.add(`${o.sayfa}-${o.dil}`);
    if (!SAYFALAR.includes(o.sayfa) || !DILLER.includes(o.dil)) hatalar.push(`${e}: sayfa ya da dil geçersiz`);
    if (o.genislik !== OG_BOYUT.genislik || o.yukseklik !== OG_BOYUT.yukseklik) hatalar.push(`${e}: ${o.genislik}x${o.yukseklik}, beklenen 1200x630`);
    if (!(o.bayt > 0 && o.bayt <= OG_SINIRI)) hatalar.push(`${e}: ${o.bayt} B, sınır ${OG_SINIRI} B`);
    if (!dolu(o.alt)) hatalar.push(`${e}: alt metni yok`);
    for (const alan of ['komut', 'tarih', 'surum']) if (!dolu(o[alan])) hatalar.push(`${e}: ${alan} yok`);
    if (!kimlikler.has(o.kare)) hatalar.push(`${e}: kare ${o.kare} kaynak.json'da yok`);
    dosyaDenetle(o.dosya ?? '', o, e);
  }
  for (const sayfa of SAYFALAR) for (const dil of DILLER) if (!ogAnahtarlari.has(`${sayfa}-${dil}`)) hatalar.push(`OG ${sayfa}-${dil} yok`);
  const kokOg = manifest.kokOg;
  if (!kokOg || kokOg.genislik !== OG_BOYUT.genislik || kokOg.yukseklik !== OG_BOYUT.yukseklik || !(kokOg.bayt > 0 && kokOg.bayt <= OG_SINIRI)) {
    hatalar.push('kök og.jpg: kayıt yok ya da 1200x630 / 200 KB dışında');
  } else {
    for (const alan of ['komut', 'tarih', 'surum']) if (!dolu(kokOg[alan])) hatalar.push(`kök og.jpg: ${alan} yok`);
    dosyaDenetle('og.jpg', kokOg, 'kök og.jpg', { taban: kok });
  }
  for (const s of SIMGELER) {
    const kayit = (manifest.simgeler ?? []).find((x) => x.dosya === s.dosya);
    if (!kayit) {
      hatalar.push(`simge ${s.dosya}: kayıt yok`);
      continue;
    }
    for (const alan of ['komut', 'tarih', 'surum']) if (!dolu(kayit[alan])) hatalar.push(`simge ${s.dosya}: ${alan} yok`);
    dosyaDenetle(s.dosya, kayit, `simge ${s.dosya}`, { taban: kok });
  }
  return hatalar;
}

/** Derlemedeki yol: /gorsel/<ad>.<özet>.<uzantı> ya da /og/<ad>.<özet>.jpg. */
const yayinYolu = (klasor, goreli, hex) => {
  const ad = goreli.split('/').pop();
  const nokta = ad.lastIndexOf('.');
  return `/${klasor}/${ad.slice(0, nokta)}.${ozetHex(hex)}${ad.slice(nokta)}`;
};

/**
 * <picture> ya da <figure> (altyazılı) HTML'i; her değer esc() üzerinden. kayit: ctx.gorseller.kareler[kimlik].
 * secenek: { dil ('tr' | 'en'), boyutlar (sizes; varsayılan 100vw), yukle ('lazy' | 'eager'; varsayılan lazy),
 * oncelik ('high' verilirse fetchpriority), sinif, altyazi (true ise figure + figcaption) }.
 * width/height her zaman özgünün ölçüsüdür (CLS 0); img yedeği 1440'a kadar en geniş WebP'dir.
 */
export function resimHtml(kayit, { dil = 'tr', boyutlar = '100vw', yukle = 'lazy', oncelik, sinif, altyazi = false } = {}) {
  if (!kayit) throw new Error('resim: kayıt yok');
  if (!DILLER.includes(dil)) throw new Error(`resim: dil ${dil}`);
  if (!['lazy', 'eager'].includes(yukle)) throw new Error(`resim: yukle ${yukle}`);
  const kopya = kayit.kopyalar[dil] ?? kayit.kopyalar.ortak;
  if (!kopya) throw new Error(`resim: ${kayit.kimlik} için ${dil} kopyası yok`);
  const srcset = (liste) => liste.map((t) => `${t.yol} ${t.genislik}w`).join(', ');
  const yedek = [...kopya.webp].reverse().find((t) => t.genislik <= 1440) ?? kopya.webp[0];
  const resim = html`<picture>
<source type="image/avif" srcset="${srcset(kopya.avif)}" sizes="${boyutlar}">
<img src="${yedek.yol}" srcset="${srcset(kopya.webp)}" sizes="${boyutlar}" width="${kopya.genislik}" height="${kopya.yukseklik}" alt="${kayit.alt[dil]}" loading="${yukle}" decoding="async"${oncelik === 'high' ? html` fetchpriority="high"` : ''}${sinif && !altyazi ? html` class="${sinif}"` : ''}>
</picture>`;
  if (!altyazi) return resim;
  return html`<figure${sinif ? html` class="${sinif}"` : ''}>
${resim}
<figcaption>${kayit.altyazi[dil]}</figcaption>
</figure>`;
}

/**
 * Derleme adımı (derle.mjs sözleşmesi): kaynak.json denetlenir, türevler ve OG görselleri çıktıya özetli adla kopyalanır.
 * Dönüş: { kareler: { [kimlik]: { kimlik, proje, konu, alt, altyazi, kopyalar: { tr|en|ortak: { genislik, yukseklik,
 * avif: [{ yol, genislik, yukseklik }], webp: [...] } } } }, og: { [sayfa]: { tr|en: { gorsel, genislik, yukseklik, alt } } },
 * resim(kimlik, secenek) }.
 */
export default async function gorseller({ kok = KOK, cikti }) {
  const manifest = manifestOku(join(kok, 'kaynak', 'gorsel', 'kaynak.json'));
  const hatalar = manifestDenetle(manifest, { kok });
  if (hatalar.length) throw new Error(`kaynak/gorsel/kaynak.json: ${hatalar.slice(0, 5).join('; ')}${hatalar.length > 5 ? ` (+${hatalar.length - 5})` : ''}`);
  const gorsel = join(kok, 'kaynak', 'gorsel');
  const kopyala = async (goreli, hedef) => {
    const yol = join(cikti, ...hedef.slice(1).split('/'));
    await mkdir(dirname(yol), { recursive: true });
    await copyFile(join(gorsel, ...goreli.split('/')), yol);
  };
  const kareler = {};
  for (const g of manifest.gorseller) {
    const kopyalar = {};
    for (const k of g.kopyalar) {
      const kayit = { genislik: k.genislik, yukseklik: k.yukseklik, avif: [], webp: [] };
      for (const t of k.turevler) {
        for (const b of BICIMLER) {
          const yol = yayinYolu('gorsel', t[b].dosya, t[b].sha256);
          await kopyala(t[b].dosya, yol);
          kayit[b].push({ yol, genislik: t.genislik, yukseklik: t.yukseklik });
        }
      }
      kopyalar[k.dil] = kayit;
    }
    kareler[g.kimlik] = { kimlik: g.kimlik, proje: g.proje, konu: g.konu, alt: g.alt, altyazi: g.altyazi, kopyalar };
  }
  const og = {};
  for (const o of manifest.og) {
    const yol = yayinYolu('og', o.dosya, o.sha256);
    await kopyala(o.dosya, yol);
    og[o.sayfa] ??= {};
    og[o.sayfa][o.dil] = { gorsel: yol, genislik: o.genislik, yukseklik: o.yukseklik, alt: o.alt };
  }
  return {
    kareler,
    og,
    resim(kimlik, secenek) {
      if (!kareler[kimlik]) throw new Error(`resim: ${kimlik} kaynak.json'da yok`);
      return resimHtml(kareler[kimlik], secenek);
    },
  };
}

// --- Üretim (yalnız --ozgun / --turev / --og / --simge; derleme bunları çağırmaz) ---------------------------------------

/** sharp ve playwright: önce olağan çözümleme, yoksa GORSEL_ARAC klasörü. */
async function arac(ad) {
  try {
    return (await import(ad)).default ?? (await import(ad));
  } catch {
    const klasor = process.env.GORSEL_ARAC;
    if (!klasor) throw new Error(`${ad} bulunamadı: üretim kipleri için GORSEL_ARAC=<sharp ve playwright kurulu klasör> verin`);
    const gerek = createRequire(join(klasor, 'package.json'));
    const modul = await import(pathToFileURL(gerek.resolve(ad)).href);
    return modul.default ?? modul;
  }
}

/** Kodlama ayarları kaynak.json'da durur (kodlama alanı); burada yalnız varsayılanlar. */
const VARSAYILAN_KODLAMA = Object.freeze({
  sahne: { avif: { quality: 50, effort: 6, chromaSubsampling: '4:2:0' }, webp: { quality: 78, effort: 6 } },
  arayuz: { avif: { quality: 56, effort: 6, chromaSubsampling: '4:4:4' }, webp: { quality: 84, effort: 6, smartSubsample: true } },
  ozgun: { jpeg: { quality: 93, chromaSubsampling: '4:4:4', mozjpeg: true }, png: { compressionLevel: 9, adaptiveFiltering: true, palette: false } },
  og: { jpeg: { quality: 86, chromaSubsampling: '4:4:4', mozjpeg: true } },
});

const simdiIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

/**
 * --ozgun: ana kopyalardan özgün kareler. girdi.json: [{ kimlik, dil, ana, kirp?: { left, top, width, height } (ana kopya
 * px), genislik? (hedef; varsayılan 2560 ya da ana genişliği), tur ('sahne' | 'arayuz') }]. Önce kayıpsız PNG denenir;
 * 1,5 MB'ı aşarsa 4:4:4 JPEG, sınıra sığan en yüksek kaliteyle. Kaynak (komut, tarih, sürüm) kaynak.json'a elle yazılır.
 */
async function ozgunUret(girdiDosyasi) {
  const sharp = await arac('sharp');
  const girdi = JSON.parse(await readFile(girdiDosyasi, 'utf8'));
  const manifest = manifestOku();
  const sonuc = [];
  for (const o of girdi) {
    const g = manifest.gorseller.find((x) => x.kimlik === o.kimlik);
    if (!g) throw new Error(`--ozgun: ${o.kimlik} kaynak.json'da yok (önce kaydı yazın)`);
    const k = g.kopyalar.find((x) => x.dil === o.dil);
    if (!k) throw new Error(`--ozgun: ${o.kimlik} için ${o.dil} kopyası kaynak.json'da yok`);
    const meta = await sharp(o.ana).metadata();
    const kirp = o.kirp ?? { left: 0, top: 0, width: meta.width, height: meta.height };
    const hedefG = Math.min(o.genislik ?? 2560, kirp.width);
    const hedefY = Math.round((kirp.height * hedefG) / kirp.width);
    const taban = () => sharp(o.ana).extract(kirp).resize(hedefG, hedefY, { kernel: 'lanczos3' }).toColourspace('srgb');
    let veri = await taban().png(VARSAYILAN_KODLAMA.ozgun.png).toBuffer();
    let bicim = 'png';
    let kalite = null;
    if (veri.length > OZGUN_SINIRI) {
      bicim = 'jpg';
      for (kalite = 96; kalite >= 80; kalite -= 1) {
        veri = await taban().jpeg({ ...VARSAYILAN_KODLAMA.ozgun.jpeg, quality: kalite }).toBuffer();
        if (veri.length <= OZGUN_SINIRI) break;
      }
      if (veri.length > OZGUN_SINIRI) throw new Error(`--ozgun: ${o.kimlik}-${o.dil} 1,5 MB'a sığmadı`);
    }
    const goreli = `ozgun/${o.kimlik}-${o.dil}.${bicim}`;
    await mkdir(dirname(dosyaYolu(goreli)), { recursive: true });
    await writeFile(dosyaYolu(goreli), veri);
    const anaVeri = readFileSync(o.ana);
    Object.assign(k, {
      ozgun: goreli, genislik: hedefG, yukseklik: hedefY, bayt: veri.length, sha256: sha256(veri), tur: o.tur ?? k.tur ?? 'sahne',
    });
    k.kaynak = {
      ...k.kaynak,
      ana: { ...(k.kaynak?.ana ?? {}), genislik: meta.width, yukseklik: meta.height, bayt: anaVeri.length, sha256: sha256(anaVeri) },
      turetme: `sharp ${sharp.versions?.sharp ?? '?'}: extract ${kirp.left},${kirp.top},${kirp.width}x${kirp.height} → resize ${hedefG}x${hedefY} lanczos3 → ${bicim === 'png' ? 'PNG (kayıpsız)' : `JPEG q${kalite} 4:4:4 mozjpeg`}`,
    };
    sonuc.push(`${goreli} ${hedefG}x${hedefY} ${veri.length} B`);
  }
  await manifestYaz(manifest);
  return sonuc;
}

/** --turev: her özgünden AVIF ve WebP; kaynak.json'daki türev kayıtları baştan yazılır. yalniz: kimlik kümesi (boşsa hepsi). */
async function turevUret(yalniz = null) {
  const sharp = await arac('sharp');
  const manifest = manifestOku();
  const kodlama = manifest.kodlama ?? VARSAYILAN_KODLAMA;
  const sonuc = [];
  for (const g of manifest.gorseller) {
    if (yalniz && !yalniz.has(g.kimlik)) continue;
    for (const k of g.kopyalar) {
      const ayar = kodlama[k.tur ?? 'sahne'];
      if (!ayar) throw new Error(`--turev: ${g.kimlik}: kodlama.${k.tur} yok`);
      const ozgun = readFileSync(dosyaYolu(k.ozgun));
      k.turevler = [];
      k.turevUretim = {
        komut: `node betikler/gorseller.mjs --turev (${k.ozgun} → ${BICIMLER.join(' + ')}, ${turevGenislikleri(k.genislik).join('/')} px, lanczos3; kodlama.${k.tur ?? 'sahne'})`,
        tarih: simdiIso(),
        surum: `sharp ${sharp.versions?.sharp}, libvips ${sharp.versions?.vips}, libheif ${sharp.versions?.heif ?? '?'}, libwebp ${sharp.versions?.webp ?? '?'}`,
      };
      for (const genislik of turevGenislikleri(k.genislik)) {
        const yukseklik = Math.round((k.yukseklik * genislik) / k.genislik);
        const t = { genislik, yukseklik };
        for (const b of BICIMLER) {
          const veri = await sharp(ozgun).resize(genislik, yukseklik, { kernel: 'lanczos3' }).toColourspace('srgb')[b](ayar[b]).toBuffer();
          const goreli = `turev/${g.kimlik}-${k.dil}-${genislik}.${b}`;
          await mkdir(dirname(dosyaYolu(goreli)), { recursive: true });
          await writeFile(dosyaYolu(goreli), veri);
          t[b] = { dosya: goreli, bayt: veri.length, sha256: sha256(veri) };
        }
        k.turevler.push(t);
        sonuc.push(`${g.kimlik}-${k.dil}-${genislik}: avif ${t.avif.bayt} B, webp ${t.webp.bayt} B`);
      }
    }
  }
  manifest.kodlama = kodlama;
  manifest.araclar = { ...(manifest.araclar ?? {}), sharp: sharp.versions?.sharp, libvips: sharp.versions?.vips };
  await manifestYaz(manifest);
  return sonuc;
}

// --- OG görselleri --------------------------------------------------------------------------------------------------

/**
 * OG sayfası (Chromium'da 2400x1260 çizilir, sharp ile 1200x630'a iner). Görünüm şartnamenin belirteçleriyle: kapak
 * (sarı düz yüzey, mürekkep yazı), gece (gece-derin zemin), açık (zemin). Gradyan, gölge, çerçeve ve köşe yok; kare
 * kenardan kenara levha. Bütün metin esc() üzerinden.
 */
export function ogSayfasi({ tema, baslik, satir, alan, kareYolu, odak = '50% 50%', fontYolu, boyut = 'ad', levha = 'tam' }) {
  const renk = {
    kapak: { zemin: RENK.sari, yazi: RENK.murekkep, ikincil: 'rgba(26,24,21,.7)' },
    gece: { zemin: RENK.geceDerin, yazi: RENK.geceMurekkep, ikincil: 'rgba(243,242,238,.7)' },
    acik: { zemin: RENK.zemin, yazi: RENK.murekkep, ikincil: 'rgba(26,24,21,.7)' },
  }[tema];
  if (!renk) throw new Error(`OG teması ${tema}`);
  if (!['cumle', 'ad', 'liste'].includes(boyut)) throw new Error(`OG başlık boyutu ${boyut}`);
  // tam: sağ yarı, tam yükseklik, kenardan kenara (sahne kareleri). kose: arayüz karesi doğal oranıyla sağ alt köşeye
  // yaslanır, sağdan ve gerekirse alttan taşar; arayüz okunur ölçekte kalır.
  if (!['tam', 'kose'].includes(levha)) throw new Error(`OG levhası ${levha}`);
  const satirlar = String(baslik).split('\n').map((s, i) => html`${i ? html`<br>` : ''}${s}`);
  return `${html`<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"><style>
@font-face{font-family:B;src:url("${fontYolu}") format("woff2");font-weight:400 800}
*{margin:0;box-sizing:border-box}
html,body{width:1200px;height:630px;overflow:hidden}
body{background:${renk.zemin};color:${renk.yazi};font-family:B;font-optical-sizing:auto;-webkit-font-smoothing:antialiased;font-kerning:normal}
.sol{position:absolute;inset:0 auto 0 0;width:600px;padding:52px 48px 48px 56px;display:flex;flex-direction:column}
.imza{display:flex;align-items:center;gap:14px;font-weight:700;font-size:30px;letter-spacing:-.01em;line-height:1}
.cubuk{display:block;width:6px;height:32px;background:currentColor;transform:skewX(-8deg)}
.baslik{margin-top:auto;font-weight:760;letter-spacing:-.02em;line-height:1;text-wrap:balance}
.baslik.liste{font-size:72px;line-height:1.04}
.baslik.cumle{font-size:58px;line-height:1.02}
.baslik.ad{font-size:76px;white-space:nowrap}
.satir{margin-top:22px;font-weight:430;font-size:30px;line-height:1.25;color:${renk.ikincil};text-wrap:balance;max-width:30ch}
.alan{margin-top:40px;font-weight:600;font-size:22px;line-height:1;font-variant-numeric:lining-nums;color:${renk.ikincil}}
.levha{position:absolute;inset:0 0 0 600px;width:600px;height:630px;object-fit:cover;object-position:${odak};display:block}
.levha.kose{inset:auto;left:560px;top:168px;width:760px;height:auto;object-fit:fill}
.sol.dar{width:540px}
</style></head><body>
<div class="sol${levha === 'kose' ? ' dar' : ''}">
<p class="imza"><span class="cubuk"></span>Burak Kaya</p>
<p class="baslik ${boyut}">${satirlar}</p>
${satir ? html`<p class="satir">${satir}</p>` : ''}
<p class="alan">${alan}</p>
</div>
<img class="levha${levha === 'kose' ? ' kose' : ''}" src="${kareYolu}" alt="">
</body></html>
`}`;
}

/** OG tanımları: kaynak.json og[] ve kokOg kayıtlarındaki metinlerden (baslik, satir, alan, kare, odak, tema). */
async function ogUret() {
  const sharp = await arac('sharp');
  const { chromium } = await arac('playwright');
  const manifest = manifestOku();
  const gecici = await mkdtemp(join(tmpdir(), 'og-'));
  // Tarayıcı: GORSEL_TARAYICI (çalıştırılabilir yol) ya da Playwright'ın kendi Chromium'u.
  const tarayici = await chromium.launch(process.env.GORSEL_TARAYICI ? { executablePath: process.env.GORSEL_TARAYICI } : {});
  const sonuc = [];
  try {
    const sayfa = await tarayici.newPage({ viewport: { width: OG_BOYUT.genislik, height: OG_BOYUT.yukseklik }, deviceScaleFactor: 2 });
    const ciz = async (o, hedef) => {
      const g = manifest.gorseller.find((x) => x.kimlik === o.kare);
      if (!g) throw new Error(`OG ${o.dosya ?? 'og.jpg'}: kare ${o.kare} yok`);
      const k = g.kopyalar.find((x) => x.dil === (o.dil ?? 'ortak')) ?? g.kopyalar.find((x) => x.dil === 'ortak') ?? g.kopyalar.find((x) => x.dil === 'tr');
      const metin = ogSayfasi({
        tema: o.tema, baslik: o.baslik, satir: o.satir, alan: o.alan, odak: o.odak, boyut: o.boyut, levha: o.levha,
        kareYolu: pathToFileURL(dosyaYolu(k.ozgun)).href, fontYolu: pathToFileURL(join(KOK, 'fonts', 'bricolage-site.woff2')).href,
      });
      const htmlDosya = join(gecici, 'og.html');
      await writeFile(htmlDosya, metin);
      await sayfa.goto(pathToFileURL(htmlDosya).href);
      await sayfa.evaluate(() => document.fonts.ready);
      await sayfa.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
      const ad = await sayfa.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family));
      if (!ad.includes('B')) throw new Error('OG: yazı tipi yüklenmedi');
      const png = await sayfa.screenshot({ type: 'png' });
      let veri;
      let kalite;
      for (kalite = manifest.kodlama?.og?.jpeg?.quality ?? VARSAYILAN_KODLAMA.og.jpeg.quality; kalite >= 60; kalite -= 2) {
        veri = await sharp(png).resize(OG_BOYUT.genislik, OG_BOYUT.yukseklik, { kernel: 'lanczos3' }).toColourspace('srgb')
          .jpeg({ ...VARSAYILAN_KODLAMA.og.jpeg, quality: kalite }).toBuffer();
        if (veri.length <= OG_SINIRI) break;
      }
      if (veri.length > OG_SINIRI) throw new Error(`OG ${hedef}: 200 KB'a sığmadı`);
      await mkdir(dirname(hedef), { recursive: true });
      await writeFile(hedef, veri);
      return { veri, kalite, kopya: `${g.kimlik}-${k.dil}`, karesurum: k.kaynak?.surum };
    };
    for (const o of manifest.og) {
      const r = await ciz(o, dosyaYolu(o.dosya));
      Object.assign(o, { genislik: OG_BOYUT.genislik, yukseklik: OG_BOYUT.yukseklik, bayt: r.veri.length, sha256: sha256(r.veri), kalite: r.kalite, kaynakKopya: r.kopya, karesurum: r.karesurum });
      sonuc.push(`${o.dosya} ${r.veri.length} B (q${r.kalite})`);
    }
    if (manifest.kokOg) {
      const r = await ciz(manifest.kokOg, join(KOK, 'og.jpg'));
      Object.assign(manifest.kokOg, { genislik: OG_BOYUT.genislik, yukseklik: OG_BOYUT.yukseklik, bayt: r.veri.length, sha256: sha256(r.veri), kalite: r.kalite, kaynakKopya: r.kopya, karesurum: r.karesurum });
      sonuc.push(`og.jpg ${r.veri.length} B (q${r.kalite})`);
    }
    const tarih = simdiIso();
    const komut = `node betikler/gorseller.mjs --og (Playwright ${tarayici.version()} Chromium 2400x1260 → sharp ${sharp.versions?.sharp} lanczos3 1200x630 JPEG 4:4:4 mozjpeg)`;
    for (const o of [...manifest.og, manifest.kokOg].filter(Boolean)) {
      Object.assign(o, { komut, tarih, surum: `kare: ${o.karesurum}; yazı tipi fonts/bricolage-site.woff2; Chromium ${tarayici.version()}, sharp ${sharp.versions?.sharp}` });
      delete o.karesurum;
    }
    manifest.araclar = { ...(manifest.araclar ?? {}), chromium: tarayici.version() };
  } finally {
    await tarayici.close();
    await rm(gecici, { recursive: true, force: true });
  }
  await manifestYaz(manifest);
  return sonuc;
}

// --- Simgeler -------------------------------------------------------------------------------------------------------

/**
 * "bk" glif yolları: fonts/bricolage-site.woff2'nin varsayılan örneği (wght 800, opsz 96; değişken eksenlerin uç değeri),
 * fontTools SVGPathPen ile. Dönüş { b: { d, ilerleme, kutu }, k: {...}, upm }.
 */
function glifler() {
  const betik = [
    'import json, sys',
    'from fontTools.ttLib import TTFont',
    'from fontTools.pens.svgPathPen import SVGPathPen',
    'from fontTools.pens.boundsPen import BoundsPen',
    'f = TTFont(sys.argv[1]); gs = f.getGlyphSet(); cm = f.getBestCmap(); out = {"upm": f["head"].unitsPerEm}',
    'for ch in "bk":',
    '    ad = cm[ord(ch)]; p = SVGPathPen(gs); gs[ad].draw(p); b = BoundsPen(gs); gs[ad].draw(b)',
    '    out[ch] = {"d": p.getCommands(), "ilerleme": gs[ad].width, "kutu": b.bounds}',
    'out["surum"] = f["name"].getDebugName(5)',
    'import fontTools; out["fonttools"] = fontTools.version',
    'print(json.dumps(out))',
  ].join('\n');
  const r = spawnSync(process.env.PYTHON || 'python', ['-c', betik, join(KOK, 'fonts', 'bricolage-site.woff2')], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`--simge: fontTools çalışmadı: ${r.stderr || r.error?.message}`);
  return JSON.parse(r.stdout);
}

/**
 * Kutusuz "bk" SVG'si. Glifler yazı tipi biriminde, y ekseni çevrilerek yerleşir; k, b'nin ilerlemesinden aralik kadar
 * sonra başlar. kare: tam kare görünüm kutusu (sayfa sekmesi kare ister); boşluk kenar payı (birim).
 */
export function bkSvg({ g, renkler = null, zemin = null, aralik = -10, kenar = 40 }) {
  const [bx0, by0, , by1] = g.b.kutu;
  const kX = g.b.ilerleme + aralik;
  const [kx0, ky0, kx1, ky1] = g.k.kutu;
  const x0 = Math.min(bx0, kX + kx0);
  const x1 = Math.max(g.b.kutu[2], kX + kx1);
  const y0 = Math.min(by0, ky0);
  const y1 = Math.max(by1, ky1);
  const gen = x1 - x0;
  const yuk = y1 - y0;
  const kenarUzun = Math.max(gen, yuk) + 2 * kenar;
  const ox = (kenarUzun - gen) / 2 - x0;
  const oy = (kenarUzun - yuk) / 2 + y1; // y çevrilir: taban çizgisi oy'de
  const yuvarla = (n) => Math.round(n * 10) / 10;
  const stil = renkler
    ? `<style>path{fill:${renkler.acik}}@media (prefers-color-scheme:dark){path{fill:${renkler.koyu}}}</style>`
    : '';
  const arka = zemin ? `<rect width="${yuvarla(kenarUzun)}" height="${yuvarla(kenarUzun)}" fill="${zemin.renk}"/>` : '';
  const dolgu = renkler ? '' : ` fill="${zemin?.yazi ?? RENK.murekkep}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${yuvarla(kenarUzun)} ${yuvarla(kenarUzun)}">${stil}${arka}`
    + `<g transform="translate(${yuvarla(ox)} ${yuvarla(oy)}) scale(1 -1)"${dolgu}>`
    + `<path d="${g.b.d}"/><path transform="translate(${yuvarla(kX)} 0)" d="${g.k.d}"/></g></svg>\n`;
}

/** PNG'lerden ICO kabı (PNG gömülü girişler, Vista ve sonrası). */
export function icoKabi(pngler) {
  const bas = Buffer.alloc(6 + 16 * pngler.length);
  bas.writeUInt16LE(0, 0);
  bas.writeUInt16LE(1, 2);
  bas.writeUInt16LE(pngler.length, 4);
  let konum = bas.length;
  pngler.forEach(({ boyut, veri }, i) => {
    const o = 6 + 16 * i;
    bas.writeUInt8(boyut >= 256 ? 0 : boyut, o);
    bas.writeUInt8(boyut >= 256 ? 0 : boyut, o + 1);
    bas.writeUInt8(0, o + 2);
    bas.writeUInt8(0, o + 3);
    bas.writeUInt16LE(1, o + 4);
    bas.writeUInt16LE(32, o + 6);
    bas.writeUInt32LE(veri.length, o + 8);
    bas.writeUInt32LE(konum, o + 12);
    konum += veri.length;
  });
  return Buffer.concat([bas, ...pngler.map((p) => p.veri)]);
}

async function simgeUret() {
  const sharp = await arac('sharp');
  const g = glifler();
  const manifest = manifestOku();
  const tarih = simdiIso();
  const kayitlar = [];
  const yaz = async (dosya, veri, komut, ek = {}) => {
    await writeFile(join(KOK, dosya), veri);
    kayitlar.push({ dosya, bayt: veri.length, sha256: sha256(veri), komut, tarih, surum: `Bricolage Grotesque (${g.surum}); fontTools ${g.fonttools}; sharp ${sharp.versions?.sharp}`, ...ek });
  };
  const yaziTipi = 'fonts/bricolage-site.woff2 varsayılan örnek (wght 800, opsz 96), fontTools SVGPathPen';
  // Sayfa sekmesi: kutusuz, saydam; açık temada mürekkep, koyu temada gece mürekkebi.
  const svg = bkSvg({ g, renkler: { acik: RENK.murekkep, koyu: RENK.geceMurekkep } });
  await yaz('favicon.svg', svg, `node betikler/gorseller.mjs --simge (${yaziTipi})`, { renkler: { acik: RENK.murekkep, koyu: RENK.geceMurekkep } });
  // ICO yedeği renk şeması bilmez: mürekkep harf, zemin renginde ince kenar (koyu sekme şeridinde de seçilir). Kenar
  // kalınlığı piksel cinsinden sabit tutulur: birim = görünüm kutusu / boyut.
  const icoSvg = (boyut) => {
    const kenarPx = boyut <= 32 ? 1 : 1.5;
    const ham = bkSvg({ g, kenar: 60 });
    const kutu = Number(/viewBox="0 0 ([\d.]+)/.exec(ham)[1]);
    return ham.replace('<g ', `<g stroke="${RENK.zemin}" stroke-width="${Math.round((2 * kenarPx * kutu) / boyut)}" stroke-linejoin="round" paint-order="stroke" `);
  };
  const pngler = [];
  for (const boyut of [16, 32, 48]) pngler.push({ boyut, veri: await sharp(Buffer.from(icoSvg(boyut))).resize(boyut, boyut, { kernel: 'lanczos3' }).png().toBuffer() });
  await yaz('favicon.ico', icoKabi(pngler), `node betikler/gorseller.mjs --simge (${yaziTipi}; 16/32/48 PNG, ICO kabı)`, { boyutlar: [16, 32, 48] });
  // Ana ekran simgeleri: platform gereği opak kare; sarı düz yüzey, mürekkep harf (sayfada kullanılmaz).
  for (const [dosya, boyut] of [['apple-touch-icon.png', 180], ['icon-512.png', 512]]) {
    const kare = bkSvg({ g, zemin: { renk: RENK.sari, yazi: RENK.murekkep }, kenar: 380 });
    const veri = await sharp(Buffer.from(kare)).resize(boyut, boyut, { kernel: 'lanczos3' }).flatten({ background: RENK.sari }).png({ compressionLevel: 9 }).toBuffer();
    await yaz(dosya, veri, `node betikler/gorseller.mjs --simge (${yaziTipi}; sarı ${RENK.sari} opak kare, ${boyut} px)`, { boyut });
  }
  manifest.simgeler = kayitlar;
  await manifestYaz(manifest);
  return kayitlar.map((k) => `${k.dosya} ${k.bayt} B`);
}

// --- Komut satırı ---------------------------------------------------------------------------------------------------

if (import.meta.main) {
  const arg = process.argv.slice(2);
  try {
    const i = arg.indexOf('--ozgun');
    if (i > -1) for (const s of await ozgunUret(resolve(arg[i + 1]))) console.log(`özgün ${s}`);
    const y = arg.indexOf('--yalniz');
    const yalniz = y > -1 ? new Set(arg[y + 1].split(',')) : null;
    if (arg.includes('--turev') || arg.includes('--uret')) for (const s of await turevUret(yalniz)) console.log(`türev ${s}`);
    if (arg.includes('--og') || arg.includes('--uret')) for (const s of await ogUret()) console.log(`og ${s}`);
    if (arg.includes('--simge') || arg.includes('--uret')) for (const s of await simgeUret()) console.log(`simge ${s}`);
    if (arg.includes('--denetle') || !arg.length) {
      const hatalar = manifestDenetle(manifestOku());
      for (const h of hatalar) console.error(`HATA: ${h}`);
      console.log(`kaynak/gorsel/kaynak.json: ${hatalar.length ? `${hatalar.length} hata` : 'geçerli'}`);
      if (hatalar.length) process.exit(1);
    }
  } catch (hata) {
    console.error(`gorseller başarısız: ${hata.message}`);
    process.exit(1);
  }
}
