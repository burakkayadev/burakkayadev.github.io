#!/usr/bin/env node
// Motor kaydı: TOUCHLINE 27 maç motorunun (MatchSim, src/engine/sim.js) tohumlu bir maçından 20 sn'lik gol
// kaydı (şartname bölüm 1 "İmza 1", 2. paket kabulü). Kapak çizimi (4. paket, Douglas-Peucker) ve TL sayfasındaki
// tekrar oynatıcısı (6. paket) bu dosyayı okur.
//
//   node betikler/motor-kaydi.mjs                  tohum 1'den aranır, veri/motor-kaydi.json yazılır
//   node betikler/motor-kaydi.mjs --tohum 3        yalnız bu tohum (kayıttaki tohumla yeniden üretim)
//   node betikler/motor-kaydi.mjs --cikti <dosya>  başka dosyaya yazar (sınama, karşılaştırma)
//   node betikler/motor-kaydi.mjs --fm <FM kökü>   FM deposu (varsayılan: FM_KOK ortam değişkeni, yoksa ../FM)
//
// FM deposu yalnız içe aktarılır (import), hiçbir dosyasına yazılmaz. Koşudan önce ve sonra
// `git status --porcelain` boş olmalıdır; değilse betik yazmadan 1 ile çıkar. FM gizli ve yerel bir depo
// olduğu için kayıt yalnız yerelde yenilenir; CI üretmez, depodaki anlık görüntüyü kullanır.
//
// Maç: iki kurgusal kulüp, oyunun kendi kadro üreticisiyle (src/data/generate.js buildClubWithSquad, boş kaynak
// kadro: oyuncular üretilir, gerçek kulüp ve gerçek oyuncu yok). Ev 4-3-3 "Topa sahip ol", deplasman 4-2-3-1
// "Dengeli"; talimatlar oyundaki PLANS'tan, oyunun uyguladığı biçimde ({ ...defaultInstructions(), ...ins }).
//
// Gol seçimi (şartname "Açık kararlar: Kapak golü"): maçtaki ilk gol ki
//   - kendi kalesine değil, penaltı ya da serbest vuruştan değil, VAR'da iptal edilmemiş;
//   - golü atan takım aynı top sahipliğinde, golden önceki 18 sn içinde en az 6 isabetli pas yapmış;
//   - pencere (golden 18 sn önce, 2 sn sonra) aynı devrede; iki takımda 11'er oyuncu, oyuncu değişikliği yok.
// Tohum 1'den başlayarak ilk uygun maç kullanılır ve tohum kaydedilir.
//
// Biçim (sürüm 1):
//   Saha 105 × 68 m, birim 0,1 m (tamsayı desimetre). Gol atan takım soldan sağa hücum eder (x artar); y aşağı
//   doğru artar (SVG ile aynı yön). x: 0 sol kale çizgisi, 1050 sağ kale çizgisi; y: 0 üst taç, 680 alt taç
//   çizgisi. Top ağdayken ya da oyuncu çizgi dışındayken değerler bu aralığın biraz dışına taşabilir.
//   10 Hz, 200 kare (0,0 ile 19,9 sn); gol 180. karede (18,0 sn).
//   iz.oyuncular: 22 dizi; önce taraf 0'ın 11 oyuncusu, sonra taraf 1'in (takimlar[].oyuncular sırasıyla).
//   Her dizi [x0, y0, dx1, dy1, ...]: ilk kare mutlak, sonrakiler bir önceki kareye göre farktır (izCoz).
//   iz.top: [x0, y0, z0, dx1, dy1, dz1, ...]; z topun yerden yüksekliği.
//   olaylar: kare sırasıyla { kare, tur, taraf, no, kime? }. tur: pas | ara-pasi | uzun-top | orta | tac | sut |
//   kafa | vole | rovasata | gol | top-kazanma. no forma numarasıdır; kime, pasın hedeflendiği oyuncunun numarası.
// Belirlenimcilik: motorun rastgeleliği tohumludur; kayıttaki tarih "şimdi" değil, motor kaynağının commit
// tarihidir. Aynı FM kaynağı ve aynı tohumla iki koşu bayt bayt aynı dosyayı (aynı md5) verir.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// derle.mjs içe aktarılırken Node sürümü package.json engines.node'a göre denetlenir (desteklenmeyen sürümde hata).
import { KOK } from './derle.mjs';
import { yerelSaat } from './surumleri-cek.mjs';

export const VARSAYILAN_CIKTI = join(KOK, 'veri', 'motor-kaydi.json');
export const KAYIT_SURUMU = 1;
export const HZ = 10;
export const SURE = 20;
export const KARE = HZ * SURE;
export const GOL_KARESI = 180;
export const EN_AZ_PAS = 6;
export const SAHA = Object.freeze({ boy: 1050, en: 680, birim: 0.1 });
export const OLAY_TURLERI = Object.freeze(['pas', 'ara-pasi', 'uzun-top', 'orta', 'tac', 'sut', 'kafa', 'vole', 'rovasata', 'gol', 'top-kazanma']);

const TOHUM_BASI = 1;
const TOHUM_SON = 400;
const KADRO_TOHUMU = 2027;
const KULUPLER = Object.freeze([
  { id: 'kurgu-ev', dizilis: '4-3-3', plan: 'possession', itibar: 74 },
  { id: 'kurgu-dep', dizilis: '4-2-3-1', plan: 'balanced', itibar: 74 },
]);
const PAS_TURU = Object.freeze({ ground: 'pas', through: 'ara-pasi', lofted: 'uzun-top', cross: 'orta', throw: 'tac' });
const SUT_TURU = Object.freeze({ open: 'sut', header: 'kafa', volley: 'vole', bicycle: 'rovasata' });
const DURAN_TOP = new Set(['penalty', 'freekick', 'fk', 'directfk', 'direct_fk']);

/** Kare dizisini ([[x, y(, z)], ...], tamsayı) ilk kare mutlak, sonrakiler fark olacak biçimde düzleştirir. */
export function izKodla(kareler) {
  const cikti = [];
  kareler.forEach((kare, i) => {
    kare.forEach((deger, j) => {
      if (!Number.isInteger(deger)) throw new Error(`İz değeri tamsayı değil: ${deger}`);
      cikti.push(i === 0 ? deger : deger - kareler[i - 1][j]);
    });
  });
  return cikti;
}

/** izKodla'nın tersi: düz fark dizisinden boyut (2 ya da 3) elemanlı kareler. */
export function izCoz(dizi, boyut = 2) {
  if (dizi.length % boyut !== 0) throw new Error(`İz uzunluğu ${dizi.length}, ${boyut}'nin katı değil`);
  const kareler = [];
  for (let i = 0; i < dizi.length; i += boyut) {
    const onceki = kareler[kareler.length - 1];
    kareler.push(Array.from({ length: boyut }, (_, j) => (onceki ? onceki[j] : 0) + dizi[i + j]));
  }
  return kareler;
}

/** Desimetreye çevirir: gol atan takım +x yönüne hücum eder (yon = -1 ise 180° döndürülür), y aşağı doğru artar. */
export function sahaKoordinati(x, y, yon, { yariBoy = 52.5, yariEn = 34 } = {}) {
  return [Math.round((yon * x + yariBoy) * 10), Math.round((yariEn - yon * y) * 10)];
}

/** JSON metni: üst düzey anahtarlar ve her iz ile her olay ayrı satırda (okunur fark, küçük dosya). */
export function kayitMetni(kayit) {
  const satirlar = ['{'];
  const anahtarlar = Object.keys(kayit);
  anahtarlar.forEach((anahtar, i) => {
    const virgul = i < anahtarlar.length - 1 ? ',' : '';
    const deger = kayit[anahtar];
    if (anahtar === 'iz') {
      satirlar.push('"iz":{"oyuncular":[');
      deger.oyuncular.forEach((iz, j) => satirlar.push(`${JSON.stringify(iz)}${j < deger.oyuncular.length - 1 ? ',' : ''}`));
      satirlar.push(`],"top":${JSON.stringify(deger.top)}}${virgul}`);
    } else if (anahtar === 'olaylar' || anahtar === 'takimlar') {
      satirlar.push(`${JSON.stringify(anahtar)}:[`);
      deger.forEach((o, j) => satirlar.push(`${JSON.stringify(o)}${j < deger.length - 1 ? ',' : ''}`));
      satirlar.push(`]${virgul}`);
    } else {
      satirlar.push(`${JSON.stringify(anahtar)}:${JSON.stringify(deger)}${virgul}`);
    }
  });
  satirlar.push('}');
  return `${satirlar.join('\n')}\n`;
}

// --- FM deposu -----------------------------------------------------------------------------

export function fmKoku(arg) {
  return resolve(arg ?? process.env.FM_KOK ?? join(KOK, '..', 'FM'));
}

/** FM deposunda salt okunur git komutu (isteğe bağlı kilitler kapalı: dizin dosyası da yazılmaz). */
export function fmGit(fm, ...arg) {
  return execFileSync('git', ['-C', fm, '--no-optional-locks', ...arg], {
    encoding: 'utf8',
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}
const git = fmGit;

/** `git status --porcelain` çıktısı; boş metin temiz çalışma ağacıdır. */
export function fmDurumu(fm) {
  return git(fm, 'status', '--porcelain');
}

/** Oyun modülleri dil seçimini localStorage'dan okur: bellekte duran, diske yazmayan bir yerine koyma kurar. */
export function bellekDeposuKur() {
  const bellek = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: (k) => (bellek.has(k) ? bellek.get(k) : null),
      setItem: (k, v) => bellek.set(k, String(v)),
      removeItem: (k) => bellek.delete(k),
    },
  });
}

/**
 * Motor sürümü ve tarihi. kaynak: yüklenen FM dosyalarına dokunan son commit. Bu commit, package.json'daki
 * sürümü koyan commit'in atası (ya da kendisi) ise motor o sürümle aynıdır: tarih sürüm commit'inin tarihidir.
 * Değilse sürümden sonra değişmiş demektir: sürüme +<kısa commit> eklenir, tarih kaynak commit'inin tarihidir.
 */
function motorBilgisi(fm, dosyalar) {
  const surum = JSON.parse(readFileSync(join(fm, 'package.json'), 'utf8')).version;
  const [kaynak, kaynakTarihi] = git(fm, 'log', '-1', '--format=%H%n%cI', '--', ...dosyalar).split('\n');
  const [surumCommit, surumTarihi] = git(fm, 'log', '-1', '--format=%H%n%cI', `-S"version": "${surum}"`, '--', 'package.json').split('\n');
  if (!/^[0-9a-f]{40}$/.test(kaynak ?? '')) throw new Error('Motor kaynağının commit\'i bulunamadı');
  const ata = surumCommit && spawnSync('git', ['-C', fm, 'merge-base', '--is-ancestor', kaynak, surumCommit], { stdio: 'ignore' }).status === 0;
  return ata
    ? { ad: 'TOUCHLINE 27 MatchSim', surum, tarih: surumTarihi, kaynak }
    : { ad: 'TOUCHLINE 27 MatchSim', surum: `${surum}+${kaynak.slice(0, 8)}`, tarih: kaynakTarihi, kaynak };
}

/** FM modüllerini yükler; yüklenen her FM dosyasını (göreli, / ile) listeler. */
async function motoruYukle(fm) {
  const onEk = pathToFileURL(fm).href.replace(/\/?$/, '/');
  const yuklenen = new Set();
  registerHooks({
    resolve(belirtec, baglam, sonraki) {
      const sonuc = sonraki(belirtec, baglam);
      if (sonuc.url.startsWith(onEk)) yuklenen.add(sonuc.url);
      return sonuc;
    },
  });
  bellekDeposuKur();
  const yukle = (yol) => import(new URL(yol, onEk).href);
  const [sim, uretec, arac, taktik, kadro] = await Promise.all([
    yukle('src/engine/sim.js'),
    yukle('src/data/generate.js'),
    yukle('src/core/util.js'),
    yukle('src/game/tactics.js'),
    yukle('src/game/squad-build.js'),
  ]);
  const dosyalar = () => [...yuklenen].map((u) => relative(fm, fileURLToPath(u)).split(sep).join('/')).sort();
  return { sim, uretec, arac, taktik, kadro, dosyalar };
}

function kulupleriKur(M) {
  const oyuncular = {};
  const r = M.arac.rng(KADRO_TOHUMU);
  const kulupler = KULUPLER.map((k) => {
    const kaynak = {
      id: k.id, name: k.id, short: k.id.slice(0, 3).toUpperCase(), city: '', founded: 2026, stadium: '', capacity: 0,
      reputation: k.itibar, balance: 0, transferBudget: 0, formation: k.dizilis,
    };
    const kulup = M.uretec.buildClubWithSquad(kaynak, [], r, oyuncular, 'TUR', 'M', true);
    if (kulup.tactic.formation !== k.dizilis || kulup.tactic.lineup.length !== 11) throw new Error(`${k.id}: kadro kurulamadı`);
    if (!M.kadro.PLANS[k.plan]) throw new Error(`Oyun anlayışı yok: ${k.plan}`);
    kulup.tactic.instructions = { ...M.taktik.defaultInstructions(), ...M.kadro.PLANS[k.plan].ins };
    return kulup;
  });
  return { kulupler, oyuncular };
}

// --- Maç ve gol seçimi ----------------------------------------------------------------------

const PENCERE_ONCE = (GOL_KARESI * 20) / HZ; // motor adımı 0,05 sn: 18 sn = 360 adım
const PENCERE_SONRA = ((KARE - GOL_KARESI) * 20) / HZ; // 40 adım
const ADIM = 20 / HZ; // 10 Hz kayıt = her 2 adımda bir kare

/**
 * Bir tohumla maçı oynatır; ilk uygun golün penceresini döndürür (yoksa null). Maç uygun gol bulununca
 * (VAR kararı kesinleşince) durdurulur.
 */
function macOynat(M, tohum, { kulupler, oyuncular }) {
  const s = new M.sim.MatchSim({
    home: { club: kulupler[0], players: oyuncular, tactic: structuredClone(kulupler[0].tactic) },
    away: { club: kulupler[1], players: oyuncular, tactic: structuredClone(kulupler[1].tactic) },
    seed: tohum,
    userSide: -1,
    autoUser: true,
  });
  const kayit = []; // adım → { yari, imza, liste, xy, top }
  const paslar = []; // { adim, taraf }: isabetli paslar
  const olaylar = []; // { adim, tur, taraf, p, kime? }
  let sahiplik = -1;
  let sahiplikBasi = 0;
  let oncekiPas = null;
  let oncekiSut = null;
  let oncekiSahip = null;
  let imza = '';
  let liste = null;
  const isabetli = [0, 0];
  const skor = [0, 0];
  let aday = null;
  let sira = 0;
  for (let n = 0; n < 60000 && !s.finished; n += 1) {
    if (s.waiting === 'halftime') s.resumeSecondHalf();
    s.step();
    const b = s.ball;
    const adim = s.tick;
    const taraf = b.owner ? b.owner.side : b.pass ? b.pass.side : sahiplik;
    if (taraf !== sahiplik) {
      sahiplik = taraf;
      sahiplikBasi = adim;
    }
    for (const k of [0, 1]) {
      const deger = s.teams[k].stats.passOk;
      if (deger > isabetli[k]) {
        for (let i = isabetli[k]; i < deger; i += 1) paslar.push({ adim, taraf: k });
        isabetli[k] = deger;
      }
    }
    if (b.pass && b.pass !== oncekiPas) {
      olaylar.push({ adim, tur: PAS_TURU[b.pass.kind] ?? 'pas', taraf: b.pass.side, p: b.pass.from, kime: b.pass.to ?? null });
    }
    if (b.shot && b.shot !== oncekiSut) olaylar.push({ adim, tur: SUT_TURU[b.shot.kind] ?? 'sut', taraf: b.shot.side, p: b.shot.by });
    if (b.owner && oncekiSahip && b.owner.side !== oncekiSahip.side) olaylar.push({ adim, tur: 'top-kazanma', taraf: b.owner.side, p: b.owner });
    oncekiPas = b.pass;
    oncekiSut = b.shot;
    if (b.owner) oncekiSahip = b.owner;
    const yeniListe = [...s.teams[0].onPitch, ...s.teams[1].onPitch];
    const yeniImza = yeniListe.map((p) => p.id).join(',');
    if (yeniImza !== imza) {
      imza = yeniImza;
      liste = yeniListe;
    }
    const xy = new Float64Array(liste.length * 2);
    liste.forEach((p, i) => {
      xy[i * 2] = p.x;
      xy[i * 2 + 1] = p.y;
    });
    kayit[adim] = { yari: s.half, imza, liste, xy, top: [b.x, b.y, b.z], sahiplikBasi };
    for (const k of [0, 1]) {
      if (s.score[k] > skor[k]) {
        skor[k] = s.score[k];
        sira += 1;
        const g = s.lastGoal;
        olaylar.push({ adim, tur: 'gol', taraf: k, p: g?.scorer ?? null });
        const uygun = g && !g.own && !DURAN_TOP.has(g.shot?.kind) && !aday;
        if (uygun) aday = { adim, taraf: k, g, sira, dakika: g.ev?.min ?? s.displayMinute, skor: [...s.score] };
      }
    }
    if (aday && adim >= aday.adim + PENCERE_SONRA && (s.phase === 'play' || s.finished)) {
      const pencere = aday.g.ev?.annulled ? null : pencereKur(aday, { kayit, paslar, olaylar });
      if (pencere) return pencere;
      aday = null;
    }
  }
  if (aday && !aday.g.ev?.annulled) return pencereKur(aday, { kayit, paslar, olaylar });
  return null;
}

/** Aday gol penceresini denetler ve kayda çevirir; uygun değilse null. */
function pencereKur(aday, { kayit, paslar, olaylar }) {
  const bas = aday.adim - PENCERE_ONCE;
  const son = bas + (KARE - 1) * ADIM;
  if (bas < 1) return null;
  const golKaydi = kayit[aday.adim];
  for (let a = bas; a <= son; a += 1) {
    const k = kayit[a];
    if (!k || k.yari !== golKaydi.yari || k.imza !== golKaydi.imza) return null;
  }
  const liste = golKaydi.liste;
  if (liste.length !== 22 || liste.filter((p) => p.side === 0).length !== 11) return null;
  const atakBasi = Math.max(bas, golKaydi.sahiplikBasi);
  const pasSayisi = paslar.filter((p) => p.taraf === aday.taraf && p.adim >= atakBasi && p.adim <= aday.adim).length;
  if (pasSayisi < EN_AZ_PAS) return null;
  return { aday, bas, son, liste, atakBasi, pasSayisi, kayit, olaylar };
}

/** Pencereyi dosya biçimine çevirir (koordinat dönüşümü, fark kodlaması, olaylar). */
function kayitKur(p, { motor, tohum, kulupler }) {
  const { aday, bas, son, liste, kayit } = p;
  const yon = kayit[aday.adim].top[0] >= 0 ? 1 : -1;
  const kareAdimlari = Array.from({ length: KARE }, (_, i) => bas + i * ADIM);
  const oyuncuIzleri = liste.map((_, i) => izKodla(kareAdimlari.map((a) => sahaKoordinati(kayit[a].xy[i * 2], kayit[a].xy[i * 2 + 1], yon))));
  const topIzi = izKodla(kareAdimlari.map((a) => {
    const [x, y, z] = kayit[a].top;
    return [...sahaKoordinati(x, y, yon), Math.round(Math.max(0, z) * 10)];
  }));
  const kareNo = (adim) => Math.round((adim - bas) / ADIM);
  const olaylar = p.olaylar
    .filter((o) => o.adim >= bas && o.adim <= son)
    .map((o) => {
      const olay = { kare: kareNo(o.adim), tur: o.tur, taraf: o.taraf, no: o.p?.num ?? null };
      if (o.kime && o.kime.side === o.taraf) olay.kime = o.kime.num;
      return olay;
    });
  const takimlar = [0, 1].map((taraf) => ({
    taraf,
    dizilis: kulupler[taraf].tactic.formation,
    plan: KULUPLER[taraf].plan,
    oyuncular: liste.filter((o) => o.side === taraf).map((o) => ({ no: o.num, mevki: o.pos })),
  }));
  const golcu = aday.g.scorer;
  const golSut = aday.g.shot?.kind;
  return {
    surum: KAYIT_SURUMU,
    motor,
    tohum,
    kulupler: 'kurgusal',
    saha: SAHA,
    hz: HZ,
    sure: SURE,
    kare: KARE,
    gol: { kare: kareNo(aday.adim), taraf: aday.taraf, no: golcu?.num ?? null, bicim: SUT_TURU[golSut] ?? 'sut', dakika: String(aday.dakika), skor: aday.skor, sira: aday.sira },
    atak: { kare: kareNo(p.atakBasi), pas: p.pasSayisi },
    takimlar,
    iz: { oyuncular: oyuncuIzleri, top: topIzi },
    olaylar,
  };
}

/**
 * Kaydı üretir. Dönüş: { kayit, metin, tohum, fmOnce, fmSonra, dosyalar }. FM çalışma ağacı koşudan önce ve
 * sonra temiz değilse hata verir; dosyaya yazmak çağıranın işidir.
 */
export async function motorKaydiUret({ fm = fmKoku(), tohum = null, gunluk = console.log } = {}) {
  if (!existsSync(join(fm, 'src', 'engine', 'sim.js'))) throw new Error(`FM deposu bulunamadı: ${fm} (--fm ya da FM_KOK)`);
  const fmOnce = fmDurumu(fm);
  if (fmOnce !== '') throw new Error('FM çalışma ağacı temiz değil (git status --porcelain boş değil); koşu yapılmadı');
  const M = await motoruYukle(fm);
  const kadro = kulupleriKur(M);
  const tohumlar = tohum == null ? Array.from({ length: TOHUM_SON - TOHUM_BASI + 1 }, (_, i) => TOHUM_BASI + i) : [tohum];
  let pencere = null;
  let bulunan = null;
  for (const t of tohumlar) {
    pencere = macOynat(M, t, kadro);
    if (pencere) {
      bulunan = t;
      break;
    }
    gunluk(`  tohum ${t}: uygun gol yok`);
  }
  if (!pencere) throw new Error(`Uygun gol bulunamadı (tohum ${tohumlar[0]}-${tohumlar[tohumlar.length - 1]})`);
  const dosyalar = M.dosyalar();
  const motor = motorBilgisi(fm, dosyalar);
  const kayit = kayitKur(pencere, { motor, tohum: bulunan, kulupler: kadro.kulupler });
  const fmSonra = fmDurumu(fm);
  if (fmSonra !== '') throw new Error('FM çalışma ağacı koşudan sonra temiz değil');
  return { kayit, metin: kayitMetni(kayit), tohum: bulunan, fmOnce, fmSonra, dosyalar };
}

if (import.meta.main) {
  const arg = (ad) => {
    const i = process.argv.indexOf(ad);
    return i > -1 ? process.argv[i + 1] : undefined;
  };
  try {
    const tohumArg = arg('--tohum');
    if (tohumArg !== undefined && !/^\d+$/.test(tohumArg)) throw new Error(`--tohum tamsayı olmalı: ${tohumArg}`);
    const cikti = resolve(arg('--cikti') ?? VARSAYILAN_CIKTI);
    const fm = fmKoku(arg('--fm'));
    const sonuc = await motorKaydiUret({ fm, tohum: tohumArg === undefined ? null : Number(tohumArg) });
    await mkdir(dirname(cikti), { recursive: true });
    await writeFile(cikti, sonuc.metin);
    const { kayit } = sonuc;
    const { brotliCompressSync, constants } = await import('node:zlib');
    const br = brotliCompressSync(Buffer.from(sonuc.metin), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
    const { createHash } = await import('node:crypto');
    console.log(`motor-kaydi: ${relative(process.cwd(), cikti) || cikti} yazıldı`);
    console.log(`  motor ${kayit.motor.surum} (${yerelSaat(kayit.motor.tarih)}, kaynak ${kayit.motor.kaynak.slice(0, 12)}), tohum ${kayit.tohum}, ${sonuc.dosyalar.length} FM dosyası yüklendi`);
    console.log(`  gol: ${kayit.gol.dakika}. dk, taraf ${kayit.gol.taraf}, ${kayit.gol.no} numara (${kayit.gol.bicim}), atakta ${kayit.atak.pas} isabetli pas; ${kayit.olaylar.length} olay`);
    console.log(`  ${KARE} kare × (22 oyuncu + top), ${Buffer.byteLength(sonuc.metin)} B, br ${br} B, md5 ${createHash('md5').update(sonuc.metin).digest('hex')}`);
    console.log('  FM git status --porcelain: koşudan önce boş, sonra boş');
  } catch (hata) {
    console.error(`motor-kaydi başarısız: ${hata.message}`);
    process.exit(1);
  }
}
