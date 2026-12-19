// HTML'e giren her değerin geçtiği kaçış katmanı.
//
//   esc(deger)          & < > " ' karakterlerini varlığa çevirir; metin ve tırnaklı öznitelik
//                       içinde güvenlidir. null, undefined ve false boş dizgi olur.
//   html`...${x}...`    etiketli şablon: her ara değer esc()'ten geçer. İç içe html`` sonuçları
//                       (Ham) olduğu gibi eklenir, diziler birleştirilir. Düz nesne hata verir.
//   ham(dizgi)          önceden güvenli olduğu bilinen HTML parçası (ör. derlemenin ürettiği
//                       SVG). Kullanıcı ya da veri dosyası metni için KULLANILMAZ.
//
// Öznitelik değerleri şablonda her zaman çift tırnak içinde yazılır.

const VARLIK = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(deger) {
  if (deger === null || deger === undefined || deger === false) return '';
  return String(deger).replace(/[&<>"']/g, (karakter) => VARLIK[karakter]);
}

export class Ham {
  #metin;

  constructor(metin) {
    this.#metin = String(metin);
  }

  toString() {
    return this.#metin;
  }
}

export const ham = (metin) => new Ham(metin);

function parca(deger) {
  if (deger instanceof Ham) return deger.toString();
  if (Array.isArray(deger)) return deger.map(parca).join('');
  if (deger !== null && typeof deger === 'object') {
    throw new TypeError('html``: düz nesne HTML\'e yazılamaz; önce bir alanını seçin.');
  }
  return esc(deger);
}

export function html(dizgiler, ...degerler) {
  let cikti = dizgiler[0];
  for (let i = 0; i < degerler.length; i += 1) cikti += parca(degerler[i]) + dizgiler[i + 1];
  return new Ham(cikti);
}
