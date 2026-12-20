// Ana sayfa ve 404 kabul sınaması (4. paket): üretim derlemesi (dist/) gerçek tarayıcıda.
//
//   npm run build
//   PLAYWRIGHT_YOLU=<playwright-core klasörü> AXE_YOLU=<axe-core klasörü> node --test sinama/ana.spec.mjs
//   L-9 gecikme ölçümü kabul koşusunun parçasıdır (Chromium, Firefox, WebKit aynı anda; TEKRAR=2 ile ~30 dk):
//   woff2 0/40/50/70/80/200/1500 ms x 18 genişlik x TR/EN, her bileşim TEKRAR kez (varsayılan 2; doğrulayıcının
//   "en az 2 tur" isteği). Yalnız hızlı yerel koşuda FONT_OLCUM=0 ile atlanır.
//
// Playwright ve axe-core depoya bağımlılık olarak girmez (betikler/gorseller.mjs GORSEL_ARAC ile aynı yol): yolları
// verilmezse sınama atlanır, npm test bu dosyayı koşmaz (yalnız *.test.mjs). Chromium için kurulu Chrome kullanılır
// (CHROME_KANALI, varsayılan 'chrome'). Sınama kendi statik sunucusunu rastgele portta açar: olmayan yolda 404.html
// ve HTTP 404; özetli dosyalarda kalıcı önbellek (yayındaki _headers gibi); woff2 isteğe göre geciktirilir.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KOK = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST = join(KOK, 'dist');
const gerek = createRequire(import.meta.url);
const yukle = (ortam, ad) => {
  const yol = process.env[ortam];
  if (!yol) return null;
  try {
    return gerek(existsSync(join(yol, 'node_modules', ad)) ? join(yol, 'node_modules', ad) : yol);
  } catch {
    return null;
  }
};
const pw = yukle('PLAYWRIGHT_YOLU', 'playwright-core');
const axeDosyasi = (yol) => [join(yol, 'axe.min.js'), join(yol, 'node_modules', 'axe-core', 'axe.min.js')].find((d) => existsSync(d));
const AXE = process.env.AXE_YOLU && axeDosyasi(process.env.AXE_YOLU) ? readFileSync(axeDosyasi(process.env.AXE_YOLU), 'utf8') : null;
const atla = !pw ? 'PLAYWRIGHT_YOLU verilmedi' : !existsSync(join(DIST, 'index.html')) ? 'dist/ yok: önce npm run build' : false;

// Şartname ve L-5 ölçüm genişlikleri (320-2560).
export const GENISLIKLER = Object.freeze([[320, 568], [358, 780], [360, 800], [375, 812], [390, 844], [393, 852], [395, 860], [402, 874], [412, 915], [414, 896], [430, 932], [768, 1024], [900, 1000], [1024, 768], [1280, 800], [1366, 768], [1920, 1080], [2560, 1440]]);
const BOYUTLAR = Object.freeze([[390, 844], [1280, 800], [2560, 1440]]);
const TUR = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.avif': 'image/avif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain', '.xml': 'application/xml' };

let sunucu;
let taban;
let gecikme = 0;
const fontIstekleri = [];

function sunucuAc() {
  return new Promise((ok) => {
    sunucu = createServer((istek, yanit) => {
      const adres = new URL(istek.url, 'http://x');
      let yol = decodeURIComponent(adres.pathname);
      if (yol.endsWith('/')) yol += 'index.html';
      let dosya = join(DIST, yol);
      let durum = 200;
      if (!resolve(dosya).startsWith(DIST) || !existsSync(dosya) || statSync(dosya).isDirectory()) {
        dosya = join(DIST, '404.html');
        durum = 404;
      }
      const veri = readFileSync(dosya);
      const kalici = durum === 200 && /^\/(fonts|css|js|gorsel|og)\//.test(yol);
      const gonder = () => {
        yanit.writeHead(durum, { 'content-type': TUR[extname(dosya)] ?? 'application/octet-stream', 'cache-control': kalici ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate' });
        yanit.end(veri);
      };
      if (dosya.endsWith('.woff2')) {
        const kayit = { bas: Date.now(), bitti: null };
        fontIstekleri.push(kayit);
        setTimeout(() => {
          gonder();
          kayit.bitti = Date.now();
        }, gecikme);
      } else {
        gonder();
      }
    });
    sunucu.listen(0, '127.0.0.1', () => {
      taban = `http://127.0.0.1:${sunucu.address().port}`;
      ok();
    });
  });
}

const tarayicilar = {};
async function tarayici(motor = 'chromium') {
  tarayicilar[motor] ??= motor === 'chromium'
    ? await pw.chromium.launch({ headless: true, channel: process.env.CHROME_KANALI ?? 'chrome' })
    : await pw[motor].launch({ headless: true });
  return tarayicilar[motor];
}

async function sayfa({ motor, genislik = 1280, yukseklik = 800, dil = 'tr', renk = 'light', hareket = 'reduce', js = true, olcek = 1, ...secenek } = {}) {
  const t = await tarayici(motor);
  const baglam = await t.newContext({ viewport: { width: genislik, height: yukseklik }, deviceScaleFactor: olcek, colorScheme: renk, reducedMotion: hareket, javaScriptEnabled: js, locale: dil === 'en' ? 'en-GB' : 'tr-TR', ...secenek });
  return { baglam, sayfa: await baglam.newPage() };
}

const anaYol = (dil) => (dil === 'en' ? '/en/' : '/');

describe('ana sayfa ve 404 (gerçek tarayıcı)', { skip: atla }, () => {
  before(sunucuAc);
  after(async () => {
    for (const t of Object.values(tarayicilar)) await t.close();
    sunucu?.close();
  });

  test('1280x800 ve 390x844: içindekilerin ilk satırı ilk ekranda (TR ve EN)', async () => {
    for (const [w, h] of [[1280, 800], [390, 844]]) {
      for (const dil of ['tr', 'en']) {
        const { baglam, sayfa: s } = await sayfa({ genislik: w, yukseklik: h, dil });
        await s.goto(taban + anaYol(dil));
        await s.evaluate(() => document.fonts.ready);
        const alt = await s.evaluate(() => document.querySelector('#isler .is').getBoundingClientRect().bottom);
        assert.ok(alt <= h, `${w}x${h} ${dil}: ilk satırın altı ${alt} > ${h}`);
        await baglam.close();
      }
    }
  });

  test('axe-core: 3 boyut x TR/EN x açık/koyu, 0 ihlal', { skip: !AXE && 'AXE_YOLU verilmedi' }, async () => {
    const ihlaller = [];
    for (const [w, h] of BOYUTLAR) {
      for (const dil of ['tr', 'en']) {
        for (const renk of ['light', 'dark']) {
          // axe satır içi betikle eklenir; sayfanın CSP'si yalnız bu sınama bağlamında atlanır.
          const { baglam, sayfa: s } = await sayfa({ genislik: w, yukseklik: h, dil, renk, bypassCSP: true });
          await s.goto(taban + anaYol(dil), { waitUntil: 'load' });
          await s.evaluate(() => document.fonts.ready);
          await s.addScriptTag({ content: AXE });
          const sonuc = await s.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }));
          for (const v of sonuc.violations) ihlaller.push(`${w} ${dil} ${renk}: ${v.id} (${v.nodes.length}) ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
          await baglam.close();
        }
      }
    }
    assert.deepEqual(ihlaller, []);
  });

  test('hareket azaltmada kapak statik, çalışan animasyon 0; hareketliyken oturumda bir kez oynar', async () => {
    const { baglam, sayfa: s } = await sayfa({ hareket: 'reduce' });
    await s.goto(taban);
    await s.evaluate(() => document.fonts.ready);
    await s.waitForTimeout(300);
    const az = await s.evaluate(() => ({ anim: document.getAnimations().length, opaklik: [...document.querySelectorAll('.kapak .saha .iz, .kapak .saha .top, .kapak .saha .gol')].map((e) => Number(getComputedStyle(e).opacity)) }));
    assert.equal(az.anim, 0);
    assert.ok(az.opaklik.length > 20 && az.opaklik.every((o) => o === 1), 'kapak çizimi tam görünmüyor');
    await baglam.close();

    const h = await sayfa({ hareket: 'no-preference' });
    await h.sayfa.goto(taban);
    await h.sayfa.waitForTimeout(150);
    const ilk = await h.sayfa.evaluate(() => document.getAnimations().length);
    assert.ok(ilk > 20, `kapak hareketi başlamadı (${ilk})`);
    await h.sayfa.waitForTimeout(1800);
    const bitti = await h.sayfa.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    assert.equal(bitti, 0);
    await h.sayfa.goto(taban);
    await h.sayfa.waitForTimeout(150);
    assert.equal(await h.sayfa.evaluate(() => document.getAnimations().length), 0, 'oturumun ikinci görünümünde yeniden oynadı');
    await h.baglam.close();
  });

  test('JS kapalıyken bütün metin, bağlantılar ve statik kapak görünür; yedek yüz, .f1 yok, yatay taşma 0 (L-9, 3 motor)', async () => {
    for (const [motor, dil, genislik] of ['chromium', 'firefox', 'webkit'].flatMap((m) => [['tr', 1280], ['en', 1280], ['tr', 320], ['en', 320]].map(([d, w]) => [m, d, w]))) {
      const { baglam, sayfa: s } = await sayfa({ motor, js: false, dil, genislik, yukseklik: genislik === 320 ? 568 : 800 });
      await s.goto(taban + anaYol(dil));
      const d = await s.evaluate(() => {
        const gorunur = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && Number(st.opacity) > 0; };
        return {
          bolumler: ['intro', 'isler', 'tl', 'tt', 'kk', 'indir', 'about', 'contact'].filter((id) => !gorunur(document.getElementById(id))),
          saha: gorunur(document.querySelector('.kapak .saha')) && [...document.querySelectorAll('.kapak .saha path')].every((p) => getComputedStyle(p).opacity === '1'),
          gorunmezMetin: [...document.querySelectorAll('main h1, main h2, main h3, main p')].filter((e) => !e.closest('.kapak-kanit, .tl-cizim, .gizli') && !gorunur(e)).length,
          bag: document.querySelectorAll('main a[href]').length,
          webYigin: [...document.querySelectorAll('body *')].filter((e) => getComputedStyle(e).fontFamily.includes('Bricolage Site')).length,
          sinif: document.documentElement.className,
          tasma: document.documentElement.scrollWidth - innerWidth,
        };
      });
      const ad = `${motor} ${dil} ${genislik}`;
      assert.equal(d.webYigin, 0, `${ad}: web fontu yığında`);
      assert.doesNotMatch(d.sinif, /\bf1\b/, ad);
      assert.ok(d.tasma <= 0, `${ad}: ${d.tasma}px yatay taşma`);
      assert.deepEqual(d.bolumler, [], ad);
      assert.equal(d.saha, true);
      assert.equal(d.gorunmezMetin, 0);
      assert.ok(d.bag > 20);
      await baglam.close();
    }
  });

  test('320 px ve %200 yakınlaştırmada yatay kaydırma yok', async () => {
    for (const [w, h, olcek] of [[320, 640, 1], [640, 400, 2]]) {
      for (const dil of ['tr', 'en']) {
        const { baglam, sayfa: s } = await sayfa({ genislik: w, yukseklik: h, olcek, dil });
        await s.goto(taban + anaYol(dil));
        await s.evaluate(() => document.fonts.ready);
        const fazla = await s.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(fazla <= 0, `${w}px x${olcek} ${dil}: ${fazla}px yatay taşma`);
        await baglam.close();
      }
    }
  });

  test('çapalar doğru bölüme iner; ?lang=en /en/ olur; dil bağlantısı aynı bölüme gider ve seçimi kaydeder', async () => {
    const { baglam, sayfa: s } = await sayfa({ genislik: 1280, yukseklik: 800 });
    for (const id of ['intro', 'isler', 'tl', 'tt', 'kk', 'indir', 'about', 'how', 'contact']) {
      await s.goto(`${taban}/#${id}`);
      await s.waitForTimeout(100);
      const { ust, sonda, gorunur } = await s.evaluate((k) => {
        const r = document.getElementById(k).getBoundingClientRect();
        return { ust: r.top, sonda: scrollY >= document.documentElement.scrollHeight - innerHeight - 1, gorunur: r.top < innerHeight };
      }, id);
      // Son bölüm sayfa bittiği için tepeye çıkamaz: o durumda sayfa sonuna inilmiş ve bölüm görünür olmalı.
      assert.ok((ust >= -1 && ust <= 64) || (sonda && gorunur), `#${id}: üst ${ust}`);
    }
    await s.goto(`${taban}/?lang=en`);
    await s.waitForURL(/\/en\/\?lang=en$/);
    await s.goto(`${taban}/#indir`);
    await s.click('.ust a[hreflang="en"]');
    await s.waitForURL(`${taban}/en/#indir`);
    await s.waitForTimeout(150);
    assert.ok(Math.abs(await s.evaluate(() => document.getElementById('indir').getBoundingClientRect().top)) <= 64);
    assert.equal(await s.evaluate(() => localStorage.getItem('dil')), 'en');
    // Kayıtlı 'en' varken Türkçeye geçen ziyaretçi kökü sonradan açınca /en/'e dönmez.
    await s.click('.ust a[hreflang="tr"]');
    await s.waitForURL(`${taban}/#indir`);
    assert.equal(await s.evaluate(() => localStorage.getItem('dil')), 'tr');
    const yeni = await baglam.newPage();
    await yeni.goto(`${taban}/`);
    await yeni.waitForTimeout(200);
    assert.equal(new URL(yeni.url()).pathname, '/');
    await baglam.close();
  });

  test('kayıtlı tema ilk boyamadan önce uygulanır (FOUC yok)', async () => {
    const { baglam, sayfa: s } = await sayfa({ renk: 'light' });
    await s.addInitScript(() => {
      localStorage.setItem('tema', 'koyu');
      window.__ilk = null;
      requestAnimationFrame(() => {
        const b = document.body && getComputedStyle(document.body).backgroundColor;
        window.__ilk = { tema: document.documentElement.dataset.tema, zemin: getComputedStyle(document.documentElement).backgroundColor, b };
      });
    });
    await s.goto(taban);
    await s.waitForTimeout(200);
    const ilk = await s.evaluate(() => window.__ilk);
    assert.equal(ilk.tema, 'koyu');
    assert.equal(ilk.zemin, 'rgb(18, 17, 16)');
    await baglam.close();
  });

  test('404: iki dilli, HTTP 404, yoldan en yakın projeyi önerir', async () => {
    const { baglam, sayfa: s } = await sayfa();
    const yanit = await s.goto(`${taban}/kolaykru`);
    assert.equal(yanit.status(), 404);
    const d = await s.evaluate(() => ({ h1: document.querySelector('h1').textContent, en: document.querySelector('.nf-en').textContent, oneriler: [...document.querySelectorAll('[data-oneri]')].map((p) => [...p.querySelectorAll('a')].map((a) => a.textContent)) }));
    assert.equal(d.h1, 'Bu sayfa yok.');
    assert.match(d.en, /This page doesn’t exist\./);
    assert.deepEqual(d.oneriler, [['KolayKur'], ['KolayKur']]);
    await s.goto(`${taban}/bambaska/yol`);
    assert.deepEqual(await s.evaluate(() => [...document.querySelectorAll('[data-oneri]')].map((p) => p.querySelectorAll('a').length)), [3, 3]);
    await baglam.close();
  });

  test('404: İngilizce satır tam mürekkep; tek projeye inen iki öneri arasında boşluk yok, kap yüksekliği korunur', async () => {
    for (const genislik of [390, 1280]) {
      const { baglam, sayfa: s } = await sayfa({ genislik, yukseklik: 844 });
      await s.goto(`${taban}/kolaykru`);
      const d = await s.evaluate(() => {
        const [tr, en] = [...document.querySelectorAll('[data-oneri]')].map((p) => p.getBoundingClientRect());
        const kap = document.querySelector('.nf-oneriler');
        return {
          h1: getComputedStyle(document.querySelector('h1')).color,
          en: getComputedStyle(document.querySelector('.nf-en')).color,
          aralik: Math.round(en.top - tr.bottom),
          bosluk: parseFloat(getComputedStyle(document.querySelectorAll('[data-oneri]')[1]).marginBlockStart),
          kapAlt: Math.round(kap.getBoundingClientRect().bottom),
          enAlt: Math.round(en.bottom),
        };
      });
      assert.equal(d.en, d.h1, `${genislik}: .nf-en rengi`);
      assert.equal(d.aralik, Math.round(d.bosluk), `${genislik}: öneriler arası`);
      assert.ok(d.kapAlt >= d.enAlt, `${genislik}: ayrılan yükseklik kabın sonunda`);
      await baglam.close();
    }
  });

  test('dokunma hedefleri: her bağlantı, düğme ve özet en az 44x44 etkin alan (satır içi metin bağlantıları hariç); 390 ve 1280, TR/EN ve 404', async () => {
    const kucuk = [];
    for (const [w, h] of [[390, 844], [1280, 800]]) {
      for (const yol of ['/', '/en/', '/kolaykru']) {
        const { baglam, sayfa: s } = await sayfa({ genislik: w, yukseklik: h, dil: yol === '/en/' ? 'en' : 'tr' });
        await s.goto(taban + yol, { waitUntil: 'load' });
        await s.evaluate(() => document.fonts.ready);
        const liste = await s.evaluate(async () => {
          const l = [];
          for (const e of document.querySelectorAll('a[href], button, summary')) {
            if (e.closest('.gizli') || e.classList.contains('atla')) continue;
            let r = e.getBoundingClientRect();
            if (!r.width) continue;
            const ust = e.parentElement;
            const satirIci = e.tagName === 'A' && /^(P|LI|FIGCAPTION|DD|SPAN)$/.test(ust.tagName) && !ust.classList.contains('eposta') && ust.textContent.trim().length > e.textContent.trim().length + 3;
            if (satirIci || (r.width >= 44 && r.height >= 44)) continue;
            e.scrollIntoView({ block: 'center', behavior: 'instant' });
            await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
            r = e.getBoundingClientRect();
            const isabet = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t)); };
            const x0 = r.left + Math.min(r.width / 2, 8);
            const y0 = r.top + r.height / 2;
            const uzanti = (adim) => { let n = 0; while (n < 200 && adim(n + 1)) n += 1; return n; };
            const gen = isabet(x0, y0) ? uzanti((d) => isabet(x0 - d, y0)) + uzanti((d) => isabet(x0 + d, y0)) + 1 : 0;
            const yuk = isabet(x0, y0) ? uzanti((d) => isabet(x0, y0 - d)) + uzanti((d) => isabet(x0, y0 + d)) + 1 : 0;
            if (gen < 44 || yuk < 44) l.push(`${e.tagName}.${e.className} ${gen}x${yuk}`);
          }
          return l;
        });
        for (const k of liste) kucuk.push(`${w} ${yol}: ${k}`);
        await baglam.close();
      }
    }
    assert.deepEqual(kucuk, []);
  });

  test('koyu temada sarı metin ve ince sarı çizgi 0 (sarı yalnız top yolu, birincil düğme, satır vurgusu, sekme)', async () => {
    for (const dil of ['tr', 'en']) {
      const { baglam, sayfa: s } = await sayfa({ renk: 'dark', dil, genislik: 1280 });
      await s.goto(taban + anaYol(dil));
      const sorun = await s.evaluate(() => {
        const sari = 'rgb(255, 196, 46)';
        const liste = [];
        for (const e of document.querySelectorAll('body *')) {
          const st = getComputedStyle(e);
          if (st.color === sari && e.textContent.trim()) liste.push(`metin ${e.tagName}.${e.className}`);
          for (const k of ['Top', 'Right', 'Bottom', 'Left']) {
            if (st[`border${k}Color`] === sari && parseFloat(st[`border${k}Width`]) > 0) liste.push(`kenar ${e.tagName}.${e.className}`);
          }
          if (e instanceof SVGElement && st.stroke === sari && !e.matches('.top, .gol')) liste.push(`çizgi ${e.tagName}.${e.className.baseVal}`);
        }
        return liste;
      });
      assert.deepEqual(sorun, []);
      await baglam.close();
    }
  });

  // L-9 ölçüm aracı: her rAF'ta bütün öğelerin (y, yükseklik) imzası ve belge yüksekliği; ilk karede kök sınıfı, gövde
  // yığını ve web fontunun durumu; kökün class özniteliği MutationObserver ile (ilk kareden önce / sonra); CLS (Chromium).
  const L9_IZ = () => {
    const K = window.__k = { imzalar: [], ilk: null, sinif: [], kayma: 0, dur: false };
    new MutationObserver((ml) => {
      for (const m of ml) if (m.target === document.documentElement) K.sinif.push([K.ilk ? 'sonra' : 'once', document.documentElement.className]);
    }).observe(document, { attributes: true, attributeFilter: ['class'], subtree: true });
    try {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) K.kayma += e.value; }).observe({ type: 'layout-shift', buffered: true });
    } catch {
      // layout-shift yalnız Chromium'da
    }
    const dongu = () => {
      if (K.dur) return;
      const b = document.body;
      if (b && getComputedStyle(b).fontFamily.includes('Bricolage')) {
        if (!K.ilk) {
          const yuz = [...document.fonts].find((f) => f.family.replace(/["']/g, '') === 'Bricolage Site');
          K.ilk = { sinif: document.documentElement.className, yigin: getComputedStyle(b).fontFamily, font: yuz ? yuz.status : 'yok' };
        }
        const s2 = JSON.stringify([[...b.querySelectorAll('*')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.y * 100), Math.round(r.height * 100)]; }), document.documentElement.scrollHeight]);
        if (K.imzalar[K.imzalar.length - 1] !== s2) K.imzalar.push(s2);
      }
      requestAnimationFrame(dongu);
    };
    requestAnimationFrame(dongu);
  };
  const l9Oku = (s) => s.evaluate(() => {
    const K = window.__k;
    K.dur = true;
    let isaret = null;
    try {
      isaret = localStorage.getItem('f1');
    } catch {
      // kayıt yok
    }
    return {
      n: K.imzalar.length, ilk: K.ilk, sonra: K.sinif.filter((m) => m[0] === 'sonra').length, kayma: K.kayma, isaret,
      webYigin: [...document.querySelectorAll('body *')].filter((e) => getComputedStyle(e).fontFamily.includes('Bricolage Site')).length,
    };
  });
  const fontBitti = async (sinir = 160) => {
    for (let i = 0; i < sinir && !(fontIstekleri.length && fontIstekleri.every((f) => f.bitti)); i += 1) await new Promise((ok) => setTimeout(ok, 25));
  };

  test('L-9: .f1 yokken hesaplanmış yığında web fontu yok; sınıf yalnız baş betiğiyle, ilk boyamadan önce; 10 sn izlemede değişim 0; işaretli görünüm ilk boyamadan itibaren web fontunda (3 motor, TR/EN)', async () => {
    gecikme = 0;
    const sorunlar = [];
    await Promise.all(['chromium', 'firefox', 'webkit'].flatMap((motor) => ['tr', 'en'].map(async (dil) => {
      const { baglam, sayfa: s } = await sayfa({ motor, dil, genislik: 1280, yukseklik: 800, hareket: 'no-preference' });
      await baglam.addInitScript(L9_IZ);
      const ad = `${motor} ${dil}`;
      for (const gorunum of ['ilk', 'isaretli']) {
        await s.goto(taban + anaYol(dil), { waitUntil: 'commit' });
        await s.waitForTimeout(10_000);
        const r = await l9Oku(s);
        const f1 = /\bf1\b/.test(r.ilk?.sinif ?? '');
        if (!r.ilk) sorunlar.push(`${ad} ${gorunum}: ilk kare okunamadı`);
        if (r.sonra) sorunlar.push(`${ad} ${gorunum}: ilk kareden sonra kök sınıfı ${r.sonra} kez değişti`);
        if (r.n !== 1) sorunlar.push(`${ad} ${gorunum}: ${r.n} farklı yerleşim`);
        if (r.kayma) sorunlar.push(`${ad} ${gorunum}: CLS ${r.kayma}`);
        if (gorunum === 'ilk' && (f1 || r.webYigin)) sorunlar.push(`${ad} ilk: .f1 ${f1}, web fontlu öğe ${r.webYigin}`);
        if (gorunum === 'ilk' && !r.isaret) sorunlar.push(`${ad} ilk: font yüklendiği hâlde işaret yazılmadı`);
        if (gorunum === 'isaretli' && (!f1 || r.ilk?.font !== 'loaded' || !r.webYigin)) sorunlar.push(`${ad} işaretli: ilk kare ${JSON.stringify(r.ilk)}, web fontlu öğe ${r.webYigin}`);
      }
      await baglam.close();
    })));
    assert.deepEqual(sorunlar, []);
  });

  test('çapalar yumuşak kaydırmada da doğru bölüme iner (L-10: ekran altı bölümler atlanırken); 1280 ve 390, TR/EN', async () => {
    const sorunlar = [];
    for (const [w, h] of [[1280, 800], [390, 844]]) {
      for (const dil of ['tr', 'en']) {
        for (const id of ['tl', 'tt', 'kk', 'indir', 'about', 'contact']) {
          const { baglam, sayfa: s } = await sayfa({ genislik: w, yukseklik: h, dil, hareket: 'no-preference' });
          await s.goto(taban + anaYol(dil), { waitUntil: 'load' });
          await s.evaluate((k) => {
            const a = document.createElement('a');
            a.href = `#${k}`;
            a.textContent = k;
            document.querySelector('.ust').append(a);
            a.click();
          }, id);
          let onceki = -1;
          for (let i = 0; i < 60; i += 1) {
            await s.waitForTimeout(100);
            const y = await s.evaluate(() => scrollY);
            if (y === onceki) break;
            onceki = y;
          }
          const { ust, sonda, gorunur } = await s.evaluate((k) => {
            const r = document.getElementById(k).getBoundingClientRect();
            return { ust: r.top, sonda: scrollY >= document.documentElement.scrollHeight - innerHeight - 1, gorunur: r.top < innerHeight };
          }, id);
          if (!((ust >= -1 && ust <= 64) || (sonda && gorunur))) sorunlar.push(`${w} ${dil} #${id}: üst ${Math.round(ust)}`);
          await baglam.close();
        }
      }
    }
    assert.deepEqual(sorunlar, []);
  });

  test('L-9: woff2 0/40/50/70/80/200/1500 ms x 18 genişlik x TR/EN x 3 motor, her bileşim TEKRAR kez: ilk boyanan kareden sonra dikey kutu değişimi 0 (ilk görünüm yedek yüz); işaretli görünümde ilk boyamadan itibaren web fontu ve değişim 0; Chromium CLS 0', { skip: process.env.FONT_OLCUM === '0' && 'FONT_OLCUM=0' }, async () => {
    const sorunlar = [];
    const tekrar = Math.max(1, Number(process.env.TEKRAR ?? 2));
    let kosu = 0;
    const gorunumOlc = async (s, dil, bekle) => {
      fontIstekleri.length = 0;
      await s.goto(taban + anaYol(dil), { waitUntil: 'commit' });
      if (bekle) await fontBitti();
      await s.waitForLoadState('load');
      await s.waitForTimeout(700);
      return l9Oku(s);
    };
    for (const g of [0, 40, 50, 70, 80, 200, 1500]) {
      gecikme = g;
      await Promise.all(['chromium', 'firefox', 'webkit'].map(async (motor) => {
        for (const dil of ['tr', 'en']) {
          for (const [w, h] of GENISLIKLER) for (let deneme = 1; deneme <= tekrar; deneme += 1) {
            kosu += 1;
            const ad = `${motor} ${g}ms ${dil} ${w} deneme ${deneme}`;
            const { baglam, sayfa: s } = await sayfa({ motor, genislik: w, yukseklik: h, dil, hareket: 'no-preference' });
            await baglam.addInitScript(L9_IZ);
            const ilk = await gorunumOlc(s, dil, true);
            if (ilk.n !== 1 || ilk.webYigin || /\bf1\b/.test(ilk.ilk?.sinif ?? '') || ilk.kayma) sorunlar.push(`${ad} ilk: ${ilk.n} yerleşim, web fontlu öğe ${ilk.webYigin}, sınıf ${ilk.ilk?.sinif}, CLS ${ilk.kayma}`);
            // İşaret yazılana kadar (font optional süresini aştıysa bir görünüm daha) yeniden aç; ara görünüm de değişmemeli.
            let son = ilk;
            for (let i = 0; i < 2 && !son.isaret; i += 1) {
              son = await gorunumOlc(s, dil, false);
              if (son.n !== 1 || son.kayma) sorunlar.push(`${ad} ara: ${son.n} yerleşim, CLS ${son.kayma}`);
            }
            const isaretli = await gorunumOlc(s, dil, false);
            const f1 = /\bf1\b/.test(isaretli.ilk?.sinif ?? '');
            if (!f1 || isaretli.ilk?.font !== 'loaded' || isaretli.n !== 1 || isaretli.kayma) sorunlar.push(`${ad} işaretli: ${isaretli.n} yerleşim, ilk kare ${JSON.stringify(isaretli.ilk)}, CLS ${isaretli.kayma}`);
            await baglam.close();
          }
        }
      }));
    }
    gecikme = 0;
    console.log(`L-9 ölçümü: ${kosu} bileşim (3 motor), sorun ${sorunlar.length}`);
    assert.deepEqual(sorunlar, []);
  });
});

describe('ana sayfa: tarayıcısız denetimler', () => {
  test('emoji 0 (CSS yasak desenleri ve paleti dogrula.mjs denetler)', { skip: !existsSync(join(DIST, 'index.html')) && 'dist/ yok' }, () => {
    for (const d of ['index.html', 'en/index.html', '404.html']) {
      const metin = readFileSync(join(DIST, d), 'utf8');
      // Emoji: emoji sunumlu karakter ya da VS16 ile emojiye dönen karakter (© ve ® düz metin olarak serbest).
      assert.doesNotMatch(metin, /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u, d);
    }
  });

  test('dil.js en yakın proje: yanlış yazımlar projeye, ilgisiz yol null', async () => {
    const { enYakinProje } = await import('../kaynak/ada/dil.js');
    assert.equal(enYakinProje('/kolaykru'), 'kk');
    assert.equal(enYakinProje('/touchline27/'), 'tl');
    assert.equal(enYakinProje('/en/tek-tikla'), 'tt');
    assert.equal(enYakinProje('/TekTıkla'), 'tt');
    assert.equal(enYakinProje('/blog/2024'), null);
  });

  test('indir.js işletim sistemi seçimi: UA-CH önce, UA yedek', async () => {
    const { isletimSistemi } = await import('../kaynak/ada/indir.js');
    assert.equal(isletimSistemi({ userAgentData: { platform: 'Windows' }, userAgent: '' }), 'windows');
    assert.equal(isletimSistemi({ userAgentData: { platform: 'Android' }, userAgent: 'Linux' }), 'android');
    assert.equal(isletimSistemi({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }), 'linux');
    assert.equal(isletimSistemi({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_2)', maxTouchPoints: 0 }), 'mac');
    assert.equal(isletimSistemi({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_2)', maxTouchPoints: 5 }), 'ios');
    assert.equal(isletimSistemi({ userAgent: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)' }), 'diger');
  });
});
