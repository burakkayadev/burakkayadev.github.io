// İki dilli 404 (şartname bölüm 5 "404", bölüm 6). Tek dosya (/404.html) her olmayan yolda HTTP 404 ile döner;
// bağlantılar kökten yazılır, derinlikten bağımsız çalışır. JS kapalıyken öneri üç projeyi birden sayar; JS açıkken
// dil.js yoldan en yakın projeyi seçer ve cümleyi data-oneri kalıbıyla tek projeye indirir (yakın proje yoksa
// liste kalır). İki cümle tek kaptadır (.nf-oneriler) ve kap bölümün son öğesidir: dil.js kabın yüksekliğini
// korur, cümleler kısalınca birbirine yapışık kalır, ayrılan boşluk kabın sonunda durur ve altındaki hiçbir kutu
// yer değiştirmez.

import { html } from './esc.mjs';
import { altbilgi, PROJELER, projeAdresi, ust, zenginMetin } from './ortak.mjs';

export default function nf(ctx) {
  const { tr, en } = ctx.metin;
  const ad = (kimlik) => ctx.veri.surumler?.projeler?.[kimlik]?.ad ?? kimlik;
  const liste = (dil, t) => {
    const baglar = PROJELER.map((p) => html`<a href="${projeAdresi(p.kimlik, dil)}" data-proje="${p.kimlik}">${ad(p.kimlik)}</a>`);
    return html`${baglar[0]}, ${baglar[1]} ${t('nf.veya')} ${baglar[2]}`;
  };
  const oneri = (dil, t) => html`<p class="spot nf-oneri"${dil === 'en' ? html` lang="en"` : ''} data-oneri="${t('nf.oneri', { proje: '{proje}' })}">${zenginMetin(t, 'nf.oneri', { proje: liste(dil, t) })}</p>`;
  return {
    baslik: `${tr('nf.baslik')} / ${en('nf.baslik')}`,
    aciklama: tr('nf.aciklama'),
    govde: html`${ust(ctx, { dilBagi: false, sinif: 'ust-kapak' })}
<main id="icerik" class="nf kapak">
<div class="kap nf-icerik">
<h1>${tr('nf.h1')}</h1>
<p class="nf-en" lang="en">${en('nf.h1')}</p>
<div class="nf-eylem"><a class="dugme dugme-birincil" href="/">${tr('nf.ana')}</a><a class="dugme dugme-ikincil" href="/en/" hreflang="en" lang="en">${en('nf.ana')}</a></div>
<div class="nf-oneriler">
${oneri('tr', tr)}
${oneri('en', en)}
</div>
</div>
</main>
${altbilgi(ctx)}`,
  };
}
