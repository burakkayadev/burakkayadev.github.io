// Sayfaların ortak parçaları: başlık şeridi, altbilgi künyesi, proje ve dosya verisi (veri/surumler.json),
// işletim sistemine göre indirme düğmesi ve iletişim adresi. Her değer esc() üzerinden HTML'e girer.
//
// Bu modül derle.mjs'i içe aktarmaz: derleme şablonları kendi üst düzey await'i sürerken yükler, döngü kilitlenir
// (betikler/gorseller.mjs başındaki not). Proje sayfalarının varlığı bu yüzden şablon dosyasından anlaşılır
// (PROJE_SABLONU): 5. paket kaynak/sablon/proje.mjs'i ve derle.mjs SAYFALAR kayıtlarını birlikte ekler; o güne
// kadar proje bağlantıları ana sayfadaki bölüme (#tl, #tt, #kk) gider. dogrula.mjs kırık iç bağlantıyı hata sayar.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { esc, ham, Ham, html } from './esc.mjs';

const KOK = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJE_SABLONU = join(KOK, 'kaynak', 'sablon', 'proje.mjs');

// Projeler: kimlik (veri/surumler.json anahtarı ve ana sayfa bölüm kimliği), proje sayfasının yolu ve gösterilen
// dosyalar. os: indirme düğmesinin o işletim sisteminde öne aldığı dosya (yoksa yalnız tabloda); platform ve eylem:
// metin anahtarları (indir.platformlar.*, indir.*); komut: özeti denetleme satırı (ps: PowerShell, sh: Linux).
// baskaOs: dosyası olmayan sistemde düğmenin yaptığı (oyna: tarayıcıda oyna, yok: "Bu cihaz için sürüm yok").
export const PROJELER = Object.freeze([
  {
    kimlik: 'tl',
    sayfa: 'touchline-27',
    baskaOs: 'oyna',
    dosyalar: [
      { kalip: /-Setup\.exe$/, os: 'windows', platform: 'windows', eylem: 'windowsSurum', komut: 'ps' },
      { kalip: /linux-x64\.tar\.gz$/, os: 'linux', platform: 'linux', eylem: 'linuxSurum', komut: 'sh' },
      { kalip: /match-demo-android\.apk$/, os: 'android', platform: 'tlAndroid', eylem: 'tlAndroid', komut: 'ps' },
    ],
  },
  {
    kimlik: 'tt',
    sayfa: 'tektikla',
    baskaOs: 'yok',
    dosyalar: [
      { kalip: /-Setup-[\d.]+\.exe$/, os: 'windows', platform: 'windowsKurulum', eylem: 'windowsSurum', komut: 'ps' },
      { kalip: /-win64\.zip$/, os: null, platform: 'windowsTasinabilir', eylem: 'windowsSurum', komut: 'ps' },
      { kalip: /-Android\.apk$/, os: 'android', platform: 'ttAndroid', eylem: 'ttAndroid', komut: 'ps' },
    ],
  },
  {
    kimlik: 'kk',
    sayfa: 'kolaykur',
    baskaOs: 'yok',
    dosyalar: [
      { kalip: /^KolayKur\.exe$/, os: 'windows', platform: 'windows', eylem: 'windowsSurum', komut: 'ps' },
    ],
  },
]);

export const anaYol = (dil) => (dil === 'en' ? '/en/' : '/');

/** Projenin adresi: proje sayfası varsa o, yoksa ana sayfadaki bölümü (aynı sayfadaysa yalnız çapa). */
export function projeAdresi(kimlik, dil, { anaSayfada = false } = {}) {
  const p = PROJELER.find((x) => x.kimlik === kimlik);
  if (existsSync(PROJE_SABLONU)) return `${dil === 'en' ? '/en' : ''}/${p.sayfa}/`;
  return anaSayfada ? `#${kimlik}` : `${anaYol(dil)}#${kimlik}`;
}

/** Proje sayfası derleniyor mu (5. paket); "Yazının tamamı" gibi yalnız sayfaya giden bağlantılar için. */
export const projeSayfasiVar = () => existsSync(PROJE_SABLONU);

/**
 * Projenin son yayını: { kimlik, ad, depo, surum, tarih, notlar, dosyalar: [{ ad, bayt, ozet, url, os, platform,
 * eylem, komut }] }. Gösterilecek her dosya surumler.json'da bulunmalı; bulunmazsa derleme durur (bayat ya da
 * yeniden adlandırılmış dosya sessizce kaybolmasın).
 */
export function projeVerisi(ctx, kimlik) {
  const tanim = PROJELER.find((p) => p.kimlik === kimlik);
  const kayit = ctx.veri.surumler?.projeler?.[kimlik];
  if (!tanim || !kayit?.son) throw new Error(`ortak: ${kimlik} için sürüm verisi yok (veri/surumler.json)`);
  const dosyalar = tanim.dosyalar.map((d) => {
    const a = kayit.son.assets.find((x) => d.kalip.test(x.name));
    if (!a) throw new Error(`ortak: ${kimlik} ${kayit.son.tag_name} içinde ${d.kalip} dosyası yok`);
    if (!/^sha256:[0-9a-f]{64}$/.test(a.digest)) throw new Error(`ortak: ${a.name} özeti okunamadı`);
    return { ad: a.name, bayt: a.size, ozet: a.digest.slice(7), url: a.browser_download_url, os: d.os, platform: d.platform, eylem: d.eylem, komut: d.komut };
  });
  return { kimlik, ad: kayit.ad, depo: kayit.depo, surum: kayit.son.tag_name, tarih: kayit.son.published_at, notlar: kayit.son.html_url, dosyalar, baskaOs: tanim.baskaOs };
}

/**
 * Yer tutucusu HTML olan metin: t() düz metin döndürür; HTML değerleri (html`` sonuçları) işaretle yerleştirilip
 * metin kaçışlandıktan sonra konur. Böylece cümle tek anahtar olarak çevrilir, <time> gibi öğeler cümlenin içinde kalır.
 */
export function zenginMetin(t, anahtar, degerler) {
  const isaretli = {};
  const yerine = [];
  for (const [ad, deger] of Object.entries(degerler)) {
    if (deger instanceof Ham) {
      isaretli[ad] = `\u0000${yerine.length}\u0000`;
      yerine.push(String(deger));
    } else {
      isaretli[ad] = deger;
    }
  }
  return ham(esc(t(anahtar, isaretli)).replace(/\u0000(\d+)\u0000/g, (_, i) => yerine[Number(i)]));
}

/** <time datetime> ile dilin biçiminde tarih. */
// Tarih bölünmez (L-11b): "15 Dec 2026" satır sonunda ikiye ayrılmasın diye boşluklar bölünmez boşluktur.
export const tarihMetni = (ctx, iso) => ctx.bicim.tarih(iso).replace(/ /g, '\u00a0');
export const zaman = (ctx, iso) => html`<time datetime="${ctx.bicim.isoTarih(iso)}">${tarihMetni(ctx, iso)}</time>`;

/** <data value=bayt> ile 1024 tabanlı boyut. */
export const boyut = (ctx, bayt) => html`<data value="${bayt}">${ctx.bicim.boyut(bayt)}</data>`;

/**
 * Başlık şeridi (yapışkan değil): imza, İşler, İletişim, dil bağlantısı, metin etiketli tema düğmesi.
 * Dil bağlantısının biçimi altyapi.test.mjs'te sabittir: <a class="dokunma" href="/en/" hreflang="en" lang="en">.
 * Uzun etiket ("Read in English", dil.js tarayıcı dili Türkçe değilse açar) kısa etiketle aynı hücrede, görünmez
 * durur: geniş ekranda yerini baştan ayırır (sağa yaslı, boşluk solunda kalır), etiket değişince hiçbir kutu yer
 * değiştirmez. Dar ekranda (<768) yer yok: kısa etiket kalır.
 */
export function ust(ctx, { anaSayfada = false, dilBagi = true, sinif = '' } = {}) {
  const { t, dil, karsi } = ctx;
  const capa = (id) => (anaSayfada ? `#${id}` : `${anaYol(dil)}#${id}`);
  const obur = dil === 'tr' ? 'en' : 'tr';
  const tema = (anahtar, sinif) => html`<span class="${sinif}">${t(anahtar)}<span class="gizli">${t('ust.temaEk')}</span></span>`;
  const dilBag = dilBagi && karsi
    ? html`<a class="dokunma" href="${karsi[obur]}" hreflang="${obur}" lang="${obur}"><span class="dil-yuz"><span class="dil-kisa">${t('dil.karsiAd')}</span>${dil === 'tr' ? html`<span class="dil-uzun">${t('dil.karsiAdUzun')}</span>` : ''}</span></a>`
    : '';
  return html`<header class="ust kap${sinif ? ` ${sinif}` : ''}">
<a class="imza" href="${anaYol(dil)}">${t('site.ad')}</a>
<nav class="ust-gez" aria-label="${t('ust.gezinme')}"><a class="dokunma" href="${capa('isler')}">${t('ust.isler')}</a><a class="dokunma" href="${capa('contact')}">${t('ust.iletisim')}</a></nav>
<div class="ust-ayar">${dilBag}<button class="tema-dugme" type="button" data-tema-dugme>${tema('ust.temaKoyu', 'tema-koyu')}${tema('ust.temaAcik', 'tema-acik')}</button></div>
</header>`;
}

/** Altbilgi: site künyesi (derleme tarihi, kısa commit, derlemede basılan © yılı). */
export function altbilgi(ctx, { sinif = '' } = {}) {
  const { t, derleme } = ctx;
  return html`<footer class="alt kap${sinif ? ` ${sinif}` : ''}">
<p class="kunye-yazi">${zenginMetin(t, 'kunye.site', { tarih: zaman(ctx, derleme.tarih), commit: derleme.commit })} ${t('kunye.telif', { yil: derleme.yil })}</p>
</footer>`;
}

/** Düğmenin metin parçaları: gizli önek (proje adı), eylem, gizli orta (dosya adı), ek satır (boyut, sürüm). */
function dugmeParcalari(ctx, p, d) {
  const { t, dil } = ctx;
  if (d) {
    const olcu = ctx.bicim.boyut(d.bayt);
    return {
      u: d.url,
      a: dil === 'en' ? `${p.ad}: ` : `${p.ad} `,
      e: t(`indir.${d.eylem}`),
      b: `, ${d.ad}, `,
      k: `${olcu}, ${p.surum}`,
      r: `: ${p.ad}, ${d.ad}, ${olcu}`,
      f: 1,
    };
  }
  if (p.baskaOs === 'oyna') {
    return { u: ctx.oyunAdresi, a: `${p.ad}: `, e: t('indir.tarayicida'), b: ', ', k: t('indir.tarayiciEk'), r: `: ${p.ad}, ${t('indir.tarayicida')}` };
  }
  return { u: `#indir-${p.kimlik}`, a: `${p.ad}: `, e: t('indir.cihazYok'), b: '. ', k: t('indir.cihazYokEk'), r: `: ${p.ad}. ${t('indir.cihazYok')}`, y: 1 };
}

/**
 * İşletim sistemine göre indirme düğmesi (şartname bölüm 5 "İndir"). JS kapalıyken Windows dosyasına gider; bütün
 * platformlar İndirmeler bölümündeki tabloda listelidir. JS açıkken indir.js UA-CH (yedek: UA) ile uygun dosyayı
 * öne alır: verisi indirVerisi() bloğunda. Düğme iki satırlıdır (eylem; boyut ve sürüm), boyu ve en küçük genişliği
 * sabittir: metin değişince çevresindeki hiçbir kutu yer değiştirmez. Erişilebilir ad tam: "KolayKur Windows
 * sürümünü indir, KolayKur.exe, 71 MB, v1.0.0". kisa: içindekiler satırındaki tek satırlık "İndir" düğmesi.
 */
export function indirDugmesi(ctx, kimlik, { kisa = false, sinif = 'dugme-ikincil' } = {}) {
  const p = projeVerisi(ctx, kimlik);
  const win = p.dosyalar.find((d) => d.os === 'windows');
  const s = dugmeParcalari(ctx, p, win);
  if (kisa) {
    return html`<a class="dugme ${sinif} is-eylem" href="${s.u}" data-indir="${kimlik}" data-kisa><span class="indir-eylem">${ctx.t('isler.indir')}</span><span class="gizli indir-ad">${s.r}</span></a>`;
  }
  return html`<a class="dugme ${sinif} indir-dugme" href="${s.u}" data-indir="${kimlik}"><span class="gizli indir-on">${s.a}</span><span class="indir-eylem">${s.e}</span><span class="gizli indir-orta">${s.b}</span><span class="indir-ek">${s.k}</span></a>`;
}

/** indir.js verisi: proje başına işletim sistemi seçenekleri ve "Sonraki adım" metni (application/json, çalışmaz). */
export function indirVerisi(ctx, kimlikler) {
  const veri = { m: { s: ctx.t('indir.sonraki'), b: ctx.t('indir.sonrakiBag') } };
  for (const kimlik of kimlikler) {
    const p = projeVerisi(ctx, kimlik);
    const secenek = {};
    for (const d of p.dosyalar) if (d.os && !secenek[d.os]) secenek[d.os] = { ...dugmeParcalari(ctx, p, d), d: `dogrula-${kimlik}-${d.os}` };
    secenek.diger = dugmeParcalari(ctx, p, null);
    veri[kimlik] = secenek;
  }
  // </script> kapanışı JSON içinde oluşamasın.
  return ham(`<script type="application/json" id="indir-veri">${JSON.stringify(veri).replace(/</g, '\\u003c')}</script>`);
}

/**
 * İletişim adresi. Gizlilik kuralı gereği adres depoya yeni bir dosyada yeniden yazılmaz: yayındaki sitenin
 * (main 907c350) index.html'indeki mailto bağlantısından derlemede okunur. Git yoksa ya da commit bulunamazsa
 * çalışma ağacındaki eski index.html denenir; o da yoksa null döner ve iletişim bandı adressiz basılır.
 */
export const ADRES_KAYNAGI = '907c350:index.html';
let adresOnbellek;
export function iletisimAdresi() {
  if (adresOnbellek !== undefined) return adresOnbellek;
  const kaynaklar = [
    () => execFileSync('git', ['show', ADRES_KAYNAGI], { cwd: KOK, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
    () => readFileSync(join(KOK, 'index.html'), 'utf8'),
  ];
  adresOnbellek = null;
  for (const oku of kaynaklar) {
    try {
      const m = /href="mailto:([^"?]+@[^"?]+)"/.exec(oku());
      if (m) {
        adresOnbellek = m[1];
        break;
      }
    } catch {
      // sonraki kaynak
    }
  }
  return adresOnbellek;
}
