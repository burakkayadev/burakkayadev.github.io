// Ana sayfa (şartname bölüm 2 "Ana sayfa sırası", bölüm 6 "İçerik iskeleti"; 4. paket). Sıra ve kimlikler sabit:
// başlık şeridi, #intro (sarı kapak), #isler (içindekiler), #tl, #tt ve #kk (>=1280'de yan yana), #indir,
// #about (içinde eski bağlantılar için boş span#how), #contact (sarı kapanış bandı) ve altbilgi künyesi.
// Sayfadaki her sayı derlemede gerçek kaynaktan gelir: sürüm, tarih, boyut ve özet veri/surumler.json'dan, lig,
// ülke ve kulüp sayısı veri/oyun.json'dan, kapak çizimi ve kanıt satırı veri/motor-kaydi.json'dan.
//
// Etkileşimli adalar (6. paket) bu şablona data-ada="<ad>" öğesiyle eklenir: TL künyesinin altına taktik tahtası,
// KolayKur bölümüne "Kurulum listeni hazırla". Masaüstündeki Oyna penceresi (oyna.js) aynı bağlantıları kullanır.

import { kapakKopyasi, kapakSvg } from '../svg/kapak.mjs';
import { html } from './esc.mjs';
import {
  altbilgi, boyut, iletisimAdresi, indirDugmesi, indirVerisi, projeAdresi, projeSayfasiVar, projeVerisi, ust, zaman, zenginMetin,
} from './ortak.mjs';

const SITE = 'https://burakkayadev.com';
const HESAPLAR = Object.freeze([
  ['github', 'https://github.com/burakkayadev'],
  ['x', 'https://x.com/burakkayadev'],
  ['instagram', 'https://www.instagram.com/burakkayadev/'],
]);
const TT_ADIMLAR = Object.freeze(['tt-adim-1', 'tt-adim-2', 'tt-adim-3', 'tt-adim-4']);
const GUN = 86_400_000;

/** Künye (<dl>): [[terim, açıklama], ...]. */
const kunye = (satirlar, sinif = '') => html`<dl class="kunye${sinif ? ` ${sinif}` : ''}">${satirlar.map(([dt, dd]) => html`<div><dt>${dt}</dt><dd>${dd}</dd></div>`)}</dl>`;

export default function ana(ctx) {
  const { t, dil, veri, gorseller, bicim, oyunAdresi } = ctx;
  const tl = projeVerisi(ctx, 'tl');
  const tt = projeVerisi(ctx, 'tt');
  const kk = projeVerisi(ctx, 'kk');
  const oyun = veri.oyun;
  const kayit = veri['motor-kaydi'];
  if (!oyun?.lig || !kayit) throw new Error('ana: veri/oyun.json ya da veri/motor-kaydi.json yok');
  const sayi = (n) => bicim.sayi(n);
  const kanit = t('ana.kanit', { pas: kayit.atak.pas, dakika: kayit.gol.dakika, surum: kayit.motor.surum, tarih: bicim.tarih(kayit.motor.tarih) });
  const ilkYuk = oyun.ilkYukleme?.bayt;
  const oynaNot = ilkYuk ? t('ana.oynaNot', { mb: sayi(Math.round(ilkYuk / 1_048_576)) }) : t('ana.oynaNotOlcumsuz');
  const adres = iletisimAdresi();
  const kare = (kimlik) => gorseller.kareler[kimlik];

  // İçindekiler satırı: ad bağlantısı ::after ile bütün satırı kaplar, eylem düğmesi ayrı odak durağıdır.
  const satir = (p, eylem) => html`<li class="is">
<h3 class="is-ad"><a class="is-bag" href="${projeAdresi(p.kimlik, dil, { anaSayfada: true })}">${p.ad}</a></h3>
<p class="is-ne">${t(`isler.${p.kimlik}.ne`, { lig: sayi(oyun.lig) })}</p>
<p class="is-kunye kunye-yazi"><span>${t(`isler.${p.kimlik}.platform`)}</span><span class="ayrac">; </span><span>${p.surum}, ${zaman(ctx, p.tarih)}</span></p>
${eylem}
</li>`;

  // Sürüm künyesi tablosu: satırın kendisi indirme bağlantısıdır; Doğrula tam özeti ve denetleme satırını açar.
  const tablo = (p) => html`<table class="surum" id="indir-${p.kimlik}">
<caption><span class="surum-ad">${p.ad}</span> <span class="surum-no">${p.surum}, ${zaman(ctx, p.tarih)}</span> <a href="${p.notlar}">${t('indir.notlar')}<span class="gizli">: ${p.ad} ${p.surum}</span></a></caption>
<thead><tr><th scope="col">${t('indir.dosya')}</th><th scope="col" class="sutun-platform">${t('indir.platform')}</th><th scope="col" class="sutun-boyut">${t('indir.boyut')}</th></tr></thead>
${p.dosyalar.map((d) => {
    const komut = d.komut === 'sh' ? `sha256sum ${d.ad}` : `Get-FileHash .\\${d.ad} -Algorithm SHA256`;
    const kim = `${p.kimlik}-${d.os ?? 'tasinabilir'}`;
    return html`<tbody>
<tr><th scope="row" class="sutun-dosya"><a href="${d.url}"><span class="gizli">${dil === 'en' ? `${p.ad}: ` : `${p.ad} `}${t(`indir.${d.eylem}`)}, </span>${d.ad}<span class="gizli">, ${bicim.boyut(d.bayt)}</span></a><span class="dar-platform">${t(`indir.platformlar.${d.platform}`)}</span></th><td class="sutun-platform">${t(`indir.platformlar.${d.platform}`)}</td><td class="sutun-boyut">${boyut(ctx, d.bayt)}</td></tr>
<tr class="dogrula-satir"><td colspan="3"><details id="dogrula-${kim}"><summary>${t('indir.dogrula')}<span class="gizli">: ${d.ad}</span></summary><div class="dogrula-icerik">
<p class="kunye-yazi">${t('indir.ozet')}</p><p><code>${d.ozet}</code></p>
<p class="kunye-yazi">${t(d.komut === 'sh' ? 'indir.komutLinux' : 'indir.komut')}</p><div class="komut"><code id="komut-${kim}">${komut}</code><button class="kopya" type="button" data-kopyala="#komut-${kim}" data-elle="${t('kopya.elle')}"><span class="kopya-yuz"><span class="kopya-hazir">${t('kopya.kopyala')}<span class="gizli">: ${d.ad}</span></span><span class="kopya-tamam" aria-hidden="true">${t('kopya.kopyalandi')}</span></span></button></div>
</div></details></td></tr>
</tbody>`;
  })}
</table>`;

  const derlemeAni = Date.parse(ctx.derleme.tarih);
  const yayinSayisi = ['tl', 'tt', 'kk']
    .flatMap((k) => veri.surumler.projeler[k].yayinlar)
    .filter((y) => !y.prerelease && derlemeAni - Date.parse(y.published_at) <= 90 * GUN).length;

  const ttKareler = TT_ADIMLAR.map((k) => html`<li>${gorseller.resim(k, { dil, boyutlar: '(min-width: 1280px) 22vw, (min-width: 768px) 45vw, 90vw', altyazi: true })}</li>`);
  const kanitCizim = (sinif) => html`<figcaption class="kunye-yazi${sinif ? ` ${sinif}` : ''}">${kanit}</figcaption>`;

  const govde = html`${ust(ctx, { anaSayfada: true, sinif: 'ust-kapak' })}
<main id="icerik">
<section id="intro" class="kapak" aria-labelledby="kapak-h1">
<div class="kap izgara kapak-izgara">
<div class="kapak-metin">
<h1 id="kapak-h1">${t('ana.h1')}</h1>
<p class="spot">${t('ana.spot')}</p>
<div class="kapak-eylem">
<a class="dugme dugme-birincil" href="${oyunAdresi}">${t('ana.oyna')}</a>
<a class="dugme dugme-ikincil" href="#indir">${t('ana.indirmeler')}</a>
</div>
<p class="kunye-yazi oyna-not">${oynaNot}</p>
</div>
<figure class="kapak-cizim">
<div class="cizim-alan">${kapakSvg(kayit, { etiket: t('ana.cizim') })}</div>
${kanitCizim('kapak-kanit')}
</figure>
</div>
</section>
<section id="isler" class="kap isler" aria-labelledby="isler-h2">
<h2 id="isler-h2">${t('bolum.isler')}</h2>
<ul class="is-liste">
${satir(tl, html`<a class="dugme dugme-ikincil is-eylem" href="${oyunAdresi}">${t('isler.oyna')}<span class="gizli">: ${tl.ad}</span></a>`)}
${satir(tt, indirDugmesi(ctx, 'tt', { kisa: true }))}
${satir(kk, indirDugmesi(ctx, 'kk', { kisa: true }))}
</ul>
</section>
<section id="tl" class="gece tl" aria-labelledby="tl-h2">
<div class="kap izgara tl-ust">
<div class="tl-metin">
<h2 id="tl-h2">${tl.ad}</h2>
<p>${t('proje.tl.metin')}</p>
<div class="eylem-sira">
<a class="dugme dugme-birincil" href="${oyunAdresi}">${t('isler.oyna')}<span class="gizli">: ${tl.ad}</span></a>
${indirDugmesi(ctx, 'tl')}
${projeSayfasiVar() ? html`<a class="yazi-bag" href="${projeAdresi('tl', dil)}">${t('proje.yazi')}<span class="gizli">: ${tl.ad}</span></a>` : ''}
</div>
</div>
${kunye([
    [t('proje.surum'), tl.surum],
    [t('proje.yayin'), zaman(ctx, tl.tarih)],
    [t('proje.tl.lig'), t('proje.tl.ligDeger', { lig: sayi(oyun.lig), kadin: sayi(oyun.ligKadin) })],
    [t('proje.tl.ulke'), sayi(oyun.ulke)],
    [t('proje.tl.kulup'), sayi(oyun.kulup)],
    [t('proje.platform'), t('proje.tl.platformDeger')],
  ], 'tl-kunye')}
</div>
<figure class="levha">
${gorseller.resim('tl-gece', { dil, boyutlar: '100vw' })}
<figcaption class="kap kunye-yazi">${kare('tl-gece').altyazi[dil]}</figcaption>
</figure>
<figure class="kap tl-cizim">
${kapakKopyasi({ etiket: t('ana.cizim') })}
${kanitCizim()}
</figure>
</section>
<div class="kap izgara araclar">
<section id="tt" class="arac" aria-labelledby="tt-h2">
<h2 id="tt-h2">${tt.ad}</h2>
<p>${t('proje.tt.metin')}</p>
<h3>${t('proje.tt.adimlar')}</h3>
<ol class="adimlar">${ttKareler}</ol>
${kunye([
    [t('proje.surum'), tt.surum],
    [t('proje.yayin'), zaman(ctx, tt.tarih)],
    [t('proje.platform'), t('proje.tt.platformDeger')],
  ])}
<div class="eylem-sira">${indirDugmesi(ctx, 'tt')}</div>
</section>
<section id="kk" class="arac" aria-labelledby="kk-h2">
<h2 id="kk-h2">${kk.ad}</h2>
<p>${t('proje.kk.metin')}</p>
${gorseller.resim('kk-uygulama', { dil, boyutlar: '(min-width: 1280px) 46vw, 90vw', altyazi: true, sinif: 'arac-kare' })}
${kunye([
    [t('proje.surum'), kk.surum],
    [t('proje.yayin'), zaman(ctx, kk.tarih)],
    [t('proje.platform'), t('proje.kk.platformDeger')],
  ])}
<div class="eylem-sira">${indirDugmesi(ctx, 'kk')}</div>
</section>
</div>
<section id="indir" class="kap indir" aria-labelledby="indir-h2">
<h2 id="indir-h2">${t('bolum.indir')}</h2>
${[tl, tt, kk].map(tablo)}
<p class="kunye-yazi indir-ozet">${yayinSayisi === 1 ? t('indir.yayinBir') : t('indir.yayinlar', { n: sayi(yayinSayisi) })} ${zenginMetin(t, 'indir.sonDogrulama', { tarih: zaman(ctx, veri.surumler.sonDogrulama) })}</p>
</section>
<section id="about" class="kap hakkimda" aria-labelledby="about-h2">
<span id="how"></span>
<h2 id="about-h2">${t('bolum.hakkimda')}</h2>
<div class="hakkimda-metin">
<p>${t('hakkimda.p1')}</p>
<p>${t('hakkimda.p2')}</p>
<p>${t('hakkimda.p3')}</p>
</div>
</section>
<section id="contact" class="kapanis" aria-labelledby="contact-h2">
<div class="kap izgara kapanis-izgara">
<h2 id="contact-h2">${t('bolum.iletisim')}</h2>
<p class="kapanis-metin">${t('iletisim.metin')}</p>
${adres ? html`<p class="eposta"><a id="eposta" href="mailto:${adres}">${adres}</a></p>
<p class="eposta-eylem"><button class="dugme dugme-ikincil kopya" type="button" data-kopyala="#eposta" data-elle="${t('kopya.elle')}"><span class="kopya-yuz"><span class="kopya-hazir">${t('iletisim.kopyala')}</span><span class="kopya-tamam" aria-hidden="true">${t('kopya.kopyalandi')}</span></span></button></p>` : ''}
<ul class="hesaplar" aria-label="${t('iletisim.baglar')}">${HESAPLAR.map(([ad, url]) => html`<li><a href="${url}" rel="me">${t(`iletisim.${ad}`)}</a></li>`)}</ul>
</div>
</section>
${indirVerisi(ctx, ['tl', 'tt', 'kk'])}
</main>
${altbilgi(ctx, { sinif: 'kapanis-alt' })}`;

  const sayfaAdresi = `${SITE}${dil === 'en' ? '/en/' : '/'}`;
  const kisi = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    '@id': `${SITE}/#kisi`,
    name: 'Burak Kaya',
    url: `${SITE}/`,
    sameAs: HESAPLAR.map(([, url]) => url),
  };
  const site = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${SITE}/#site`,
    name: 'Burak Kaya',
    url: sayfaAdresi,
    inLanguage: dil,
    publisher: { '@id': `${SITE}/#kisi` },
  };

  return {
    baslik: t('ana.baslik'),
    aciklama: t('ana.aciklama'),
    og: gorseller.og?.ana?.[dil],
    jsonld: [kisi, site],
    govde,
  };
}
