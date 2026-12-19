#!/usr/bin/env node
// Sürüm anlık görüntüsü: TOUCHLINE 27, TekTıkla ve KolayKur'un yayınları GitHub Releases API'den
// veri/surumler.json'a yazılır (şartname bölüm 1 "İmza 2", bölüm 2 "#indir", 2. paket kabulü).
//
//   node betikler/surumleri-cek.mjs              API'den çeker ve dosyayı yazar
//   node betikler/surumleri-cek.mjs --denetle    yalnız karşılaştırır: anlık görüntü canlı API ile aynı mı (yazmaz)
//   node betikler/surumleri-cek.mjs --degisince  yalnız yayın verisi değiştiyse yazar (zamanlı iş için)
//   node betikler/surumleri-cek.mjs --derleme    derleme denetimi: yazmaz, çıkışı 0, "Son doğrulama" basar
//   node betikler/surumleri-cek.mjs --dosya <yol>  başka anlık görüntü dosyası (sınama, karşılaştırma)
//
// Alanlar API'deki adları ve değerleriyle birebir tutulur: son yayın için tag_name, published_at, html_url ve
// her dosya için name, size, digest, browser_download_url (sıra API'deki gibi). yayinlar: taslak olmayan bütün
// yayınlar, yeniden eskiye (tag_name, name, published_at, prerelease, html_url); ilk 3'ünde sürüm notu (body)
// özgün diliyle durur. "Son 90 günde N yayın" ve proje sayfasındaki son 3 sürüm notu buradan derlenir.
// sonDogrulama: canlı API'nin bu dosyadaki veriyi en son doğruladığı ve bunun dosyaya yazıldığı an (UTC). Her
// yazışta tazelenir. Yazmayan doğrulamalar kayda geçmez: denetle ve derleme kipleri, bir de degisince kipinde veri
// aynıyken (zamanlı iş, yalnız tarihi değişen dosya için PR açmasın diye).
// veriDegisimi: yayın verisinin (projeler) en son değiştiği an (UTC). Veri aynıyken yazışta önceki değer korunur;
// alanı olmayan eski dosyada önceki sonDogrulama alınır.
//
// Ağ yoksa ya da API yanıt vermezse anlık görüntü kullanılır: dosyaya dokunulmaz, "Son doğrulama: {tarih}"
// basılır ve çıkış 0 olur. Hiç anlık görüntü yoksa çıkış 1; derleme kipinde UYARI ve çıkış 0 (sürüm künyesi
// basılmaz). Derleme kipi (surumDerlemeDenetimi) derlemenin çağırması içindir: npm run build bu satırları ancak
// derle.mjs onu çağırırsa basar. Künyenin bu tarihi sayfada göstermesi ana sayfa paketinin işi (şartname
// bölüm 5, "Durumlar").
// Kimlik isteğe bağlıdır: GH_TOKEN ya da GITHUB_TOKEN ortam değişkeni (yoksa kimliksiz istek; saatte 60).
// Token yalnız Authorization başlığına girer; dosyaya, günlüğe ya da hata metnine yazılmaz. API adresi
// GITHUB_API_URL ile değişebilir (Actions'ın kendi değişkeni; sınamada ulaşılamayan adres vermek için).

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

// derle.mjs içe aktarılırken Node sürümü package.json engines.node'a göre denetlenir (desteklenmeyen sürümde hata).
import { KOK } from './derle.mjs';

export const VARSAYILAN_DOSYA = join(KOK, 'veri', 'surumler.json');
export const API = 'https://api.github.com';
export const VERI_SURUMU = 1;
export const NOT_SAYISI = 3;
export const PROJELER = Object.freeze([
  Object.freeze({ kimlik: 'tl', ad: 'TOUCHLINE 27', depo: 'burakkayadev/touchline27-releases' }),
  Object.freeze({ kimlik: 'tt', ad: 'TekTıkla', depo: 'burakkayadev/TekTikla' }),
  Object.freeze({ kimlik: 'kk', ad: 'KolayKur', depo: 'burakkayadev/KolayKur' }),
]);

const SAAT = new Intl.DateTimeFormat('tr-TR', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul',
});

/** "Son doğrulama" tarihi, Türkiye saatiyle: 19.12.2026 23:05. */
export function sonDogrulamaMetni(iso) {
  const zaman = new Date(iso);
  if (Number.isNaN(zaman.getTime())) throw new Error(`Son doğrulama tarihi okunamadı: ${iso}`);
  return SAAT.format(zaman);
}

/**
 * Günlükteki her tarih tek biçimde, Türkiye saatiyle (19.12.2026 23:05); dosyalardaki değerler ISO kalır. Hata
 * atmaz: boş değer için yedek, okunamayan değer olduğu gibi döner. Öbür veri betikleri de bunu kullanır.
 */
export function yerelSaat(iso, yedek = 'tarihsiz') {
  if (!iso) return yedek;
  const zaman = new Date(iso);
  return Number.isNaN(zaman.getTime()) ? String(iso) : SAAT.format(zaman);
}

/** İsteğe bağlı GitHub kimliği; yalnız ortamdan okunur. */
export function tokenAl(ortam = process.env) {
  return ortam.GH_TOKEN || ortam.GITHUB_TOKEN || null;
}

/**
 * GitHub REST GET isteği; JSON döndürür. Hata metninde yalnız yol ve durum kodu (ya da ağ hata kodu) yer alır:
 * yanıt gövdesi ve istek başlıkları (token) hiçbir zaman yazılmaz.
 */
export async function githubGetir(yol, { fetch: getir = globalThis.fetch, token = null, taban = API, zamanAsimi = 20_000 } = {}) {
  const basliklar = {
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'site-derleme',
  };
  if (token) basliklar.authorization = `Bearer ${token}`;
  let yanit;
  try {
    yanit = await getir(`${taban.replace(/\/$/, '')}${yol}`, { headers: basliklar, signal: AbortSignal.timeout(zamanAsimi) });
  } catch (hata) {
    throw new Error(`GitHub API'ye ulaşılamadı: ${yol} (${hata?.cause?.code ?? hata?.name ?? 'ağ hatası'})`);
  }
  if (!yanit.ok) throw new Error(`GitHub API ${yanit.status}: ${yol}`);
  try {
    return await yanit.json();
  } catch {
    throw new Error(`GitHub API yanıtı JSON değil: ${yol}`);
  }
}

/** Dosya (asset) alanları, API'deki adları ve değerleriyle. */
export function dosyaVerisi(a) {
  return { name: a.name, size: a.size, digest: a.digest ?? null, browser_download_url: a.browser_download_url };
}

/** Bir projenin son yayını ve yayın listesi; taslaklar atılır, liste yeniden eskiye sıralanır. */
export function projeVerisi(proje, son, liste) {
  if (!son?.tag_name || !son.published_at || !Array.isArray(son.assets)) throw new Error(`${proje.depo}: son yayın yanıtı eksik`);
  const yayinlar = liste
    .filter((y) => !y.draft && y.published_at)
    .sort((a, b) => b.published_at.localeCompare(a.published_at) || b.tag_name.localeCompare(a.tag_name));
  return {
    ad: proje.ad,
    depo: proje.depo,
    son: {
      tag_name: son.tag_name,
      published_at: son.published_at,
      html_url: son.html_url,
      assets: son.assets.map(dosyaVerisi),
    },
    yayinlar: yayinlar.map((y, i) => ({
      tag_name: y.tag_name,
      name: y.name ?? '',
      published_at: y.published_at,
      prerelease: Boolean(y.prerelease),
      html_url: y.html_url,
      ...(i < NOT_SAYISI ? { body: y.body ?? '' } : {}),
    })),
  };
}

async function yayinListesi(depo, secenek) {
  const hepsi = [];
  for (let sayfa = 1; sayfa <= 10; sayfa += 1) {
    const parca = await githubGetir(`/repos/${depo}/releases?per_page=100&page=${sayfa}`, secenek);
    if (!Array.isArray(parca)) throw new Error(`${depo}: yayın listesi dizi değil`);
    hepsi.push(...parca);
    if (parca.length < 100) break;
  }
  return hepsi;
}

/** Üç projenin verisini API'den alır (sırayla; hata ilk başarısız istekte atılır). */
export async function surumleriGetir(secenek = {}) {
  const projeler = {};
  for (const proje of PROJELER) {
    const son = await githubGetir(`/repos/${proje.depo}/releases/latest`, secenek);
    projeler[proje.kimlik] = projeVerisi(proje, son, await yayinListesi(proje.depo, secenek));
  }
  return projeler;
}

/** İki değerin farklı olduğu yollar (en çok 20). */
export function farklar(a, b, yol = '', cikti = []) {
  if (cikti.length >= 20) return cikti;
  if (Object.is(a, b)) return cikti;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) farklar(a[k], b[k], `${yol}/${k}`, cikti);
    return cikti;
  }
  cikti.push(yol || '/');
  return cikti;
}

/**
 * Anlık görüntüyü tazeler. kip: 'yaz' (varsayılan), 'denetle' (yazmaz; farklıysa durum 'farkli'), 'degisince'.
 * Dönüş { durum: 'yazildi' | 'ayni' | 'farkli' | 'anlik', veri, farklar? }. API'ye ulaşılamazsa anlık görüntü
 * döner (durum 'anlik'); o da yoksa hata atılır. 'denetle' kipinde ulaşılamazsa da hata atılır.
 */
export async function surumleriCek({
  dosya = VARSAYILAN_DOSYA,
  kip = 'yaz',
  fetch = globalThis.fetch,
  token = tokenAl(),
  taban = process.env.GITHUB_API_URL || API,
  simdi = () => new Date(),
  gunluk = console.log,
  uyari = console.error,
} = {}) {
  if (!['yaz', 'denetle', 'degisince'].includes(kip)) throw new Error(`Bilinmeyen kip: ${kip}`);
  const ad = relative(KOK, dosya) || dosya;
  const eski = existsSync(dosya) ? JSON.parse(await readFile(dosya, 'utf8')) : null;
  let projeler;
  try {
    projeler = await surumleriGetir({ fetch, token, taban });
  } catch (hata) {
    if (kip === 'denetle') throw new Error(`${hata.message}; canlı veriyle karşılaştırılamadı`);
    if (!eski) throw new Error(`${hata.message}; anlık görüntü de yok (${ad}), sürüm künyesi basılamaz`);
    uyari(`UYARI: ${hata.message}. Anlık görüntü kullanılıyor (${ad}).`);
    gunluk(`Son doğrulama: ${sonDogrulamaMetni(eski.sonDogrulama)}`);
    return { durum: 'anlik', veri: eski };
  }
  const fark = eski ? farklar(eski.projeler, projeler) : ['/'];
  const an = simdi().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const yeni = {
    surum: VERI_SURUMU,
    kaynak: 'GitHub Releases API',
    sonDogrulama: an,
    veriDegisimi: fark.length ? an : (eski.veriDegisimi ?? eski.sonDogrulama),
    projeler,
  };
  const ozet = PROJELER.map((p) => `${p.ad} ${projeler[p.kimlik].son.tag_name} (${projeler[p.kimlik].son.published_at.slice(0, 10)}, ${projeler[p.kimlik].son.assets.length} dosya, ${projeler[p.kimlik].yayinlar.length} yayın)`).join('; ');
  if (kip === 'denetle') {
    gunluk(fark.length ? `FARKLI: ${ad} canlı API'den ayrışıyor: ${fark.join(', ')}` : `AYNI: ${ad} canlı API ile birebir (${ozet})`);
    return { durum: fark.length ? 'farkli' : 'ayni', veri: eski, farklar: fark };
  }
  if (kip === 'degisince' && !fark.length) {
    gunluk(`Değişiklik yok, ${ad} yazılmadı; kayıtlı son doğrulama ${yerelSaat(eski.sonDogrulama)} olarak kalıyor (${ozet})`);
    return { durum: 'ayni', veri: eski, farklar: fark };
  }
  await mkdir(dirname(dosya), { recursive: true });
  await writeFile(dosya, `${JSON.stringify(yeni, null, 2)}\n`);
  gunluk(`${ad} yazıldı: ${ozet}; ${fark.length ? 'yayın verisi değişti' : 'yayın verisi aynı'}, doğrulama ${yerelSaat(yeni.sonDogrulama)}`);
  return { durum: 'yazildi', veri: yeni, farklar: fark };
}

/**
 * Derleme denetimi: anlık görüntü canlı API ile karşılaştırılır. Dosyaya hiçbir koşulda yazılmaz ve hata atılmaz;
 * derleme ağdan bağımsız tamamlanır, sayfalar yalnız anlık görüntüden derlenir (çıktı belirlenimci kalır). Her
 * durumda anlık görüntüdeki "Son doğrulama: {tarih}" basılır; API'ye ulaşılamazsa ya da canlı veri ayrışırsa UYARI.
 * Dönüş { durum: 'ayni' | 'farkli' | 'anlik' | 'yok', farklar?, sonDogrulama? }.
 */
export async function surumDerlemeDenetimi({
  dosya = VARSAYILAN_DOSYA,
  fetch = globalThis.fetch,
  token = tokenAl(),
  taban = process.env.GITHUB_API_URL || API,
  zamanAsimi = 10_000,
  gunluk = console.log,
  uyari = console.error,
} = {}) {
  const ad = relative(KOK, dosya) || dosya;
  let eski;
  let tarih;
  try {
    eski = JSON.parse(await readFile(dosya, 'utf8'));
    tarih = sonDogrulamaMetni(eski.sonDogrulama);
  } catch (hata) {
    uyari(`UYARI: ${ad} okunamadı (${hata.code ?? hata.message}); sürüm künyesi basılmaz`);
    return { durum: 'yok' };
  }
  let projeler;
  try {
    projeler = await surumleriGetir({ fetch, token, taban, zamanAsimi });
  } catch (hata) {
    uyari(`UYARI: ${hata.message}. Anlık görüntü kullanılıyor (${ad}).`);
    gunluk(`Son doğrulama: ${tarih}`);
    return { durum: 'anlik', sonDogrulama: eski.sonDogrulama };
  }
  const fark = farklar(eski.projeler, projeler);
  if (fark.length) uyari(`UYARI: ${ad} canlı API'den ayrışıyor (${fark.join(', ')}); tazelemek için: node betikler/surumleri-cek.mjs`);
  else gunluk(`Sürüm verisi: ${ad} canlı API ile aynı`);
  gunluk(`Son doğrulama: ${tarih}`);
  return { durum: fark.length ? 'farkli' : 'ayni', farklar: fark, sonDogrulama: eski.sonDogrulama };
}

if (import.meta.main) {
  const arg = process.argv.slice(2);
  const i = arg.indexOf('--dosya');
  const kip = arg.includes('--denetle') ? 'denetle' : arg.includes('--degisince') ? 'degisince' : 'yaz';
  try {
    const dosya = i > -1 ? { dosya: resolve(arg[i + 1]) } : {};
    if (arg.includes('--derleme')) {
      await surumDerlemeDenetimi(dosya);
    } else {
      const sonuc = await surumleriCek({ kip, ...dosya });
      if (sonuc.durum === 'farkli') process.exit(1);
    }
  } catch (hata) {
    console.error(`surumleri-cek başarısız: ${hata.message}`);
    process.exit(1);
  }
}
