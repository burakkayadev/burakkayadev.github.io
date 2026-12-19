// Veri anlık görüntüleri sınamaları (2. paket): node --test "sinama/*.test.mjs" (npm test).
// Ağa çıkılmaz: GitHub ve touchline27.com yanıtları sahte fetch ile verilir. FM deposu gizli ve yerel olduğu için
// onu okuyan sınamalar FM yoksa (CI) gerekçesiyle atlanır; yerelde (FM_KOK ya da ../FM) hepsi koşar.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync, constants as zlibSabit } from 'node:zlib';

import { KOK } from '../betikler/derle.mjs';
import {
  EN_AZ_PAS, GOL_KARESI, HZ, KARE, OLAY_TURLERI, SAHA, SURE, bellekDeposuKur, fmDurumu, fmKoku, izCoz, izKodla, kayitMetni,
  sahaKoordinati,
} from '../betikler/motor-kaydi.mjs';
import {
  API, NOT_SAYISI, PROJELER, farklar, githubGetir, projeVerisi, sonDogrulamaMetni, surumleriCek, tokenAl,
} from '../betikler/surumleri-cek.mjs';
import { DIZILISLER, PLAN_DOSYASI, ligDenetle, planSatirlari, siteLigSayisi } from '../betikler/taktik-verisi.mjs';
import {
  ADAYLAR, EN_AZ, KATEGORILER, KIMLIK_DESENI, kimlikDenetle, manifestYolu, surumKarsilastir,
} from '../betikler/winget-katalog.mjs';

const VERI = join(KOK, 'veri');
const veriOku = (ad) => JSON.parse(readFileSync(join(VERI, ad), 'utf8'));
const br = (veri) => brotliCompressSync(veri, { params: { [zlibSabit.BROTLI_PARAM_QUALITY]: 11 } }).length;
const md5 = (veri) => createHash('md5').update(veri).digest('hex');
const ISO_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/;
const FM = fmKoku();
const FM_YOK = existsSync(join(FM, 'src', 'engine', 'sim.js')) ? false : `FM deposu bu makinede yok (${FM}); gizli ve yerel olduğu için yalnız yerelde koşar`;
const SAHTE_TOKEN = 'ghp_SINAMA0123456789abcdefghijklmnopqrstu';

const geciciler = [];
async function geciciKlasor() {
  const yol = await mkdtemp(join(tmpdir(), 'veri-sinama-'));
  geciciler.push(yol);
  return yol;
}
after(async () => {
  for (const yol of geciciler) await rm(yol, { recursive: true, force: true });
});

const jsonYanit = (veri, durum = 200) => ({ ok: durum >= 200 && durum < 300, status: durum, json: async () => veri, text: async () => JSON.stringify(veri) });

/** Anlık görüntüden kurulan sahte GitHub API: projeVerisi'nden geçince aynı veriyi vermeli. */
function sahteApi(anlik, { degistir = null, kayit = null } = {}) {
  const yanitlar = new Map();
  for (const p of PROJELER) {
    const v = structuredClone(anlik.projeler[p.kimlik]);
    if (degistir) degistir(p.kimlik, v);
    yanitlar.set(`/repos/${p.depo}/releases/latest`, {
      id: 1, tag_name: v.son.tag_name, published_at: v.son.published_at, html_url: v.son.html_url, draft: false, prerelease: false,
      assets: v.son.assets.map((a, i) => ({ id: i, ...a, content_type: 'application/octet-stream', download_count: 3, uploader: { login: 'x' } })),
    });
    yanitlar.set(`/repos/${p.depo}/releases?per_page=100&page=1`, [
      { tag_name: 'v0-taslak', name: 'taslak', published_at: null, draft: true, prerelease: false, html_url: 'x', body: 'gizli taslak' },
      ...v.yayinlar.map((y) => ({ ...y, id: 2, draft: false, body: y.body ?? 'eski not' })),
    ]);
  }
  return async (adres, istek) => {
    kayit?.push({ adres, istek });
    const yol = adres.replace(/^https:\/\/api\.github\.com/, '');
    return yanitlar.has(yol) ? jsonYanit(yanitlar.get(yol)) : jsonYanit({ message: 'Not Found' }, 404);
  };
}

describe('veri/*.json genel', () => {
  test('beş anlık görüntü var; LF, sonda satır sonu, geçerli JSON, token deseni 0', () => {
    const adlar = readdirSync(VERI).filter((d) => d.endsWith('.json')).sort();
    assert.deepEqual(adlar, ['motor-kaydi.json', 'oyun.json', 'surumler.json', 'taktik.json', 'winget-katalog.json']);
    for (const ad of adlar) {
      const bayt = readFileSync(join(VERI, ad));
      assert.equal(bayt.includes(13), false, `${ad} CR içeriyor`);
      assert.equal(bayt.at(-1), 10, `${ad} satır sonuyla bitmiyor`);
      JSON.parse(bayt.toString('utf8'));
      assert.doesNotMatch(bayt.toString('utf8'), /gh[opsu]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/, `${ad} token deseni içeriyor`);
    }
  });
});

describe('surumler.json (sürüm künyesi)', () => {
  const anlik = veriOku('surumler.json');

  test('üç projenin son yayını: tag_name, published_at ve dosya başına name/size/digest/browser_download_url', () => {
    assert.equal(anlik.surum, 1);
    assert.match(anlik.sonDogrulama, ISO_Z);
    assert.deepEqual(Object.keys(anlik.projeler), PROJELER.map((p) => p.kimlik));
    for (const p of PROJELER) {
      const v = anlik.projeler[p.kimlik];
      assert.equal(v.depo, p.depo);
      assert.equal(v.ad, p.ad);
      assert.match(v.son.tag_name, /^v\d/);
      assert.match(v.son.published_at, ISO_Z);
      assert.equal(v.son.html_url, `https://github.com/${p.depo}/releases/tag/${v.son.tag_name}`);
      assert.ok(v.son.assets.length > 0, `${p.kimlik}: dosya yok`);
      for (const a of v.son.assets) {
        assert.deepEqual(Object.keys(a), ['name', 'size', 'digest', 'browser_download_url']);
        assert.ok(Number.isSafeInteger(a.size) && a.size > 0, `${a.name}: boyut ${a.size}`);
        assert.match(a.digest, /^sha256:[0-9a-f]{64}$/, `${a.name}: özet`);
        assert.equal(a.browser_download_url, `https://github.com/${p.depo}/releases/download/${v.son.tag_name}/${a.name}`);
      }
      assert.ok(anlik.sonDogrulama >= v.son.published_at, `${p.kimlik}: doğrulama yayından önce`);
    }
  });

  test('yayın listesi yeniden eskiye, tekil; ilk 3 yayında sürüm notu, sonrakilerde yok', () => {
    for (const p of PROJELER) {
      const { son, yayinlar } = anlik.projeler[p.kimlik];
      assert.equal(yayinlar[0].tag_name, son.tag_name);
      assert.equal(new Set(yayinlar.map((y) => y.tag_name)).size, yayinlar.length);
      yayinlar.forEach((y, i) => {
        assert.match(y.published_at, ISO_Z);
        if (i > 0) assert.ok(yayinlar[i - 1].published_at >= y.published_at, `${p.kimlik}: sıra bozuk`);
        assert.equal('body' in y, i < NOT_SAYISI, `${p.kimlik} ${y.tag_name}: sürüm notu`);
        assert.equal(typeof y.prerelease, 'boolean');
      });
    }
  });

  test('projeVerisi API yanıtından yalnız gereken alanları değiştirmeden alır; taslaklar atılır', () => {
    const son = {
      tag_name: 'v2.0.0', published_at: '2026-12-01T10:00:00Z', html_url: 'https://github.com/o/r/releases/tag/v2.0.0', id: 9, author: { login: 'x' },
      assets: [{ id: 1, name: 'A.exe', size: 123, digest: 'sha256:' + 'a'.repeat(64), browser_download_url: 'https://github.com/o/r/releases/download/v2.0.0/A.exe', download_count: 7, label: '' }],
    };
    const liste = [
      { tag_name: 'v1.0.0', name: 'Bir', published_at: '2026-10-01T10:00:00Z', draft: false, prerelease: false, html_url: 'u1', body: 'b1' },
      { tag_name: 'v9.9.9', name: 'Taslak', published_at: null, draft: true, prerelease: false, html_url: 'u9', body: 'gizli' },
      { tag_name: 'v2.0.0', name: 'İki', published_at: '2026-12-01T10:00:00Z', draft: false, prerelease: false, html_url: 'u2', body: 'b2' },
      { tag_name: 'v1.5.0-rc', name: 'Aday', published_at: '2026-11-01T10:00:00Z', draft: false, prerelease: true, html_url: 'u3', body: 'b3' },
      { tag_name: 'v0.9.0', name: 'Eski', published_at: '2026-09-01T10:00:00Z', draft: false, prerelease: false, html_url: 'u4', body: 'b4' },
    ];
    const v = projeVerisi({ ad: 'Örnek', depo: 'o/r' }, son, liste);
    assert.deepEqual(v.son, {
      tag_name: 'v2.0.0', published_at: '2026-12-01T10:00:00Z', html_url: 'https://github.com/o/r/releases/tag/v2.0.0',
      assets: [{ name: 'A.exe', size: 123, digest: 'sha256:' + 'a'.repeat(64), browser_download_url: 'https://github.com/o/r/releases/download/v2.0.0/A.exe' }],
    });
    assert.deepEqual(v.yayinlar.map((y) => y.tag_name), ['v2.0.0', 'v1.5.0-rc', 'v1.0.0', 'v0.9.0']);
    assert.deepEqual(v.yayinlar.map((y) => y.body), ['b2', 'b3', 'b1', undefined]);
    assert.equal(v.yayinlar[1].prerelease, true);
    assert.equal(JSON.stringify(v).includes('gizli'), false);
  });

  test('ağ yokken anlık görüntü kullanılır: dosya değişmez, "Son doğrulama" basılır, hata yok', async () => {
    const dosya = join(await geciciKlasor(), 'surumler.json');
    await copyFile(join(VERI, 'surumler.json'), dosya);
    const once = await readFile(dosya);
    const gunluk = [];
    const sonuc = await surumleriCek({
      dosya, token: null, taban: API, gunluk: (m) => gunluk.push(m), uyari: (m) => gunluk.push(m),
      fetch: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); },
    });
    assert.equal(sonuc.durum, 'anlik');
    assert.deepEqual(await readFile(dosya), once);
    assert.match(sonDogrulamaMetni(anlik.sonDogrulama), /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/);
    assert.ok(gunluk.includes(`Son doğrulama: ${sonDogrulamaMetni(anlik.sonDogrulama)}`), gunluk.join(' | '));
  });

  test('anlık görüntü de yoksa hata verir (bölüm basılmaz)', async () => {
    const dosya = join(await geciciKlasor(), 'yok.json');
    await assert.rejects(
      surumleriCek({ dosya, token: null, taban: API, gunluk: () => {}, uyari: () => {}, fetch: async () => { throw new TypeError('fetch failed'); } }),
      /anlık görüntü de yok/,
    );
    assert.equal(existsSync(dosya), false);
  });

  test('token yalnız Authorization başlığında: dosyaya, günlüğe ve hata metnine girmez', async () => {
    const dosya = join(await geciciKlasor(), 'surumler.json');
    const istekler = [];
    const gunluk = [];
    const sonuc = await surumleriCek({
      dosya, token: SAHTE_TOKEN, taban: API, fetch: sahteApi(anlik, { kayit: istekler }), simdi: () => new Date('2026-12-20T08:00:00Z'),
      gunluk: (m) => gunluk.push(m), uyari: (m) => gunluk.push(m),
    });
    assert.equal(sonuc.durum, 'yazildi');
    assert.equal(istekler.length, PROJELER.length * 2);
    for (const { istek } of istekler) assert.equal(istek.headers.authorization, `Bearer ${SAHTE_TOKEN}`);
    const metin = await readFile(dosya, 'utf8');
    assert.deepEqual(JSON.parse(metin).projeler, anlik.projeler);
    assert.equal(JSON.parse(metin).sonDogrulama, '2026-12-20T08:00:00Z');
    assert.equal(metin.includes(SAHTE_TOKEN), false);
    assert.equal(gunluk.join('\n').includes(SAHTE_TOKEN), false);
    // Yanıt gövdesi token'ı geri yansıtsa bile hata metnine girmez.
    const yansit = async (_adres, istek) => ({ ok: false, status: 401, json: async () => ({ message: istek.headers.authorization }), text: async () => istek.headers.authorization });
    const uyarilar = [];
    const anlikSonuc = await surumleriCek({ dosya, token: SAHTE_TOKEN, taban: API, fetch: yansit, gunluk: (m) => uyarilar.push(m), uyari: (m) => uyarilar.push(m) });
    assert.equal(anlikSonuc.durum, 'anlik');
    assert.match(uyarilar.join('\n'), /GitHub API 401/);
    assert.equal(uyarilar.join('\n').includes(SAHTE_TOKEN), false);
    await assert.rejects(surumleriCek({ dosya, kip: 'denetle', token: SAHTE_TOKEN, taban: API, fetch: yansit, gunluk: () => {} }), (hata) => !hata.message.includes(SAHTE_TOKEN));
    await assert.rejects(githubGetir('/x', { token: SAHTE_TOKEN, fetch: async () => { throw new Error(`bağlantı koptu ${SAHTE_TOKEN}`); } }), (hata) => !hata.message.includes(SAHTE_TOKEN));
    assert.equal(tokenAl({}), null);
    assert.equal(tokenAl({ GITHUB_TOKEN: 'b' }), 'b');
    assert.equal(tokenAl({ GH_TOKEN: 'a', GITHUB_TOKEN: 'b' }), 'a');
  });

  test('denetle kipi: canlı veri aynıysa AYNI, ayrışırsa FARKLI ve yolları; degisince kipi aynıysa yazmaz', async () => {
    const dosya = join(await geciciKlasor(), 'surumler.json');
    await copyFile(join(VERI, 'surumler.json'), dosya);
    const once = await readFile(dosya);
    const sessiz = { gunluk: () => {}, uyari: () => {}, token: null, taban: API };
    assert.equal((await surumleriCek({ dosya, kip: 'denetle', fetch: sahteApi(anlik), ...sessiz })).durum, 'ayni');
    const farkli = await surumleriCek({ dosya, kip: 'denetle', fetch: sahteApi(anlik, { degistir: (k, v) => { if (k === 'kk') v.son.assets[0].size += 1; } }), ...sessiz });
    assert.equal(farkli.durum, 'farkli');
    assert.deepEqual(farkli.farklar, ['/kk/son/assets/0/size']);
    assert.equal((await surumleriCek({ dosya, kip: 'degisince', fetch: sahteApi(anlik), ...sessiz })).durum, 'ayni');
    assert.deepEqual(await readFile(dosya), once);
    assert.deepEqual(farklar({ a: [1, 2] }, { a: [1, 3], b: 1 }), ['/a/1', '/b']);
  });
});

describe('motor-kaydi.json (motor çizimi ve tekrar)', () => {
  const metin = readFileSync(join(VERI, 'motor-kaydi.json'), 'utf8');
  const k = JSON.parse(metin);
  const numaralar = k.takimlar.map((t) => new Set(t.oyuncular.map((o) => o.no)));

  test('20 sn × 10 Hz, 22 oyuncu ve top, 0,1 m; motor sürümü, tarih ve tohum kayıtlı', () => {
    assert.equal(k.surum, 1);
    assert.deepEqual([k.hz, k.sure, k.kare], [HZ, SURE, KARE]);
    assert.deepEqual([HZ, SURE, KARE], [10, 20, 200]);
    assert.deepEqual(k.saha, { ...SAHA });
    assert.equal(k.saha.birim, 0.1);
    assert.equal(k.motor.ad, 'TOUCHLINE 27 MatchSim');
    assert.match(k.motor.surum, /^\d{4}\.\d{4}\.\d+(\+[0-9a-f]{8})?$/);
    assert.match(k.motor.tarih, ISO);
    assert.match(k.motor.kaynak, /^[0-9a-f]{40}$/);
    assert.ok(Number.isSafeInteger(k.tohum) && k.tohum > 0);
    assert.equal(k.kulupler, 'kurgusal');
    assert.equal(k.takimlar.length, 2);
    k.takimlar.forEach((t, taraf) => {
      assert.equal(t.taraf, taraf);
      assert.equal(t.oyuncular.length, 11);
      assert.equal(numaralar[taraf].size, 11, 'forma numaraları tekil değil');
      assert.equal(t.oyuncular.filter((o) => o.mevki === 'GK').length, 1);
      for (const o of t.oyuncular) assert.ok(Number.isInteger(o.no) && o.no >= 1 && o.no <= 99);
    });
    assert.equal(k.iz.oyuncular.length, 22);
    for (const iz of k.iz.oyuncular) {
      assert.equal(iz.length, KARE * 2);
      assert.ok(iz.every(Number.isInteger));
    }
    assert.equal(k.iz.top.length, KARE * 3);
    assert.ok(k.iz.top.every(Number.isInteger));
  });

  test('hareket fiziksel sınırlarda: oyuncu kare başına en çok 1,2 m, top 4,5 m; konumlar saha çevresinde', () => {
    for (const iz of k.iz.oyuncular) {
      const kareler = izCoz(iz, 2);
      for (let i = 0; i < kareler.length; i += 1) {
        const [x, y] = kareler[i];
        assert.ok(x >= -60 && x <= SAHA.boy + 60 && y >= -60 && y <= SAHA.en + 60, `konum ${x},${y}`);
        if (i) assert.ok(Math.hypot(x - kareler[i - 1][0], y - kareler[i - 1][1]) <= 12, `adım ${i}`);
      }
    }
    const top = izCoz(k.iz.top, 3);
    for (let i = 1; i < top.length; i += 1) {
      assert.ok(Math.hypot(top[i][0] - top[i - 1][0], top[i][1] - top[i - 1][1]) <= 45, `top adımı ${i}`);
      assert.ok(top[i][2] >= 0 && top[i][2] <= 300);
    }
  });

  test('gol 180. karede, sağ kalede; atakta en az 6 isabetli pas; olaylar geçerli ve sıralı', () => {
    assert.equal(k.gol.kare, GOL_KARESI);
    assert.ok(numaralar[k.gol.taraf].has(k.gol.no));
    assert.ok(k.atak.pas >= EN_AZ_PAS, `atakta ${k.atak.pas} pas`);
    assert.ok(k.atak.kare >= 0 && k.atak.kare < k.gol.kare);
    const [x, y] = izCoz(k.iz.top, 3)[k.gol.kare];
    assert.ok(x >= SAHA.boy && Math.abs(y - SAHA.en / 2) <= 37, `gol anında top ${x},${y}: gol atan takım sağa hücum etmeli`);
    k.olaylar.forEach((o, i) => {
      assert.ok(OLAY_TURLERI.includes(o.tur), o.tur);
      assert.ok(Number.isInteger(o.kare) && o.kare >= 0 && o.kare < KARE);
      if (i) assert.ok(k.olaylar[i - 1].kare <= o.kare, 'olaylar sıralı değil');
      assert.ok(numaralar[o.taraf].has(o.no), `olay ${i}: ${o.no} numara ${o.taraf}. takımda yok`);
      if ('kime' in o) assert.ok(numaralar[o.taraf].has(o.kime));
    });
    assert.ok(k.olaylar.some((o) => o.tur === 'gol' && o.kare === k.gol.kare && o.taraf === k.gol.taraf && o.no === k.gol.no));
    const paslar = k.olaylar.filter((o) => ['pas', 'ara-pasi', 'uzun-top', 'orta', 'tac'].includes(o.tur) && o.taraf === k.gol.taraf && o.kare >= k.atak.kare && o.kare <= k.gol.kare);
    assert.ok(paslar.length >= EN_AZ_PAS, `pencerede ${paslar.length} pas olayı`);
  });

  test('brotli boyutu en çok 15 KB; kayitMetni aynı baytları yeniden üretir', () => {
    assert.ok(br(Buffer.from(metin)) <= 15_000, `br ${br(Buffer.from(metin))} B`);
    assert.equal(kayitMetni(k), metin);
  });

  test('izKodla / izCoz birbirinin tersi; sahaKoordinati gol yönüne çevirir', () => {
    const kareler = [[10, 20, 0], [12, 19, 3], [12, 19, 3], [-5, 700, 0]];
    assert.deepEqual(izKodla(kareler), [10, 20, 0, 2, -1, 3, 0, 0, 0, -17, 681, -3]);
    assert.deepEqual(izCoz(izKodla(kareler), 3), kareler);
    assert.throws(() => izKodla([[1.5, 2]]), /tamsayı/);
    assert.throws(() => izCoz([1, 2, 3], 2), /katı değil/);
    assert.deepEqual(sahaKoordinati(52.5, 34, 1), [1050, 0]);
    assert.deepEqual(sahaKoordinati(-52.5, -34, 1), [0, 680]);
    assert.deepEqual(sahaKoordinati(52.5, 34, -1), [0, 680]);
    assert.deepEqual(sahaKoordinati(0, 0, -1), [525, 340]);
  });

  test('aynı tohumla iki koşu aynı md5; FM yalnız içe aktarılır (git status önce ve sonra boş)', { skip: FM_YOK, timeout: 300_000 }, async (t) => {
    const once = fmDurumu(FM);
    if (once !== '') {
      t.skip('FM çalışma ağacı şu an temiz değil (başka bir iş sürüyor); betik bu durumda koşmayı reddeder');
      return;
    }
    const klasor = await geciciKlasor();
    const kos = (ad) => spawnSync(process.execPath, [join(KOK, 'betikler', 'motor-kaydi.mjs'), '--tohum', String(k.tohum), '--cikti', join(klasor, ad), '--fm', FM], { encoding: 'utf8', timeout: 240_000 });
    const a = kos('a.json');
    const b = kos('b.json');
    assert.equal(a.status, 0, a.stderr);
    assert.equal(b.status, 0, b.stderr);
    const ma = md5(readFileSync(join(klasor, 'a.json')));
    assert.equal(ma, md5(readFileSync(join(klasor, 'b.json'))));
    assert.equal(fmDurumu(FM), '');
    const yeni = JSON.parse(readFileSync(join(klasor, 'a.json'), 'utf8'));
    t.diagnostic(`iki koşu md5 ${ma}; FM motor kaynağı ${yeni.motor.kaynak.slice(0, 12)}, kayıttaki ${k.motor.kaynak.slice(0, 12)}`);
    // Motor kaynağı kayıttakiyle aynıysa depodaki dosya bayt bayt yeniden üretilir.
    if (yeni.motor.kaynak === k.motor.kaynak) assert.equal(ma, md5(metin));
  });
});

describe('taktik.json ve oyun.json', () => {
  const taktik = veriOku('taktik.json');
  const oyun = veriOku('oyun.json');

  test('6 oyun anlayışı (oyundaki ad ve sırayla), 3 diziliş × 11 yuva, mevki adları TR/EN', () => {
    assert.deepEqual(taktik.planlar.map((p) => p.tr), ['Dengeli', 'Hücum', 'Kontra atak', 'Yüksek pres', 'Topa sahip ol', 'Otobüsü çek']);
    for (const p of taktik.planlar) {
      assert.deepEqual(Object.keys(p), ['kimlik', 'tr', 'en', 'dTr', 'dEn', 'ins']);
      for (const alan of ['tr', 'en', 'dTr', 'dEn']) assert.ok(typeof p[alan] === 'string' && p[alan].length > 0);
      assert.deepEqual(Object.keys(p.ins), ['tempo', 'press', 'line', 'passing', 'width', 'hardness']);
      assert.ok(Object.values(p.ins).every((v) => Number.isInteger(v) && v >= 1 && v <= 5));
    }
    assert.deepEqual(taktik.dizilisler.map((d) => d.ad), [...DIZILISLER]);
    for (const d of taktik.dizilisler) {
      assert.equal(d.yuvalar.length, 11);
      assert.equal(d.yuvalar[0][0], 'GK');
      for (const [m, u, v] of d.yuvalar) {
        assert.ok(u >= 0 && u <= 1 && v >= -1 && v <= 1, `${d.ad} ${m}`);
        assert.ok(taktik.mevkiler[m], `${m} adı yok`);
      }
    }
    for (const ad of Object.values(taktik.mevkiler)) assert.deepEqual(Object.keys(ad), ['tr', 'en', 'trAd', 'enAd']);
    assert.equal(taktik.kaynak.planlar, `${PLAN_DOSYASI}:11-16`);
    assert.match(taktik.kaynak.ozet, /^sha256:[0-9a-f]{64}$/);
  });

  test('planlar src/game/squad-build.js:11-16 ile birebir; yuvalar ve mevki adları FM ile aynı', { skip: FM_YOK }, async () => {
    const { planlar, satirlar } = planSatirlari(readFileSync(join(FM, PLAN_DOSYASI), 'utf8'));
    assert.deepEqual(taktik.planlar, planlar);
    assert.equal(taktik.kaynak.ozet, `sha256:${createHash('sha256').update(satirlar).digest('hex')}`);
    bellekDeposuKur();
    const tak = await import(pathToFileURL(join(FM, 'src', 'game', 'tactics.js')).href);
    const dil = await import(pathToFileURL(join(FM, 'src', 'i18n', 'index.js')).href);
    for (const d of taktik.dizilisler) assert.deepEqual(d.yuvalar, JSON.parse(JSON.stringify(tak.FORMATIONS[d.ad])));
    for (const [m, ad] of Object.entries(taktik.mevkiler)) {
      assert.deepEqual(ad, { tr: tak.POS_SHORT[m], en: dil.POS_SHORT_EN[m], trAd: tak.POS_LABEL[m], enAd: dil.POS_LABEL_EN[m] });
    }
  });

  test('planSatirlari sözleşmesi: PLANS satırları kayarsa ya da eksilirse durur', () => {
    const asil = [
      '// 1', '// 2', '// 3', '// 4', '// 5', '// 6', '// 7', '// 8', '// 9', 'export const PLANS = {',
      ...['a', 'b', 'c', 'd', 'e', 'f'].map((k) => `  ${k}: { tr: 'T${k}', en: 'E${k}', dTr: 'x', dEn: 'y', ins: { tempo: 3 } },`), '};',
    ].join('\n');
    assert.equal(planSatirlari(asil).planlar.length, 6);
    assert.deepEqual(planSatirlari(asil).planlar[0], { kimlik: 'a', tr: 'Ta', en: 'Ea', dTr: 'x', dEn: 'y', ins: { tempo: 3 } });
    assert.throws(() => planSatirlari(`// ek satır\n${asil}`), /satırlarda değil/);
    assert.throws(() => planSatirlari(asil.replace("en: 'Ec', ", '')), /metin değil/);
  });

  test('oyun.json lig sayısı oyunun verisinden; touchline27.com ile aynı (tarihli denetim)', () => {
    assert.equal(oyun.kaynak.dosya, 'src/data/leagues.js');
    assert.match(oyun.kaynak.commit, /^[0-9a-f]{40}$/);
    for (const alan of ['lig', 'ligKadin', 'ulke', 'kulup']) assert.ok(Number.isSafeInteger(oyun[alan]) && oyun[alan] >= 0, alan);
    assert.ok(oyun.ligKadin <= oyun.lig);
    assert.equal(oyun.site.adres, 'https://touchline27.com/');
    assert.match(oyun.site.denetim, ISO_Z);
    assert.equal(oyun.site.lig, oyun.lig, `touchline27.com ${oyun.site.lig}, oyun ${oyun.lig}`);
    assert.equal(oyun.site.uyusuyor, true);
    assert.equal(ligDenetle(oyun), null);
  });

  test('lig sayısı farklıysa ya da denetlenemediyse uyarı verilir', () => {
    assert.match(ligDenetle({ lig: 41, site: { lig: 33 } }), /Lig sayısı farklı: oyunun verisinde 41, touchline27\.com'da 33/);
    assert.match(ligDenetle({ lig: 41, site: { lig: null } }), /denetlenemedi/);
    assert.deepEqual(siteLigSayisi('<p>41 lig, 736 kulüp</p><meta content="41 lig ve 21 ülke"> 41 ligde'), { lig: 41, degerler: [41], tutarli: true });
    assert.deepEqual(siteLigSayisi('33 lig ... 41 lig ... 41 Lig'), { lig: 41, degerler: [41, 33], tutarli: false });
    assert.deepEqual(siteLigSayisi('lig yok'), { lig: null, degerler: [], tutarli: false });
  });

  test('oyun.json sayıları FM\'deki etkin liglerle aynı', { skip: FM_YOK }, async () => {
    const { LEAGUES } = await import(pathToFileURL(join(FM, 'src', 'data', 'leagues.js')).href);
    const etkin = LEAGUES.filter((l) => l.active);
    assert.equal(oyun.lig, etkin.length);
    assert.equal(oyun.ligKadin, etkin.filter((l) => l.gender === 'F').length);
    assert.equal(oyun.ulke, new Set(etkin.map((l) => l.countryCode)).size);
    assert.equal(oyun.kulup, etkin.reduce((n, l) => n + (Number(l.clubCount) || 0), 0));
  });
});

describe('winget-katalog.json (kurulum listesi)', () => {
  const katalog = veriOku('winget-katalog.json');

  test('en az 30 tekil kimlik; her birinin winget-pkgs manifest yolu ve denetlenen sürümü var; denetim tarihli', () => {
    assert.ok(katalog.paketler.length >= EN_AZ, `${katalog.paketler.length} kimlik`);
    assert.equal(new Set(katalog.paketler.map((p) => p.kimlik.toLowerCase())).size, katalog.paketler.length);
    for (const p of katalog.paketler) {
      assert.deepEqual(Object.keys(p), ['kimlik', 'ad', 'kategori', 'yol', 'surum']);
      assert.match(p.kimlik, KIMLIK_DESENI);
      assert.equal(p.yol, manifestYolu(p.kimlik));
      assert.match(p.surum, /^\d/);
      assert.ok(KATEGORILER.includes(p.kategori), p.kategori);
      assert.ok(p.ad.length > 0);
    }
    assert.equal(katalog.denetim.depo, 'microsoft/winget-pkgs');
    assert.match(katalog.denetim.commit, /^[0-9a-f]{40}$/);
    assert.match(katalog.denetim.tarih, ISO_Z);
    assert.equal(katalog.denetim.dogrulanan, katalog.paketler.length);
    assert.ok(katalog.denetim.aday >= katalog.denetim.dogrulanan);
  });

  test('katalog brotli ile en çok 4 KB (ada bütçesi); aday listesi tekil ve kategorileri geçerli', () => {
    const bayt = readFileSync(join(VERI, 'winget-katalog.json'));
    assert.ok(br(bayt) <= 4_000, `br ${br(bayt)} B`);
    assert.equal(new Set(ADAYLAR.map(([k]) => k.toLowerCase())).size, ADAYLAR.length);
    for (const [kimlik, ad, kategori] of ADAYLAR) {
      assert.match(kimlik, KIMLIK_DESENI);
      assert.ok(ad && KATEGORILER.includes(kategori), kimlik);
    }
  });

  test('manifestYolu ve sürüm sıralaması', () => {
    assert.equal(manifestYolu('Mozilla.Firefox'), 'manifests/m/Mozilla/Firefox');
    assert.equal(manifestYolu('Notepad++.Notepad++'), 'manifests/n/Notepad++/Notepad++');
    assert.equal(manifestYolu('7zip.7zip'), 'manifests/7/7zip/7zip');
    assert.equal(manifestYolu('Python.Python.3.14'), 'manifests/p/Python/Python/3/14');
    assert.throws(() => manifestYolu('TekParca'), /geçersiz/);
    assert.throws(() => manifestYolu('a/b.c'), /geçersiz/);
    assert.deepEqual(['1.9', '1.10.0', '1.2', '10.0', '2.0-beta'].sort(surumKarsilastir).reverse(), ['10.0', '2.0-beta', '1.10.0', '1.9', '1.2']);
  });

  test('kimlikDenetle: installer manifesti olan sürüm klasörü geçer; olmayan ya da 404 düşer', async () => {
    const agac = {
      'manifests/a/Ac/Bc': [{ type: 'dir', name: '1.2.0' }, { type: 'dir', name: '1.10.0' }, { type: 'dir', name: 'ESR' }, { type: 'file', name: 'x' }],
      'manifests/a/Ac/Bc/1.10.0': [{ name: 'Ac.Bc.installer.yaml' }, { name: 'Ac.Bc.yaml' }],
      'manifests/a/Ac/Bos': [{ type: 'dir', name: '3.0' }],
      'manifests/a/Ac/Bos/3.0': [{ name: 'Baska.installer.yaml' }],
    };
    const istekler = [];
    const fetch = async (adres) => {
      istekler.push(adres);
      const m = /\/contents\/(.+)\?ref=abc$/.exec(adres);
      const yol = m && decodeURIComponent(m[1]);
      return yol && agac[yol] ? jsonYanit(agac[yol]) : jsonYanit({ message: 'Not Found' }, 404);
    };
    assert.deepEqual(await kimlikDenetle('Ac.Bc', { ref: 'abc', fetch, token: null }), { kimlik: 'Ac.Bc', yol: 'manifests/a/Ac/Bc', surum: '1.10.0' });
    assert.match((await kimlikDenetle('Ac.Bos', { ref: 'abc', fetch, token: null })).hata, /manifest yok/);
    assert.match((await kimlikDenetle('Ac.Yok', { ref: 'abc', fetch, token: null })).hata, /GitHub API 404/);
    assert.ok(istekler.every((a) => a.startsWith('https://api.github.com/repos/microsoft/winget-pkgs/contents/')));
  });
});
