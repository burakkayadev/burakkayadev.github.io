// Görsel varlıklar (3. paket kabulü): gerçek kareler, AVIF/WebP türevleri, OG görselleri ve simgeler. Sınamalar yalnız
// depodaki dosyaları okur; sharp ya da tarayıcı istemez (CI'da da koşar).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import gorseller, {
  BICIMLER, GENISLIKLER, KOK, OG_BOYUT, OG_SINIRI, OZGUN_SINIRI, SAYFALAR, SIMGELER, bkSvg, icoKabi, manifestDenetle,
  manifestOku, ogSayfasi, resimHtml, turevGenislikleri,
} from '../betikler/gorseller.mjs';

const GORSEL = join(KOK, 'kaynak', 'gorsel');
const manifest = manifestOku();
const oku = (goreli) => readFileSync(join(GORSEL, ...goreli.split('/')));
const geciciler = [];
after(async () => { for (const d of geciciler) await rm(d, { recursive: true, force: true }); });

/** PNG, JPEG, WebP ve AVIF dosyasının piksel ölçüsü (başlıktan). */
function olcu(veri) {
  if (veri.subarray(1, 4).toString('latin1') === 'PNG') return { g: veri.readUInt32BE(16), y: veri.readUInt32BE(20), renk: veri[25] };
  if (veri[0] === 0xff && veri[1] === 0xd8) {
    for (let i = 2; i < veri.length;) {
      const isaret = veri[i + 1];
      const uzunluk = veri.readUInt16BE(i + 2);
      if (isaret >= 0xc0 && isaret <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(isaret)) return { g: veri.readUInt16BE(i + 7), y: veri.readUInt16BE(i + 5) };
      i += 2 + uzunluk;
    }
    throw new Error('JPEG SOF yok');
  }
  if (veri.subarray(0, 4).toString('latin1') === 'RIFF' && veri.subarray(8, 12).toString('latin1') === 'WEBP') {
    const parca = veri.subarray(12, 16).toString('latin1');
    if (parca === 'VP8 ') return { g: veri.readUInt16LE(26) & 0x3fff, y: veri.readUInt16LE(28) & 0x3fff };
    if (parca === 'VP8L') {
      const b = veri.readUInt32LE(21);
      return { g: (b & 0x3fff) + 1, y: ((b >> 14) & 0x3fff) + 1 };
    }
    if (parca === 'VP8X') return { g: veri.readUIntLE(24, 3) + 1, y: veri.readUIntLE(27, 3) + 1 };
  }
  const ispe = veri.indexOf(Buffer.from('ispe'));
  if (veri.subarray(4, 12).toString('latin1') === 'ftypavif' && ispe > 0) return { g: veri.readUInt32BE(ispe + 8), y: veri.readUInt32BE(ispe + 12) };
  throw new Error('bilinmeyen görsel biçimi');
}

const tumKopyalar = manifest.gorseller.flatMap((g) => g.kopyalar.map((k) => ({ g, k })));

describe('kaynak/gorsel/kaynak.json', () => {
  test('şema ve dosyalar geçerli: her özgün ve türev var, boyut ve SHA-256 kayıtla aynı', () => {
    assert.deepEqual(manifestDenetle(manifest), []);
  });

  test('bayat ya da eksik türev derlemeyi durdurur (denetim ayrışmayı yakalar)', () => {
    const kopya = structuredClone(manifest);
    kopya.gorseller[0].kopyalar[0].turevler[0].avif.sha256 = '0'.repeat(64);
    assert.match(manifestDenetle(kopya).join(' | '), /SHA-256 kaynak\.json ile aynı değil/);
    const eksik = structuredClone(manifest);
    eksik.gorseller[0].kopyalar[0].turevler.pop();
    assert.match(manifestDenetle(eksik, { dosyalar: false }).join(' | '), /türev genişlikleri/);
    const altsiz = structuredClone(manifest);
    altsiz.gorseller[0].alt.en = ' ';
    assert.match(manifestDenetle(altsiz, { dosyalar: false }).join(' | '), /en alt metni yok/);
  });

  test('metin dosyaları LF; kaynak.json biçimi sabit (2 boşluk, sonda satır sonu)', () => {
    const ham = readFileSync(join(GORSEL, 'kaynak.json'), 'utf8');
    assert.equal(ham.includes('\r'), false);
    assert.equal(ham, `${JSON.stringify(JSON.parse(ham), null, 2)}\n`);
    for (const d of ['favicon.svg', 'betikler/gorseller.mjs', 'kaynak/gorsel/cekim/tl-kulup.mjs', 'kaynak/gorsel/cekim/kk-kanca/StartupHook.cs']) {
      assert.equal(readFileSync(join(KOK, d), 'utf8').includes('\r'), false, d);
    }
  });
});

describe('gerçek kareler', () => {
  test('TL: gerçek Electron ve GPU\'dan en az 4 yeni 2560x1440 kare (gece maçı, taktik, maç içi, sezon)', () => {
    const tl = manifest.gorseller.filter((g) => g.proje === 'tl');
    assert.deepEqual(['gece maçı', 'taktik', 'maç içi', 'sezon'].filter((k) => !tl.some((g) => g.konu === k)), []);
    for (const g of tl) {
      for (const k of g.kopyalar) {
        const o = olcu(oku(k.ozgun));
        assert.deepEqual([o.g, o.y, k.genislik, k.yukseklik], [2560, 1440, 2560, 1440], `${g.kimlik}-${k.dil}`);
        assert.match(k.kaynak.cekim, /Electron v\d+.*RTX 5070/, `${g.kimlik}-${k.dil}: gerçek Electron + GPU`);
        assert.match(k.kaynak.cekim, /pencere-tasi\.ps1 -Tile/);
        assert.match(k.kaynak.cekim, /örtülme bayrakları/);
        assert.match(k.kaynak.cekim, /--user-data-dir \(release\/win-unpacked\/userdata kullanılmadı\)/);
        assert.match(k.kaynak.tarih, /^2026-12-(19|20)T/, 'yeni kare (bu paket)');
      }
    }
  });

  test('TekTıkla: 4 adım karesi tv-tt.mp4\'ten ffmpeg ile; KolayKur ve TekTıkla gerçek uygulamadan 2x', () => {
    const adimlar = manifest.gorseller.filter((g) => /^tt-adim-\d$/.test(g.kimlik));
    assert.equal(adimlar.length, 4);
    for (const g of adimlar) {
      assert.match(g.kopyalar[0].kaynak.komut, /^ffmpeg -ss [\d.]+ -i media\/tv-tt\.mp4 -frames:v 1 /);
      assert.match(g.altyazi.tr, /^\d\. /, 'adımlar numaralı (gerçek sıra)');
    }
    for (const proje of ['kk', 'tt']) {
      const iki = manifest.gorseller.filter((g) => g.proje === proje && g.kopyalar.some((k) => /2x/.test(k.kaynak.komut) && /192 DPI|DPR 2|deviceScaleFactor 2/.test(k.kaynak.komut)));
      assert.ok(iki.length >= 1, `${proje}: gerçek uygulamadan 2x ekran görüntüsü yok`);
      for (const g of iki) for (const k of g.kopyalar) assert.ok(k.genislik >= 2000, `${g.kimlik}-${k.dil}: 2x genişlik ${k.genislik}`);
    }
  });

  test('her görselde AVIF ve WebP, 480/960/1440/1920/2560 (özgün genişliğe kadar); ölçüler dosyayla aynı', () => {
    let sayi = 0;
    for (const { g, k } of tumKopyalar) {
      assert.deepEqual(k.turevler.map((t) => t.genislik), turevGenislikleri(k.genislik), `${g.kimlik}-${k.dil}`);
      for (const t of k.turevler) {
        for (const b of BICIMLER) {
          const o = olcu(oku(t[b].dosya));
          assert.deepEqual([o.g, o.y], [t.genislik, t.yukseklik], `${t[b].dosya}`);
          sayi += 1;
        }
      }
    }
    assert.ok(sayi >= 100, `türev sayısı ${sayi}`);
    assert.deepEqual(GENISLIKLER, [480, 960, 1440, 1920, 2560]);
  });

  test('TR ve EN alt metni; sürümü yazan altyazı; özgün en çok 1,5 MB; komut, tarih ve sürüm kayıtlı', () => {
    for (const g of manifest.gorseller) {
      assert.ok(g.alt.tr.length >= 40 && g.alt.en.length >= 40, `${g.kimlik}: alt metni kısa`);
      assert.notEqual(g.alt.tr, g.alt.en);
      for (const dil of ['tr', 'en']) assert.match(g.altyazi[dil], /v\d{4}\.\d{4}\.\d|v\d+\.\d+\.\d+/, `${g.kimlik} ${dil}: altyazıda sürüm yok`);
    }
    for (const { g, k } of tumKopyalar) {
      assert.ok(k.bayt <= OZGUN_SINIRI && oku(k.ozgun).length === k.bayt, `${g.kimlik}-${k.dil}: ${k.bayt} B`);
      assert.match(k.kaynak.tarih, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      assert.ok(k.kaynak.komut.length > 20 && k.kaynak.surum.length > 5);
      assert.ok(k.kaynak.turetme?.startsWith('sharp '), `${g.kimlik}-${k.dil}: türetme komutu`);
    }
  });

  test('yalnız gerçek ürün görüntüsü: her kopya bilinen bir çekim yolundan (yapay zekâ, stok, illüstrasyon 0)', () => {
    const yollar = [/^node scripts\/site-capture\/capture\.mjs /, /node kaynak\/gorsel\/cekim\/tl-kulup\.mjs /, /^ffmpeg -ss [\d.]+ -i media\/tv-tt\.mp4 /, /kaynak\/gorsel\/cekim\/kk-kanca/, /kaynak\/gorsel\/cekim\/tt-/];
    for (const { g, k } of tumKopyalar) assert.ok(yollar.some((y) => y.test(k.kaynak.komut)), `${g.kimlik}-${k.dil}: ${k.kaynak.komut}`);
    const metin = JSON.stringify(tumKopyalar.map(({ k }) => k.kaynak)).toLocaleLowerCase('tr');
    for (const yasak of ['midjourney', 'dall-e', 'stable diffusion', 'unsplash', 'shutterstock', 'getty', 'stok görsel', 'illüstrasyon']) assert.equal(metin.includes(yasak), false, yasak);
  });
});

describe('OG görselleri ve simgeler', () => {
  test('sayfa başına 1200x630 OG (ana sayfa ve 3 proje x 2 dil), her biri en çok 200 KB; kök og.jpg yenilendi', () => {
    assert.equal(manifest.og.length, SAYFALAR.length * 2);
    for (const o of manifest.og) {
      const veri = oku(o.dosya);
      assert.deepEqual(olcu(veri), { g: OG_BOYUT.genislik, y: OG_BOYUT.yukseklik }, o.dosya);
      assert.ok(veri.length <= OG_SINIRI, `${o.dosya}: ${veri.length} B`);
      assert.ok(o.alt.length > 30, `${o.dosya}: alt`);
    }
    const kok = readFileSync(join(KOK, 'og.jpg'));
    assert.deepEqual(olcu(kok), { g: 1200, y: 630 });
    assert.ok(kok.length <= OG_SINIRI);
    assert.equal(manifest.kokOg.bayt, kok.length);
  });

  test('OG sayfası: belirteç renkleri, gradyan / gölge / yuvarlak köşe yok, metin kaçışlı', () => {
    const s = ogSayfasi({ tema: 'kapak', baslik: 'A <b>\nB', alan: 'x"y', kareYolu: 'file:///k.png', fontYolu: 'file:///f.woff2', boyut: 'liste' });
    assert.match(s, /background:#FFC42E/);
    assert.match(s, /A &lt;b&gt;<br>B/);
    assert.match(s, /x&quot;y/);
    assert.doesNotMatch(s, /gradient|box-shadow|border-radius|text-shadow|filter:/);
    assert.throws(() => ogSayfasi({ tema: 'mavi', baslik: 'x', alan: 'y', kareYolu: 'k', fontYolu: 'f' }), /OG teması/);
  });

  test('favicon.svg kutusuz "bk", prefers-color-scheme ile iki renk; ICO 16/32/48; 180 ve 512 px opak kare', () => {
    const svg = readFileSync(join(KOK, 'favicon.svg'), 'utf8');
    assert.doesNotMatch(svg, /<rect|<circle|clip-path|Gradient/i, 'kutu ya da gradyan yok');
    assert.match(svg, /path\{fill:#1A1815\}@media \(prefers-color-scheme:dark\)\{path\{fill:#F3F2EE\}\}/);
    assert.equal((svg.match(/<path /g) ?? []).length, 2, 'b ve k');
    const ico = readFileSync(join(KOK, 'favicon.ico'));
    assert.deepEqual([ico.readUInt16LE(2), ico.readUInt16LE(4)], [1, 3]);
    const boyutlar = [0, 1, 2].map((i) => ico[6 + 16 * i]);
    assert.deepEqual(boyutlar, [16, 32, 48]);
    for (const [dosya, boyut] of [['apple-touch-icon.png', 180], ['icon-512.png', 512]]) {
      const o = olcu(readFileSync(join(KOK, dosya)));
      assert.deepEqual([o.g, o.y, o.renk], [boyut, boyut, 2], `${dosya}: ${boyut}x${boyut} RGB (opak)`);
    }
    assert.deepEqual(SIMGELER.map((s) => s.dosya), ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'icon-512.png']);
  });

  test('bkSvg ve icoKabi birim davranışı', () => {
    const g = { upm: 1000, b: { d: 'M0 0H10V10Z', ilerleme: 600, kutu: [0, 0, 550, 700] }, k: { d: 'M0 0H10V10Z', ilerleme: 560, kutu: [0, 0, 530, 700] } };
    const svg = bkSvg({ g, renkler: { acik: '#000', koyu: '#fff' } });
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 (\d+) \1">/);
    assert.match(svg, /translate\(590 0\)/);
    const ico = icoKabi([{ boyut: 16, veri: Buffer.from('a') }, { boyut: 256, veri: Buffer.from('bc') }]);
    assert.deepEqual([ico.readUInt16LE(4), ico[6], ico[22], ico.readUInt32LE(6 + 12), ico.readUInt32LE(22 + 12)], [2, 16, 0, 38, 39]);
  });
});

describe('derleme ve <picture> çıktısı', () => {
  test('derleme adımı türevleri ve OG\'leri özetli adla kopyalar; ctx.gorseller tam', async () => {
    const d = await mkdtemp(join(tmpdir(), 'gorsel-'));
    geciciler.push(d);
    const ctx = await gorseller({ cikti: d });
    const dosyalar = await readdir(join(d, 'gorsel'));
    const beklenen = tumKopyalar.reduce((n, { k }) => n + k.turevler.length * BICIMLER.length, 0);
    assert.equal(dosyalar.length, beklenen);
    for (const f of dosyalar) assert.match(f, /^[a-z0-9-]+-(tr|en|ortak)-\d+\.[0-9a-f]{10}\.(avif|webp)$/);
    assert.equal((await readdir(join(d, 'og'))).length, SAYFALAR.length * 2);
    for (const sayfa of SAYFALAR) {
      for (const dil of ['tr', 'en']) {
        const o = ctx.og[sayfa][dil];
        assert.match(o.gorsel, new RegExp(`^/og/${sayfa}-${dil}\\.[0-9a-f]{10}\\.jpg$`));
        assert.deepEqual([o.genislik, o.yukseklik], [1200, 630]);
      }
    }
    assert.deepEqual(Object.keys(ctx.kareler).sort(), manifest.gorseller.map((g) => g.kimlik).sort());
  });

  test('resim(): AVIF kaynağı, WebP yedeği, width/height, dile göre alt, varsayılan lazy, altyazılı figure', async () => {
    const d = await mkdtemp(join(tmpdir(), 'gorsel-r-'));
    geciciler.push(d);
    const ctx = await gorseller({ cikti: d });
    const tr = String(ctx.resim('tl-gece', { dil: 'tr', boyutlar: '(min-width: 1280px) 50vw, 100vw' }));
    assert.match(tr, /<source type="image\/avif" srcset="\/gorsel\/tl-gece-tr-480\.[0-9a-f]{10}\.avif 480w, .* 2560w" sizes="\(min-width: 1280px\) 50vw, 100vw">/);
    assert.match(tr, /<img src="\/gorsel\/tl-gece-tr-1440\.[0-9a-f]{10}\.webp" srcset="[^"]*2560w" sizes="[^"]+" width="2560" height="1440" alt="Gece maçında [^"]+" loading="lazy" decoding="async">/);
    const en = String(ctx.resim('tl-gece', { dil: 'en', yukle: 'eager', oncelik: 'high', altyazi: true, sinif: 'levha' }));
    assert.match(en, /^<figure class="levha">\n<picture>/);
    assert.match(en, /tl-gece-en-2560\.[0-9a-f]{10}\.avif 2560w/);
    assert.match(en, /alt="A shot in a night match[^"]*" loading="eager" decoding="async" fetchpriority="high">/);
    assert.match(en, /<figcaption>Night match, free camera[^<]*v2026\.1215\.6[^<]*<\/figcaption>\n<\/figure>$/);
    const ortak = String(ctx.resim('tt-adim-1', { dil: 'en' }));
    assert.match(ortak, /tt-adim-1-ortak-960\.[0-9a-f]{10}\.webp" srcset="[^"]*480w, [^"]*960w"/);
    assert.match(ortak, /width="960" height="540"/);
    assert.throws(() => ctx.resim('yok', { dil: 'tr' }), /kaynak\.json'da yok/);
    assert.throws(() => resimHtml(ctx.kareler['tl-gece'], { dil: 'de' }), /dil de/);
    assert.doesNotMatch(tr + en, /onload=|onerror=|style=/);
  });
});
