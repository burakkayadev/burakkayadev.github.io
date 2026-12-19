#!/usr/bin/env node
// Taktik ve oyun verisi: TOUCHLINE 27'nin kaynağından (FM deposu; yalnız okunur ve içe aktarılır) veri/taktik.json
// ve veri/oyun.json (şartname bölüm 5 "TL taktik tahtası", bölüm 6 "Lig sayısı derlemede oyunun verisinden").
//
//   node betikler/taktik-verisi.mjs                   iki dosyayı yazar; touchline27.com'daki lig sayısıyla karşılaştırır
//   node betikler/taktik-verisi.mjs --fm <FM kökü>    FM deposu (varsayılan: FM_KOK ortam değişkeni, yoksa ../FM)
//   node betikler/taktik-verisi.mjs --cikti <klasör>  başka klasöre yazar (sınama, karşılaştırma)
//   node betikler/taktik-verisi.mjs --derleme [--dosya <oyun.json>]  derleme denetimi: FM gerekmez, yazmaz, çıkış 0
//
// taktik.json
//   planlar: 6 oyun anlayışı. kimlik, tr, en, dTr, dEn ve ins (talimatlar) src/game/squad-build.js:11-16'daki
//   PLANS satırlarından, oyundaki alan adları ve değerleriyle birebir. Satır aralığı sözleşmedir: 10. satır
//   "export const PLANS = {", 17. satır "};" değilse ya da 11-16 satırları içe aktarılan PLANS ile aynı değilse
//   betik durur. kaynak.ozet bu altı satırın (LF ile birleşmiş) sha256'sıdır.
//   dizilisler: 4-3-3, 4-4-2 ve 3-5-2'nin 11 yuvası, src/game/tactics.js FORMATIONS'tan: [mevki, u, v]. u kendi
//   kale çizgisinden (0) rakip kale çizgisine (1); v -1 sağ çizgi, +1 sol çizgi (takımın bakış yönüne göre).
//   mevkiler: bu dizilişlerdeki mevkilerin kısa ve uzun adları; TR tactics.js POS_SHORT / POS_LABEL, EN
//   src/i18n/index.js POS_SHORT_EN / POS_LABEL_EN.
// oyun.json
//   lig, ligKadin, ulke, kulup: src/data/leagues.js'teki etkin ligler (lig ve kadın ligi sayısı, ülke sayısı,
//   clubCount toplamı).
//   site: touchline27.com ana sayfasında yazan lig sayısı ve denetim zamanı. Oyunun verisiyle farklıysa betik
//   UYARI basar (çıkış yine 0). Siteye ulaşılamazsa önceki denetim korunur ve uyarı basılır.
// Derleme denetimi (ligDerlemeDenetimi, --derleme) aynı karşılaştırmayı oyun.json'a yazmadan ve FM'siz yapar: site
// canlı okunur, ulaşılamazsa oyun.json'daki son denetim kullanılır; farklıysa ya da denetlenemediyse UYARI, çıkış 0.
// npm run build bu uyarıyı ancak derle.mjs onu çağırırsa basar.
// FM çalışma ağacı koşudan önce ve sonra temiz olmalıdır (git status --porcelain boş); değilse betik yazmaz.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

// derle.mjs içe aktarılırken Node sürümü package.json engines.node'a göre denetlenir (desteklenmeyen sürümde hata).
import { KOK } from './derle.mjs';
import { bellekDeposuKur, fmDurumu, fmGit, fmKoku } from './motor-kaydi.mjs';
import { yerelSaat } from './surumleri-cek.mjs';

export const VERI_SURUMU = 1;
export const DIZILISLER = Object.freeze(['4-3-3', '4-4-2', '3-5-2']);
export const PLAN_DOSYASI = 'src/game/squad-build.js';
export const PLAN_SATIRLARI = Object.freeze([11, 16]);
export const SITE_ADRESI = 'https://touchline27.com/';
const TAKTIK_DOSYALARI = Object.freeze([PLAN_DOSYASI, 'src/game/tactics.js', 'src/i18n/index.js']);
const LIG_DOSYASI = 'src/data/leagues.js';

/**
 * squad-build.js metninden PLANS'ın 11-16. satırlarını çıkarır ve değerlendirir. Dönüş: { planlar (düz veri,
 * kaynaktaki sırayla), satirlar (altı satırın LF ile birleşmiş metni) }. Sözleşme bozuksa hata atar.
 */
export function planSatirlari(metin) {
  const satirlar = metin.split(/\r?\n/);
  const [ilk, son] = PLAN_SATIRLARI;
  if (satirlar[ilk - 2]?.trim() !== 'export const PLANS = {' || satirlar[son]?.trim() !== '};') {
    throw new Error(`${PLAN_DOSYASI}: PLANS ${ilk}-${son}. satırlarda değil (${ilk - 1}. satır "export const PLANS = {", ${son + 1}. satır "};" olmalı)`);
  }
  const govde = satirlar.slice(ilk - 1, son).join('\n');
  const nesne = vm.runInNewContext(`({\n${govde}\n})`, Object.create(null), { timeout: 1000 });
  const planlar = Object.entries(JSON.parse(JSON.stringify(nesne))).map(([kimlik, p]) => ({ kimlik, ...p }));
  if (planlar.length !== son - ilk + 1) throw new Error(`${PLAN_DOSYASI}:${ilk}-${son}: ${planlar.length} oyun anlayışı (her satırda bir tane olmalı)`);
  for (const p of planlar) {
    for (const alan of ['tr', 'en', 'dTr', 'dEn']) if (typeof p[alan] !== 'string' || !p[alan]) throw new Error(`${p.kimlik}.${alan} metin değil`);
    if (!p.ins || typeof p.ins !== 'object') throw new Error(`${p.kimlik}.ins yok`);
  }
  return { planlar, satirlar: govde };
}

/** touchline27.com metnindeki "N lig" sayıları: { lig (tek değer ya da en sık geçen), degerler, tutarli }. */
export function siteLigSayisi(htmlMetni) {
  const sayac = new Map();
  for (const [, n] of htmlMetni.matchAll(/(\d{1,3})\s+lig(?!\p{L})/giu)) sayac.set(Number(n), (sayac.get(Number(n)) ?? 0) + 1);
  const degerler = [...sayac.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return { lig: degerler[0]?.[0] ?? null, degerler: degerler.map(([n]) => n), tutarli: degerler.length === 1 };
}

/** Oyunun lig sayısı touchline27.com'daki değerle aynı değilse uyarı metni, aynıysa null. */
export function ligDenetle(oyun) {
  if (!oyun?.site || oyun.site.lig == null) return `touchline27.com'daki lig sayısı denetlenemedi (oyunun verisi: ${oyun?.lig})`;
  if (oyun.site.lig !== oyun.lig) return `Lig sayısı farklı: oyunun verisinde ${oyun.lig}, touchline27.com'da ${oyun.site.lig}`;
  return null;
}

async function siteDenetle({ fetch: getir, simdi, onceki, zamanAsimi = 20_000 }) {
  try {
    const yanit = await getir(SITE_ADRESI, { headers: { 'user-agent': 'site-derleme' }, signal: AbortSignal.timeout(zamanAsimi) });
    if (!yanit.ok) throw new Error(`HTTP ${yanit.status}`);
    const { lig, degerler, tutarli } = siteLigSayisi(await yanit.text());
    return { canli: true, site: { adres: SITE_ADRESI, lig, denetim: simdi().toISOString().replace(/\.\d{3}Z$/, 'Z') }, not: tutarli ? null : `touchline27.com'da birden çok lig sayısı: ${degerler.join(', ')}` };
  } catch (hata) {
    const not = `touchline27.com'a ulaşılamadı (${hata?.cause?.code ?? hata?.message ?? 'ağ hatası'})${onceki ? `; önceki denetim (${yerelSaat(onceki.denetim)}) korunuyor` : '; önceki denetim yok'}`;
    return { canli: false, site: onceki ?? { adres: SITE_ADRESI, lig: null, denetim: null }, not };
  }
}

/**
 * Derleme denetimi: oyun.json'daki lig sayısı touchline27.com'daki değerle karşılaştırılır. Site canlı okunur;
 * ulaşılamazsa oyun.json'daki son denetim (tarihli) kullanılır. Dosyaya yazmaz, FM gerektirmez, hata atmaz; farklıysa
 * ya da hiç denetlenemediyse UYARI basar. Dönüş { durum: 'ayni' | 'farkli' | 'denetlenemedi' | 'yok', canli?, site? }.
 */
export async function ligDerlemeDenetimi({
  dosya = join(KOK, 'veri', 'oyun.json'),
  fetch = globalThis.fetch,
  simdi = () => new Date(),
  zamanAsimi = 10_000,
  gunluk = console.log,
  uyari = console.error,
} = {}) {
  const ad = relative(KOK, dosya) || dosya;
  let oyun;
  try {
    oyun = JSON.parse(await readFile(dosya, 'utf8'));
  } catch (hata) {
    uyari(`UYARI: ${ad} okunamadı (${hata.code ?? hata.message}); lig sayısı denetlenemedi`);
    return { durum: 'yok' };
  }
  const onceki = oyun.site ? { adres: oyun.site.adres ?? SITE_ADRESI, lig: oyun.site.lig ?? null, denetim: oyun.site.denetim ?? null } : null;
  const { site, not, canli } = await siteDenetle({ fetch, simdi, onceki, zamanAsimi });
  if (not) uyari(`UYARI: ${not}`);
  const fark = ligDenetle({ lig: oyun.lig, site });
  if (fark) uyari(`UYARI: ${fark}`);
  else gunluk(`Lig sayısı: ${oyun.lig} (${ad}); touchline27.com ile aynı (${canli ? 'canlı denetim' : `son denetim ${yerelSaat(site.denetim)}`})`);
  return { durum: fark ? (site.lig == null ? 'denetlenemedi' : 'farkli') : 'ayni', canli, site };
}

/**
 * İki dosyanın verisini üretir. Dönüş: { taktik, oyun, uyarilar, fmOnce, fmSonra }. Yazmak çağıranın işidir.
 * fetch ve simdi sınamalar için değiştirilebilir; onceki oyun.json'daki site denetimidir (ağ yoksa korunur).
 */
export async function taktikVerisiUret({ fm = fmKoku(), fetch = globalThis.fetch, simdi = () => new Date(), oncekiSite = null } = {}) {
  if (!existsSync(join(fm, PLAN_DOSYASI))) throw new Error(`FM deposu bulunamadı: ${fm} (--fm ya da FM_KOK)`);
  const fmOnce = fmDurumu(fm);
  if (fmOnce !== '') throw new Error('FM çalışma ağacı temiz değil (git status --porcelain boş değil); koşu yapılmadı');
  bellekDeposuKur();
  const yukle = (yol) => import(pathToFileURL(join(fm, yol)).href);
  const [kadro, taktikMod, dil, ligler] = await Promise.all([yukle(PLAN_DOSYASI), yukle('src/game/tactics.js'), yukle('src/i18n/index.js'), yukle(LIG_DOSYASI)]);

  const { planlar, satirlar } = planSatirlari(readFileSync(join(fm, PLAN_DOSYASI), 'utf8'));
  const iceAktarilan = Object.entries(JSON.parse(JSON.stringify(kadro.PLANS))).map(([kimlik, p]) => ({ kimlik, ...p }));
  if (JSON.stringify(iceAktarilan) !== JSON.stringify(planlar)) throw new Error(`${PLAN_DOSYASI}:${PLAN_SATIRLARI.join('-')} içe aktarılan PLANS ile aynı değil`);

  const dizilisler = DIZILISLER.map((ad) => {
    const yuvalar = taktikMod.FORMATIONS[ad];
    if (!Array.isArray(yuvalar) || yuvalar.length !== 11) throw new Error(`Diziliş yok ya da 11 yuvalı değil: ${ad}`);
    return { ad, yuvalar: JSON.parse(JSON.stringify(yuvalar)) };
  });
  const kodlar = [...new Set(dizilisler.flatMap((d) => d.yuvalar.map(([m]) => m)))].sort((a, b) => taktikMod.POS_ORDER.indexOf(a) - taktikMod.POS_ORDER.indexOf(b));
  const mevkiler = Object.fromEntries(kodlar.map((m) => {
    const ad = { tr: taktikMod.POS_SHORT[m], en: dil.POS_SHORT_EN[m], trAd: taktikMod.POS_LABEL[m], enAd: dil.POS_LABEL_EN[m] };
    if (Object.values(ad).some((v) => typeof v !== 'string' || !v)) throw new Error(`Mevki adı eksik: ${m}`);
    return [m, ad];
  }));
  const taktik = {
    surum: VERI_SURUMU,
    kaynak: {
      commit: fmGit(fm, 'log', '-1', '--format=%H', '--', ...TAKTIK_DOSYALARI),
      planlar: `${PLAN_DOSYASI}:${PLAN_SATIRLARI.join('-')}`,
      dizilisler: 'src/game/tactics.js FORMATIONS',
      mevkiler: 'src/game/tactics.js POS_SHORT, POS_LABEL; src/i18n/index.js POS_SHORT_EN, POS_LABEL_EN',
      ozet: `sha256:${createHash('sha256').update(satirlar).digest('hex')}`,
    },
    planlar,
    dizilisler,
    mevkiler,
  };

  const etkin = ligler.LEAGUES.filter((l) => l.active);
  const uyarilar = [];
  const { site, not } = await siteDenetle({ fetch, simdi, onceki: oncekiSite });
  if (not) uyarilar.push(not);
  const oyun = {
    surum: VERI_SURUMU,
    kaynak: { dosya: LIG_DOSYASI, commit: fmGit(fm, 'log', '-1', '--format=%H', '--', LIG_DOSYASI) },
    lig: etkin.length,
    ligKadin: etkin.filter((l) => l.gender === 'F').length,
    ulke: new Set(etkin.map((l) => l.countryCode)).size,
    kulup: etkin.reduce((n, l) => n + (Number(l.clubCount) || 0), 0),
    site: { ...site, uyusuyor: site.lig === etkin.length },
  };
  const lig = ligDenetle(oyun);
  if (lig) uyarilar.push(lig);
  const fmSonra = fmDurumu(fm);
  if (fmSonra !== '') throw new Error('FM çalışma ağacı koşudan sonra temiz değil');
  return { taktik, oyun, uyarilar, fmOnce, fmSonra };
}

if (import.meta.main && process.argv.includes('--derleme')) {
  const i = process.argv.indexOf('--dosya');
  try {
    await ligDerlemeDenetimi(i > -1 ? { dosya: resolve(process.argv[i + 1]) } : {});
  } catch (hata) {
    console.error(`taktik-verisi --derleme başarısız: ${hata.message}`);
    process.exit(1);
  }
} else if (import.meta.main) {
  const arg = (ad) => {
    const i = process.argv.indexOf(ad);
    return i > -1 ? process.argv[i + 1] : undefined;
  };
  try {
    const cikti = resolve(arg('--cikti') ?? join(KOK, 'veri'));
    const oyunYolu = join(cikti, 'oyun.json');
    const onceki = existsSync(oyunYolu) ? JSON.parse(await readFile(oyunYolu, 'utf8')).site ?? null : null;
    const { taktik, oyun, uyarilar } = await taktikVerisiUret({ fm: fmKoku(arg('--fm')), oncekiSite: onceki && { adres: onceki.adres, lig: onceki.lig, denetim: onceki.denetim } });
    await mkdir(cikti, { recursive: true });
    await writeFile(join(cikti, 'taktik.json'), `${JSON.stringify(taktik, null, 2)}\n`);
    await writeFile(oyunYolu, `${JSON.stringify(oyun, null, 2)}\n`);
    const ad = relative(process.cwd(), cikti) || '.';
    console.log(`taktik-verisi: ${ad}/taktik.json ve oyun.json yazıldı`);
    console.log(`  ${taktik.planlar.length} oyun anlayışı (${taktik.kaynak.planlar}): ${taktik.planlar.map((p) => p.tr).join(', ')}`);
    console.log(`  ${taktik.dizilisler.length} diziliş: ${taktik.dizilisler.map((d) => d.ad).join(', ')}; ${Object.keys(taktik.mevkiler).length} mevki`);
    console.log(`  oyun: ${oyun.lig} lig (${oyun.ligKadin} kadın), ${oyun.ulke} ülke, ${oyun.kulup} kulüp; touchline27.com: ${oyun.site.lig ?? '?'} lig (${yerelSaat(oyun.site.denetim, 'denetlenemedi')})`);
    console.log('  FM git status --porcelain: koşudan önce boş, sonra boş');
    for (const u of uyarilar) console.error(`UYARI: ${u}`);
  } catch (hata) {
    console.error(`taktik-verisi başarısız: ${hata.message}`);
    process.exit(1);
  }
}
