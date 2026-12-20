// Altyapı birim sınamaları: node --test "sinama/*.test.mjs" (npm test).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { after, describe, mock, test } from 'node:test';
import vm from 'node:vm';

import {
  cspMetni, etkinBasliklar, headersCoz, headersMetni, KALICI_YOLLAR, ONBELLEK, ozet,
} from '../betikler/basliklar.mjs';
import {
  adalariKur, basBetigiDerle, ciktiyiDogrula, derle, KOK, modulGirisi, NODE_ARALIGI, SAYFALAR, spekKurallari,
  surumAraligindaMi,
} from '../betikler/derle.mjs';
import {
  belirtecleriOku, kontrast, kontrastlariOlc, mp4Denetimi, SAYDAMLIK, satirIciBetikler, ustDuzeyBol, yaziTipiYukleme,
  yaziYuzuKarari, yedekAstari,
} from '../betikler/dogrula.mjs';
import { esc, ham, html } from '../kaynak/sablon/esc.mjs';
import { ASTAR, bicimleyici, sozluk } from '../kaynak/sablon/yerlesim.mjs';

const okuJson = async (yol) => JSON.parse(await readFile(join(KOK, yol), 'utf8'));

describe('esc() ve html``', () => {
  test('beş özel karakteri varlığa çevirir', () => {
    assert.equal(esc(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  });

  test('null, undefined ve false boş; sayılar metin olur', () => {
    assert.equal(esc(null), '');
    assert.equal(esc(undefined), '');
    assert.equal(esc(false), '');
    assert.equal(esc(0), '0');
    assert.equal(esc(12.5), '12.5');
  });

  test('html`` her ara değeri kaçışlar; öznitelikten taşma olmaz', () => {
    const kotu = '" onmouseover="alert(1)';
    const cikti = html`<p title="${kotu}">${'<script>x</script>'}</p>`.toString();
    assert.equal(cikti, '<p title="&quot; onmouseover=&quot;alert(1)">&lt;script&gt;x&lt;/script&gt;</p>');
    assert.doesNotMatch(cikti, /"\s+onmouseover="/);
  });

  test('iç içe html`` ve diziler bir kez kaçışlanır', () => {
    const liste = html`<ul>${['a', '<b>'].map((x) => html`<li>${x}</li>`)}</ul>`;
    assert.equal(liste.toString(), '<ul><li>a</li><li>&lt;b&gt;</li></ul>');
  });

  test('ham() olduğu gibi geçer; düz nesne hata verir', () => {
    assert.equal(html`${ham('<svg></svg>')}`.toString(), '<svg></svg>');
    assert.throws(() => html`${{ a: 1 }}`, TypeError);
  });
});

describe('metin kaynağı ve biçimleyiciler', () => {
  test('sözlük anahtarı ve yer tutucuyu çözer; eksikte derlemeyi durdurur', async () => {
    const t = sozluk('tr', await okuJson('kaynak/metin/tr.json'));
    assert.equal(t('ana.h1'), 'Futbol menajerlik oyunu ve Windows araçları yapıyorum.');
    assert.equal(t('ana.oynaNot', { mb: 12 }), 'Kurulum gerekmez; ilk açılışta yaklaşık 12 MB iner.');
    assert.throws(() => t('ana.yok'), /Metin yok: tr\.ana\.yok/);
    assert.throws(() => t('ana.oynaNot'), /Yer tutucu değeri yok/);
  });

  test('TR ve EN aynı anahtarları taşır', async () => {
    const duz = (o, on = '') => Object.entries(o).flatMap(([a, d]) => (typeof d === 'object' ? duz(d, `${on}${a}.`) : [`${on}${a}`]));
    const tr = duz(await okuJson('kaynak/metin/tr.json')).sort();
    const en = duz(await okuJson('kaynak/metin/en.json')).sort();
    assert.deepEqual(tr, en);
  });

  test('tarih, sayı ve boyut dilin biçiminde; saat dilimi sabit', () => {
    const tr = bicimleyici('tr');
    const en = bicimleyici('en');
    assert.equal(tr.tarih('2026-12-15T12:00:00+03:00'), '15.12.2026');
    assert.equal(en.tarih('2026-12-15T12:00:00+03:00'), '15 Dec 2026');
    assert.equal(tr.tarih('2026-12-15T23:30:00Z'), '16.12.2026');
    assert.equal(tr.isoTarih('2026-12-15T23:30:00Z'), '2026-12-16');
    assert.equal(tr.sayi(0.31), '0,31');
    assert.equal(en.sayi(0.31), '0.31');
    assert.equal(tr.boyut(505_413_632), '482 MB');
    assert.equal(tr.boyut(74_479_222), '71 MB');
    assert.equal(tr.boyut(4.5 * 1024 * 1024), '4,5 MB');
    assert.equal(en.boyut(4.5 * 1024 * 1024), '4.5 MB');
    assert.equal(en.boyut(185 * 1024), '185 KB');
  });
});

describe('güvenlik başlıkları (basliklar.mjs)', () => {
  const SARTNAME = "default-src 'none'; script-src 'self' 'sha256-A' https://static.cloudflareinsights.com; "
    + "style-src 'self'; img-src 'self' data:; media-src https://burakkayadev.github.io; font-src 'self'; "
    + "connect-src 'self' https://cloudflareinsights.com; frame-src https://burakkayadev.github.io; "
    + "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

  test('özet bilinen SHA-256 değerini verir', () => {
    assert.equal(ozet(''), "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='");
    const icerik = 'console.log("ı")';
    assert.equal(ozet(icerik), `'sha256-${createHash('sha256').update(Buffer.from(icerik, 'utf8')).digest('base64')}'`);
  });

  test('CSP şartname bölüm 8 ile birebir; meta sürümünde frame-ancestors yok', () => {
    assert.equal(cspMetni(["'sha256-A'"]), SARTNAME);
    assert.equal(cspMetni(["'sha256-A'"], { meta: true }), SARTNAME.replace("; frame-ancestors 'none'", ''));
    assert.doesNotMatch(cspMetni(["'sha256-A'"]), /unsafe/);
  });

  test('özetler sıralanır ve tekilleşir', () => {
    assert.match(cspMetni(["'sha256-B'", "'sha256-A'", "'sha256-B'"]), /script-src 'self' 'sha256-A' 'sha256-B' https:/);
  });

  test('Cloudflare birleştirme kuralıyla HTML ve özetli dosyalarda tek Cache-Control', () => {
    const kurallar = headersCoz(headersMetni(["'sha256-A'"]));
    assert.equal(etkinBasliklar(kurallar, '/').get('cache-control'), ONBELLEK.html);
    assert.equal(etkinBasliklar(kurallar, '/en/').get('cache-control'), ONBELLEK.html);
    for (const desen of KALICI_YOLLAR) {
      const yol = desen.replace('*', 'site.0123456789.dosya');
      const b = etkinBasliklar(kurallar, yol);
      assert.equal(b.get('cache-control'), ONBELLEK.kalici, yol);
      assert.match(b.get('content-security-policy'), /^default-src 'none'/);
    }
    assert.ok(headersMetni([]).split('\n').every((s) => s.length <= 2000));
  });

  test('benzetim: ayrılmayan başlık virgülle birleşir, ! ile ayrılan yeniden yazılır', () => {
    const kurallar = headersCoz('/*\n  X-A: 1\n  X-B: 1\n/a/*\n  X-A: 2\n  ! X-B\n  X-B: 2\n');
    const b = etkinBasliklar(kurallar, '/a/x');
    assert.equal(b.get('x-a'), '1, 2');
    assert.equal(b.get('x-b'), '2');
  });
});

describe('baş betiği (kaynak/ada/bas.js)', async () => {
  const FONT = '/fonts/bricolage-site.0123456789.woff2';
  const kod = await basBetigiDerle(FONT);

  const KOKEN = 'https://burakkayadev.com';

  function calistir({ lang = 'tr', karsi = '/en/', search = '', hash = '', depo = {}, depoHatasi = false, referrer = '' } = {}) {
    const yonlendirme = [];
    const siniflar = new Set();
    const kok = { lang, dataset: karsi ? { karsi } : {}, classList: { add: (s) => siniflar.add(s) } };
    const pencere = {};
    Object.defineProperty(pencere, 'localStorage', {
      get() {
        if (depoHatasi) throw new Error('SecurityError');
        return { getItem: (a) => depo[a] ?? null };
      },
    });
    vm.runInNewContext(kod, {
      document: { documentElement: kok, referrer },
      location: { origin: KOKEN, search, hash, replace: (u) => yonlendirme.push(u) },
      navigator: { language: 'en-US' },
      URLSearchParams,
      window: pencere,
    });
    return { kok, siniflar, yonlendirme };
  }

  // Tarayıcı benzetimi: adresi açar, baş betiğinin yönlendirmelerini (location.replace) izler.
  // Yönlendirmeden sonra referrer, yönlendiren sayfanın adresidir (aynı kök).
  const SAYFA = { '/': { lang: 'tr', karsi: '/en/' }, '/en/': { lang: 'en', karsi: '/' } };
  function gezin(adres, { depo = {}, referrer = '' } = {}) {
    const adresler = [adres];
    let simdiki = new URL(adres, KOKEN);
    let onceki = referrer;
    for (let adim = 0; adim < 4; adim++) {
      const sayfa = SAYFA[simdiki.pathname];
      const { yonlendirme } = calistir({ ...sayfa, search: simdiki.search, hash: simdiki.hash, depo, referrer: onceki });
      assert.ok(yonlendirme.length <= 1, `tek sayfada birden çok yönlendirme: ${yonlendirme}`);
      if (!yonlendirme.length) return { adresler, yonlendirmeSayisi: adresler.length - 1, dil: sayfa.lang, son: simdiki };
      onceki = simdiki.href;
      simdiki = new URL(yonlendirme[0], simdiki);
      adresler.push(`${simdiki.pathname}${simdiki.search}${simdiki.hash}`);
    }
    assert.fail(`yönlendirme döngüsü: ${adresler.join(' -> ')}`);
  }

  test('küçültülmüş hali 600 bayt bütçesinde ve satır içi yazılabilir', () => {
    assert.ok(Buffer.byteLength(kod) <= 600, `${Buffer.byteLength(kod)} B`);
    assert.doesNotMatch(kod, /<\/script|<!--/i);
  });

  test('kayıtlı tema ilk boyamadan önce yazılır; geçersiz değer yok sayılır', () => {
    assert.equal(calistir({ depo: { tema: 'koyu' } }).kok.dataset.tema, 'koyu');
    assert.equal(calistir({ depo: { tema: 'acik' } }).kok.dataset.tema, 'acik');
    assert.equal(calistir({ depo: { tema: 'mavi' } }).kok.dataset.tema, undefined);
    assert.ok(calistir().siniflar.has('js'));
  });

  test('yazı yüzü (L-9): .f1 yalnız işaret bu derlemenin font yolunu gösterirken açılır; font yolu derlemede yazılır', async () => {
    assert.ok(kod.includes(JSON.stringify(FONT)), 'font yolu baş betiğinde yok');
    assert.doesNotMatch(kod, /FONT_YOLU/);
    assert.ok(calistir({ depo: { f1: FONT } }).siniflar.has('f1'));
    assert.ok(!calistir().siniflar.has('f1'));
    assert.ok(!calistir({ depo: { f1: '1' } }).siniflar.has('f1'));
    assert.ok(!calistir({ depo: { f1: '/fonts/bricolage-site.eskiozet00.woff2' } }).siniflar.has('f1'));
    assert.ok(!calistir({ depo: { f1: FONT }, depoHatasi: true }).siniflar.has('f1'));
    // Yönlendiren sayfa da karar verir; sınıf yönlendirmeden önce, ilk boyamadan önce konur.
    const yon = calistir({ search: '?lang=en', depo: { f1: FONT } });
    assert.ok(yon.siniflar.has('f1'));
    assert.deepEqual(yon.yonlendirme, ['/en/?lang=en']);
    await assert.rejects(basBetigiDerle(), /font yolu geçersiz/);
    await assert.rejects(basBetigiDerle('fonts/x.woff2'), /font yolu geçersiz/);
  });

  test('localStorage erişimi hata verirse sessiz geçer', () => {
    const s = calistir({ depoHatasi: true });
    assert.equal(s.kok.dataset.tema, undefined);
    assert.deepEqual(s.yonlendirme, []);
  });

  test('?lang=en TR sayfasından /en/ karşılığına; sorgu ve çapa taşınır', () => {
    assert.deepEqual(calistir({ search: '?lang=en', hash: '#tl' }).yonlendirme, ['/en/?lang=en#tl']);
    assert.deepEqual(calistir({ search: '?utm_source=x&lang=en' }).yonlendirme, ['/en/?utm_source=x&lang=en']);
  });

  test('daha önce EN seçen ziyaretçi dışarıdan girişte kökten /en/e; tarayıcı dili okunmaz', () => {
    assert.deepEqual(calistir({ depo: { dil: 'en' }, hash: '#contact' }).yonlendirme, ['/en/#contact']);
    assert.deepEqual(calistir({ depo: { dil: 'en' }, referrer: 'https://www.google.com/' }).yonlendirme, ['/en/']);
    assert.deepEqual(calistir().yonlendirme, []);
  });

  test('açık ?lang=tr kayıtlı tercihi ezer; EN sayfası TR tercihine göre yönlenmez', () => {
    assert.deepEqual(calistir({ search: '?lang=tr', depo: { dil: 'en' } }).yonlendirme, []);
    assert.deepEqual(calistir({ lang: 'en', karsi: '/', depo: { dil: 'tr' } }).yonlendirme, []);
    assert.deepEqual(calistir({ lang: 'en', karsi: '/', search: '?lang=tr' }).yonlendirme, ['/?lang=tr']);
    assert.deepEqual(calistir({ lang: 'en', karsi: '/', search: '?lang=en' }).yonlendirme, []);
  });

  test('/en/?lang=tr + kayıtlı en: tek yönlendirmeyle TR sayfasında biter', () => {
    const g = gezin('/en/?lang=tr#tl', { depo: { dil: 'en' } });
    assert.deepEqual(g.adresler, ['/en/?lang=tr#tl', '/?lang=tr#tl']);
    assert.equal(g.yonlendirmeSayisi, 1);
    assert.equal(g.dil, 'tr');
    // Dışarıdan gelen bağlantıda da (referrer başka kök) aynı sonuç.
    const d = gezin('/en/?lang=tr#tl', { depo: { dil: 'en' }, referrer: 'https://github.com/burakkayadev' });
    assert.equal(d.yonlendirmeSayisi, 1);
    assert.equal(d.dil, 'tr');
  });

  test('/?lang=en + kayıtlı tr: tek yönlendirmeyle EN sayfasında biter', () => {
    const g = gezin('/?lang=en#kk', { depo: { dil: 'tr' } });
    assert.deepEqual(g.adresler, ['/?lang=en#kk', '/en/?lang=en#kk']);
    assert.equal(g.yonlendirmeSayisi, 1);
    assert.equal(g.dil, 'en');
    // Açık seçim olmadan dil zaten doğruysa yönlendirme yok.
    assert.equal(gezin('/?lang=tr', { depo: { dil: 'en' } }).yonlendirmeSayisi, 0);
    assert.equal(gezin('/en/?lang=en', { depo: { dil: 'tr' } }).yonlendirmeSayisi, 0);
  });

  test('site içi gezinme kayıtlı EN tercihine geri yönlendirilmez (dil bağlantısıyla Türkçeye geçiş)', () => {
    const icten = gezin('/#about', { depo: { dil: 'en' }, referrer: `${KOKEN}/en/#about` });
    assert.equal(icten.yonlendirmeSayisi, 0);
    assert.equal(icten.dil, 'tr');
    // Kökü taklit eden başka alan adı site içi sayılmaz.
    assert.equal(gezin('/', { depo: { dil: 'en' }, referrer: 'https://burakkayadev.com.example.net/' }).dil, 'en');
    assert.equal(gezin('/', { depo: { dil: 'en' }, referrer: 'https://burakkayadev.github.io/' }).dil, 'en');
  });

  test('localStorage hiç okunamazken ?lang yine tek yönlendirmeyle çalışır', () => {
    const { yonlendirme } = calistir({ lang: 'en', karsi: '/', search: '?lang=tr', depoHatasi: true });
    assert.deepEqual(yonlendirme, ['/?lang=tr']);
  });

  test('karşılığı olmayan sayfa (404) yönlendirmez', () => {
    assert.deepEqual(calistir({ karsi: null, depo: { dil: 'en' }, search: '?lang=en' }).yonlendirme, []);
  });
});

describe('ada yükleyici (adalariKur)', () => {
  const METIN = {
    adres: 'https://touchline27.com/oyna/',
    tr: { yukleniyor: 'Yükleniyor', hata: 'Şekil açılamadı.', hataBag: 'Oyunu tarayıcıda aç' },
    en: { yukleniyor: 'Loading', hata: 'The figure couldn’t open.', hataBag: 'Open the game' },
  };

  function oge(etiket, ada) {
    return {
      etiket,
      dataset: ada ? { ada } : {},
      oz: new Map(),
      cocuklar: [],
      textContent: '',
      href: '',
      setAttribute(a, d) { this.oz.set(a, d); },
      removeAttribute(a) { this.oz.delete(a); },
      append(c) { this.cocuklar.push(c); c.ust = this; },
      remove() { this.ust.cocuklar = this.ust.cocuklar.filter((c) => c !== this); },
      replaceChildren(...c) { this.cocuklar = c; },
      querySelector(secici) {
        assert.equal(secici, ':scope > [data-ada-durum]');
        return this.cocuklar.find((c) => c?.oz?.has('data-ada-durum')) ?? null;
      },
    };
  }

  function ortam({ lang = 'tr', koklar, gozcu = false }) {
    const gozculer = [];
    globalThis.document = {
      documentElement: { lang },
      querySelectorAll: () => koklar,
      createElement: (e) => oge(e),
    };
    globalThis.window = {};
    delete globalThis.IntersectionObserver;
    if (gozcu) {
      globalThis.window.IntersectionObserver = class {
        constructor(geri, secenek) {
          this.geri = geri;
          this.secenek = secenek;
          this.izlenen = new Set();
          gozculer.push(this);
        }

        observe(h) { this.izlenen.add(h); }

        unobserve(h) { this.izlenen.delete(h); }
      };
      globalThis.IntersectionObserver = globalThis.window.IntersectionObserver;
    }
    return gozculer;
  }

  const bekle = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  };

  after(() => {
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.IntersectionObserver;
  });

  test('başarılı ada öğesiyle kurulur, durum satırı kalmaz', async () => {
    const kok = oge('div', 'taktik');
    ortam({ koklar: [kok] });
    adalariKur({ taktik: async () => ({ default: (k) => { k.kuruldu = true; } }) }, METIN);
    await bekle();
    assert.equal(kok.kuruldu, true);
    assert.equal(kok.oz.has('aria-busy'), false);
    assert.equal(kok.cocuklar.length, 0);
  });

  test('yükleme hatasında şartname mesajı ve oyun bağlantısı', async () => {
    const kok = oge('div', 'taktik');
    ortam({ koklar: [kok] });
    adalariKur({ taktik: async () => { throw new Error('ağ'); } }, METIN);
    await bekle();
    const [durum] = kok.cocuklar;
    assert.equal(durum.oz.get('role'), 'status');
    assert.equal(durum.cocuklar[0], 'Şekil açılamadı. ');
    assert.equal(durum.cocuklar[1].href, METIN.adres);
    assert.equal(durum.cocuklar[1].textContent, METIN.tr.hataBag);
  });

  test('bilinmeyen ada da hata durumuna düşer', async () => {
    const kok = oge('div', 'yok');
    ortam({ koklar: [kok], lang: 'en' });
    adalariKur({}, METIN);
    await bekle();
    assert.equal(kok.cocuklar[0].cocuklar[1].textContent, METIN.en.hataBag);
  });

  test('300 ms aşılırsa "Yükleniyor" ve aria-busy; bitince kalkar', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const kok = oge('div', 'tekrar');
      ortam({ koklar: [kok] });
      let bitir;
      adalariKur({ tekrar: () => new Promise((r) => { bitir = r; }) }, METIN);
      mock.timers.tick(299);
      assert.equal(kok.oz.has('aria-busy'), false);
      mock.timers.tick(2);
      assert.equal(kok.oz.get('aria-busy'), 'true');
      assert.equal(kok.cocuklar[0].textContent, 'Yükleniyor');
      bitir({ default: () => {} });
      await bekle();
      assert.equal(kok.oz.has('aria-busy'), false);
      assert.equal(kok.cocuklar.length, 0);
    } finally {
      mock.timers.reset();
    }
  });

  test('IntersectionObserver varsa yalnız görünür alana yaklaşınca yükler', async () => {
    const kok = oge('div', 'taktik');
    const gozculer = ortam({ koklar: [kok], gozcu: true });
    let cagri = 0;
    adalariKur({ taktik: async () => { cagri += 1; return { default: () => {} }; } }, METIN);
    const [g] = gozculer;
    assert.equal(g.secenek.rootMargin, '200px 0px');
    assert.equal(cagri, 0);
    g.geri([{ isIntersecting: false, target: kok }]);
    assert.equal(cagri, 0);
    g.geri([{ isIntersecting: true, target: kok }]);
    await bekle();
    assert.equal(cagri, 1);
    assert.equal(g.izlenen.has(kok), false);
  });

  test('sayfada ada yoksa hiçbir şey yapmaz', () => {
    ortam({ koklar: [] });
    assert.doesNotThrow(() => adalariKur({}, METIN));
  });
});

describe('derleme (derle.mjs)', () => {
  const geciciler = [];
  // Yalnız bu sınamanın mkdtemp ile açtığı derle-* klasörleri silinir.
  after(async () => {
    for (const d of geciciler) {
      const yol = relative(tmpdir(), d);
      if (basename(d).startsWith('derle-') && !yol.startsWith('..') && !yol.includes(':')) await rm(d, { recursive: true });
    }
  });

  async function liste(dizin, alt = '') {
    const sonuc = {};
    for (const ad of await readdir(join(dizin, alt))) {
      const yol = join(alt, ad);
      if ((await stat(join(dizin, yol))).isDirectory()) Object.assign(sonuc, await liste(dizin, yol));
      else sonuc[yol.split('\\').join('/')] = createHash('sha256').update(await readFile(join(dizin, yol))).digest('hex');
    }
    return sonuc;
  }

  test('modül girişi: hemen adalar gömülür, öbürleri ayrı parça', () => {
    const giris = modulGirisi(['tema', 'taktik'], { adres: 'x', tr: {}, en: {} });
    assert.match(giris, /import hemen0 from '\.\/tema\.js';/);
    assert.match(giris, /"taktik": \(\) => import\('\.\/taktik\.js'\)/);
    assert.match(giris, /hemen0\(document\);/);
  });

  test('Speculation Rules yalnız önceden yüklenecek sayfa varsa üretilir ve CSP özetine girer', () => {
    assert.equal(spekKurallari(SAYFALAR), null);
    const kural = spekKurallari([{ onYukle: true, yollar: { tr: '/kolaykur/', en: '/en/kolaykur/' } }]);
    assert.deepEqual(JSON.parse(kural), { prerender: [{ where: { href_matches: ['/kolaykur/', '/en/kolaykur/'] }, eagerness: 'moderate' }] });
    assert.ok(cspMetni([ozet(kural)]).includes(ozet(kural)));
  });

  test('çıktı klasörü koruması: depo kökü, üstü ve içi reddedilir; dist/ ve geçici klasör kabul', () => {
    assert.throws(() => ciktiyiDogrula(KOK), /Çıktı klasörü/);
    assert.throws(() => ciktiyiDogrula(dirname(KOK)), /Çıktı klasörü/);
    assert.throws(() => ciktiyiDogrula(join(KOK, 'kaynak')), /Çıktı klasörü/);
    assert.throws(() => ciktiyiDogrula(join(KOK, 'dist', 'alt')), /Çıktı klasörü/);
    assert.throws(() => ciktiyiDogrula(tmpdir()), /Çıktı klasörü/);
    assert.doesNotThrow(() => ciktiyiDogrula(join(KOK, 'dist')));
    assert.doesNotThrow(() => ciktiyiDogrula(join(tmpdir(), 'derle-x')));
  });

  test('çıktı koruması gerçek yolla karşılaştırır: kısa (8.3) ya da uzun geçici yol, harf farkı', () => {
    // Windows'ta os.tmpdir() kısa ad dönebilir (C:\Users\BURAKK~1\...); uzun hali de kabul.
    assert.doesNotThrow(() => ciktiyiDogrula(join(realpathSync.native(tmpdir()), 'derle-x')));
    if (process.platform === 'win32') {
      assert.doesNotThrow(() => ciktiyiDogrula(join(tmpdir().toUpperCase(), 'derle-x')));
      assert.throws(() => ciktiyiDogrula(KOK.toUpperCase()), /Çıktı klasörü/);
      assert.throws(() => ciktiyiDogrula(join(KOK.toLowerCase(), 'kaynak')), /Çıktı klasörü/);
    }
  });

  test('Node sürüm aralığı: package.json engines.node tek kaynak, .nvmrc aralıkta', () => {
    const paket = JSON.parse(readFileSync(join(KOK, 'package.json'), 'utf8'));
    assert.equal(NODE_ARALIGI, paket.engines.node);
    assert.equal(surumAraligindaMi(readFileSync(join(KOK, '.nvmrc'), 'utf8').trim(), NODE_ARALIGI), true);
    assert.equal(surumAraligindaMi(process.versions.node, NODE_ARALIGI), true);
    assert.equal(surumAraligindaMi('26.13.0', '>=26.13.0 <27'), true);
    assert.equal(surumAraligindaMi('v26.15.1', '>=26.13.0 <27'), true);
    assert.equal(surumAraligindaMi('26.12.9', '>=26.13.0 <27'), false);
    assert.equal(surumAraligindaMi('27.0.0', '>=26.13.0 <27'), false);
    assert.equal(surumAraligindaMi('27.0.0-pre', '>=26.13.0 <27'), false);
    assert.equal(surumAraligindaMi('22.17.1', '>=26.13.0 <27'), false);
    assert.throws(() => surumAraligindaMi('26.1.0', ''), /aralığı okunamadı/);
    assert.throws(() => surumAraligindaMi('x', '>=1'), /Sürüm okunamadı/);
  });

  test('desteklenmeyen Node sürümünde derle ve dogrula açık hatayla 1 döner (sessizce 0 değil)', async () => {
    const gecici = await mkdtemp(join(tmpdir(), 'derle-surum-'));
    geciciler.push(gecici);
    // import.meta.main 24.2'den eski Node'da tanımsızdır; eski sürüm process.versions ile taklit edilir.
    const eski = `data:text/javascript,${encodeURIComponent("Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '22.17.1' } });")}`;
    for (const [betik, arg] of [['derle.mjs', '--cikti'], ['dogrula.mjs', '--dist']]) {
      const r = spawnSync(process.execPath, ['--import', eski, join(KOK, 'betikler', betik), arg, gecici], { cwd: KOK, encoding: 'utf8' });
      assert.equal(r.status, 1, `${betik}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /Node\.js 22\.17\.1 desteklenmiyor: package\.json engines\.node/);
    }
  });

  test('aynı girdi aynı çıktıyı verir; gerekli dosyalar ve CSP özeti tutarlı', async () => {
    const a = await mkdtemp(join(tmpdir(), 'derle-a-'));
    const b = await mkdtemp(join(tmpdir(), 'derle-b-'));
    geciciler.push(a, b);
    const s = await derle({ cikti: a, sessiz: true });
    await derle({ cikti: b, sessiz: true });
    const la = await liste(a);
    assert.deepEqual(la, await liste(b));
    for (const d of ['index.html', 'en/index.html', '404.html', '_headers', s.cssYol.slice(1), s.jsYol.slice(1), s.fontYol.slice(1)]) {
      assert.ok(d in la, d);
    }
    const ana = await readFile(join(a, 'index.html'), 'utf8');
    const betikler = satirIciBetikler(ana);
    assert.equal(betikler.length, 1);
    assert.equal(betikler[0].icerik, s.bas);
    assert.ok(ana.includes(ozet(s.bas).replace(/'/g, '&#39;')));
    assert.doesNotMatch(ana, /frame-ancestors|\?v=|unsafe-inline/);
    assert.match(ana, /<html lang="tr" data-karsi="\/en\/">/);
    assert.match(ana, /hreflang="x-default" href="https:\/\/burakkayadev\.com\/en\/"/);
    // İskelet başlığındaki dil bağlantısı 44x44 dokunma hedefi sınıfını taşır (bölüm 8).
    assert.match(ana, /<a class="dokunma" href="\/en\/" hreflang="en" lang="en">/);
    const css = await readFile(join(a, s.cssYol.slice(1)), 'utf8');
    assert.match(css, /\.dokunma\{[^}]*min-block-size:var\(--dokunma\)[^}]*min-inline-size:var\(--dokunma\)/);
    assert.match(css, /--dokunma:44px/);
    const en = await readFile(join(a, 'en/index.html'), 'utf8');
    assert.match(en, /<html lang="en" data-karsi="\/">/);
    const nf = await readFile(join(a, '404.html'), 'utf8');
    assert.match(nf, /<meta name="robots" content="noindex">/);
    assert.doesNotMatch(nf, /rel="canonical"|data-karsi/);
    const basliklar = await readFile(join(a, '_headers'), 'utf8');
    assert.ok(basliklar.includes(`script-src 'self' ${ozet(s.bas)} https://static.cloudflareinsights.com`));
  });

  test('yazı tipi yükleme (L-2): optional, metrik eşlemeli yedek, stilden önce tek preload; bozulunca yakalanır', async () => {
    const d = await mkdtemp(join(tmpdir(), 'derle-font-'));
    geciciler.push(d);
    const s = await derle({ cikti: d, sessiz: true });
    const css = await readFile(join(d, s.cssYol.slice(1)), 'utf8');
    const sayfalar = await Promise.all(['index.html', 'en/index.html', '404.html']
      .map(async (yol) => ({ d: yol, metin: await readFile(join(d, yol), 'utf8') })));
    const fontlar = [s.fontYol.slice(1)];
    assert.deepEqual(yaziTipiYukleme({ css, sayfalar, fontlar }), []);
    assert.match(css, /@font-face\{font-family:Bricolage Site;[^}]*font-display:optional\}/);
    assert.doesNotMatch(css, /font-display:(swap|block|fallback|auto)/);
    for (const { metin } of sayfalar) {
      assert.ok(metin.includes(`<link rel="preload" href="${s.fontYol}" as="font" type="font/woff2" crossorigin>`));
    }
    const bozuk = (yeniCss, yeniSayfalar = sayfalar) => yaziTipiYukleme({ css: yeniCss, sayfalar: yeniSayfalar, fontlar }).join(' | ');
    assert.match(bozuk(css.replace('font-display:optional', 'font-display:swap')), /font-display: swap \(beklenen optional\)/);
    assert.match(bozuk(css.replace('font-display:optional', '')), /font-display: yok/);
    assert.match(bozuk(css.replace('size-adjust:103%;', '')), /metrik eşleme eksik \(size-adjust\)/);
    assert.match(bozuk(`${css}@font-face{font-family:X;src:url(/fonts/x.woff2);font-display:optional}`), /url\(\) kaynaklı @font-face 2/);
    const onYukleme = (metin) => /<link rel="preload"[^>]*>\n/.exec(metin)[0];
    const preloadsuz = sayfalar.map((p) => ({ ...p, metin: p.metin.replace(onYukleme(p.metin), '') }));
    assert.match(bozuk(css, preloadsuz), /index\.html: font preload 0/);
    const stildenSonra = sayfalar.map((p) => ({ ...p, metin: p.metin.replace(onYukleme(p.metin), '').replace('</head>', `${onYukleme(p.metin)}</head>`) }));
    assert.match(bozuk(css, stildenSonra), /index\.html: font preload stil dosyasından önce değil/);
  });

  test('yazı yüzü kararı (L-9): .f1 yokken web fontu yığında yok, karar baş betiğinde, modül kök sınıfına dokunmaz; bozulunca yakalanır', async () => {
    const d = await mkdtemp(join(tmpdir(), 'derle-l9-'));
    geciciler.push(d);
    const s = await derle({ cikti: d, sessiz: true });
    const css = await readFile(join(d, s.cssYol.slice(1)), 'utf8');
    const modul = await readFile(join(d, s.jsYol.slice(1)), 'utf8');
    const sayfalar = await Promise.all(['index.html', 'en/index.html', '404.html']
      .map(async (yol) => ({ d: yol, metin: await readFile(join(d, yol), 'utf8') })));
    const girdi = { css, sayfalar, modul, fontYol: s.fontYol };
    assert.deepEqual(yaziYuzuKarari(girdi), []);
    const bozuk = (degisim) => yaziYuzuKarari({ ...girdi, ...degisim }).join(' | ');
    // Varsayılan yığına web fontu geri girerse (.f1 yokken) yakalanır.
    assert.match(bozuk({ css: css.replace(':root:not(.f1){--yazi:"Bricolage Yedek"', ':root:not(.f1){--yazi:"Bricolage Site","Bricolage Yedek"') }), /':root:not\(\.f1\)' --yazi web fontunu içeriyor/);
    assert.match(bozuk({ css: css.replace(':root:not(.f1){', ':root.x{') }), /':root:not\(\.f1\)' --yazi tanımı yok/);
    assert.match(bozuk({ css: `${css}.x{font-family:"Bricolage Site",sans-serif}` }), /font-family web fontunu doğrudan adlandırıyor/);
    assert.match(bozuk({ css: `${css}.x{--baska:"Bricolage Site"}` }), /--baska web fontunu içeriyor/);
    // Baş betiği işareti font yoluna bağlamazsa ya da modül kök sınıfını değiştirirse yakalanır.
    assert.match(bozuk({ fontYol: '/fonts/bricolage-site.0000000000.woff2' }), /index\.html: baş betiği/);
    assert.match(bozuk({ modul: `${modul};document.documentElement.classList.add("yedek")` }), /ilk modül/);
    assert.match(bozuk({ modul: `${modul};document.documentElement.classList.remove('f1')` }), /ilk modül/);
  });

  test('yedek yüz astarı (L-2): her yerel yüze sınıf, her sayfada gövdenin ilk öğesi, akışta; bozulunca yakalanır', async () => {
    // Firefox ilk yüz yüklenirken sonraki yerel yedekleri yüklemez ve mutlak konumlu öğeleri
    // akıştan sonra dizer; CI Firefox koşmadığı için gerilemeyi bu statik bekçi yakalar.
    const d = await mkdtemp(join(tmpdir(), 'derle-astar-'));
    geciciler.push(d);
    const s = await derle({ cikti: d, sessiz: true });
    const css = await readFile(join(d, s.cssYol.slice(1)), 'utf8');
    const sayfalar = await Promise.all(['index.html', 'en/index.html', '404.html']
      .map(async (yol) => ({ d: yol, metin: await readFile(join(d, yol), 'utf8') })));
    assert.deepEqual(yedekAstari({ css, sayfalar }), []);
    const yerelYuzler = [...css.matchAll(/@font-face\{[^}]*\}/g)].filter(([y]) => y.includes('src:local(') && !y.includes('url('));
    assert.equal(yerelYuzler.length, 8);
    assert.equal(ASTAR.length, yerelYuzler.length);
    for (const { metin } of sayfalar) {
      assert.match(metin, /<body>\n<div class="astar" aria-hidden="true">(<span class="astar-[\w-]+"><\/span>){8}<\/div>\n<a class="atla" /);
    }
    const astarKurali = /\.astar\{([^}]*)\}/.exec(css)[1].split(';');
    for (const b of ['block-size:0', 'overflow:hidden', 'clip-path:inset(50%)', 'pointer-events:none', 'user-select:none']) assert.ok(astarKurali.includes(b), b);
    assert.ok(!astarKurali.some((b) => b.startsWith('position:')), 'astar akış içinde');
    // Kalın yedek yüzlerin sonunda WebKit için aile adı; kalın Roboto'da yok (Android değişken Roboto).
    assert.match(css, /font-family:Bricolage Yedek;src:local\(Arial Bold\),local\(Arial-BoldMT\),local\(Helvetica Bold\),local\(Helvetica-Bold\),local\(Liberation Sans Bold\),local\(LiberationSans-Bold\),local\(Arial\);font-weight:600 1000/);
    assert.match(css, /font-family:Bricolage Yedek Roboto;src:local\(Roboto Bold\),local\(Roboto-Bold\);font-weight:600 1000/);

    const bozuk = (yeniCss, yeniSayfalar = sayfalar) => yedekAstari({ css: yeniCss, sayfalar: yeniSayfalar }).join(' | ');
    assert.match(bozuk(css.replace(/\.astar-kalin\{[^}]*\}/, '')), /yedek yüzün astar sınıfı yok: Bricolage Yedek 600-1000/);
    assert.match(bozuk(css.replace('.astar-spot{font-family:Bricolage Yedek;font-weight:430}', '.astar-spot{font-family:Bricolage Yedek;font-weight:400}')),
      /yedek yüzün astar sınıfı yok: Bricolage Yedek 421-599/);
    assert.match(bozuk(css.replace('.astar-h1en-r{font-family:Bricolage Yedek H1 EN Roboto;', '.astar-h1en-r{font-family:Bricolage Yedek Roboto;')),
      /yedek yüzün astar sınıfı yok: Bricolage Yedek H1 EN Roboto 600-1000/);
    assert.match(bozuk(`${css}@font-face{font-family:Yeni Yedek;src:local(Arial);size-adjust:100%;ascent-override:90%;descent-override:26%}`),
      /yedek yüzün astar sınıfı yok: Yeni Yedek 400-400/);
    assert.match(bozuk(css.replace('.astar>span:before{content:"a"}', '')), /astar karakteri yok/);
    const kuralDegis = (f) => css.replace(/\.astar\{([^}]*)\}/, (_, b) => `.astar{${f(b.split(';')).join(';')}}`);
    assert.match(bozuk(kuralDegis((l) => l.filter((b) => b !== 'block-size:0'))), /\.astar görünmez değil/);
    assert.match(bozuk(kuralDegis((l) => l.filter((b) => b !== 'overflow:hidden'))), /\.astar görünmez değil/);
    assert.match(bozuk(kuralDegis((l) => [...l, 'position:absolute'])), /\.astar akışta değil \(position: absolute\)/);
    assert.match(bozuk(kuralDegis((l) => [...l, 'display:none'])), /\.astar dizilmiyor/);
    assert.match(bozuk(kuralDegis((l) => [...l, 'visibility:hidden'])), /\.astar dizilmiyor/);

    const kap = (metin) => /<div class="astar"[^>]*>.*?<\/div>\n/.exec(metin)[0];
    const astarsiz = sayfalar.map((p) => ({ ...p, metin: p.metin.replace(kap(p.metin), '') }));
    assert.match(bozuk(css, astarsiz), /index\.html: astar gövdenin ilk öğesi değil/);
    const sonda = sayfalar.map((p) => ({ ...p, metin: p.metin.replace(kap(p.metin), '').replace('</main>', `</main>\n${kap(p.metin)}`) }));
    assert.match(bozuk(css, sonda), /en\/index\.html: astar gövdenin ilk öğesi değil/);
    const acik = sayfalar.map((p) => ({ ...p, metin: p.metin.replace(' aria-hidden="true"', '') }));
    assert.match(bozuk(css, acik), /404\.html: astar aria-hidden="true" değil/);
    // .gizli mutlak konum verir: astar ona taşınırsa Firefox ilk yerleşimi yine genel yazı tipiyle yapar.
    const mutlak = sayfalar.map((p) => ({ ...p, metin: p.metin.replace('class="astar"', 'class="gizli astar"') }));
    assert.match(bozuk(css, mutlak), /index\.html: astar akışta değil \(\.gizli mutlak konum veriyor\)/);
    const eksik = sayfalar.map((p) => ({ ...p, metin: p.metin.replace('<span class="astar-h1en"></span>', '') }));
    assert.match(bozuk(css, eksik), /en\/index\.html: astarda yüz yok: Bricolage Yedek H1 EN 600-1000/);
    const metinli = sayfalar.map((p) => ({ ...p, metin: p.metin.replace('<span class="astar-govde"></span>', '<span class="astar-govde">a</span>') }));
    assert.match(bozuk(css, metinli), /index\.html: astarda boş <span class="astar-\*"> dışında içerik var/);
  });
});

describe('korunan yollar (dogrula.mjs)', () => {
  test('mp4 denetimi: git adı/sayısı ve diskte varlık ayrı ayrı ve doğru raporlanır', () => {
    const l = ['media/tv-kk.mp4', 'media/tv-tl.mp4', 'media/tv-tt.mp4'];
    const tam = mp4Denetimi({ ref: 'main', ana: l, head: l, eksik: [] });
    assert.equal(tam.tamam, true);
    assert.match(tam.ayrinti, /3 dosya \(tv-kk\.mp4, tv-tl\.mp4, tv-tt\.mp4\); main ile ad ve sayı aynı; diskte hepsi var/);
    const silinen = mp4Denetimi({ ref: 'main', ana: l, head: l, eksik: ['media/tv-tl.mp4'] });
    assert.equal(silinen.tamam, false);
    assert.match(silinen.ayrinti, /diskte EKSİK: tv-tl\.mp4/);
    const yeniAd = mp4Denetimi({ ref: 'main', ana: l, head: ['media/tv-kk.mp4', 'media/tv-tl2.mp4', 'media/tv-tt.mp4'], eksik: [] });
    assert.equal(yeniAd.tamam, false);
    assert.match(yeniAd.ayrinti, /FARKLI \(yalnız main: tv-tl\.mp4; yalnız HEAD: tv-tl2\.mp4\)/);
    const eksilen = mp4Denetimi({ ref: 'origin/main', ana: l, head: l.slice(0, 2), eksik: [] });
    assert.equal(eksilen.tamam, false);
    assert.match(eksilen.ayrinti, /2 dosya .*FARKLI \(yalnız origin\/main: tv-tt\.mp4; yalnız HEAD: -\)/);
  });
});

describe('belirteçler ve kontrast', () => {
  test('WCAG formülü: siyah / beyaz 21', () => {
    assert.equal(Math.round(kontrast([0, 0, 0], [255, 255, 255]) * 100) / 100, 21);
  });

  test('bölüm 3 kontrastlarının hiçbiri eşiğin altına düşmez', async () => {
    const css = await readFile(join(KOK, 'kaynak/stil/belirtecler.css'), 'utf8');
    for (const o of kontrastlariOlc(css)) assert.ok(o.tamam, `${o.ad}: ${o.deger.toFixed(3)} < ${o.hedef}`);
  });

  test('sınır %56 (lider kararı L-3a): şartnamedeki %55 sarı üstünde 3,46 eşiğini tutmaz', async () => {
    const css = await readFile(join(KOK, 'kaynak/stil/belirtecler.css'), 'utf8');
    assert.equal(SAYDAMLIK['--sinir'], 0.56);
    assert.deepEqual(belirtecleriOku(css)['--sinir'].map((r) => r.alfa), [0.56, 0.56]);
    const yuzde55 = css.replace(/(--sinir: light-dark\(rgb\(26 24 21 \/ )\.56(\), rgb\(243 242 238 \/ )\.56\)/, '$1.55$2.55)');
    assert.notEqual(yuzde55, css);
    const sari = kontrastlariOlc(yuzde55).find((o) => o.ad === 'sınır / sarı');
    assert.equal(sari.tamam, false, `%55'te sınır / sarı ${sari.deger.toFixed(3)}`);
  });

  test('geçiş listesi parantez içindeki virgülden bölünmez', () => {
    assert.deepEqual(ustDuzeyBol('transform .1s cubic-bezier(.2, 1, .3, 1),color .12s ease').map((p) => p.trim().split(' ')[0]), ['transform', 'color']);
  });
});
