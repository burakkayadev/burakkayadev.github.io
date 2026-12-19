#!/usr/bin/env node
// TekTıkla'nın gerçek penceresini 2x çeker: uygulama (pywebview + WebView2) değiştirilmeden açılır; WebView2'nin CDP ucu
// WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS ile açılır, ekran görüntüsü aynı CSS ölçüsünde DPR 2 ile alınır.
//
//   GORSEL_ARAC=<playwright kurulu klasör> node kaynak/gorsel/cekim/tt-uygulama.mjs <TekTikla.exe> <çıktı klasörü> tr|en [bağlantı]
//
// Kullanıcının TekTıkla verisine dokunulmaz: APPDATA, LOCALAPPDATA, WebView2 profili ve indirme klasörü çıktı klasörü
// altındadır. Dil, hesap ve destek ekranları oradaki settings.json ile geçilir (ilk açılış soruları). Bağlantı verilirse
// uygulamanın kendi kutusuna yazılır ve Analiz Et'e basılır (yt-dlp ağdan bilgi çeker); bu görünümün alt çubuğu
// indirme klasörünün tam yolunu gösterir, yayımlanacak karede kullanılmaz. İş bitince yalnız bu sürecin ağacı kapatılır.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [exe, cikti, dil = 'tr', baglanti = ''] = process.argv.slice(2);
if (!exe || !cikti || !['tr', 'en'].includes(dil)) {
  console.error('kullanım: tt-uygulama.mjs <TekTikla.exe> <çıktı klasörü> tr|en [bağlantı]');
  process.exit(1);
}
const { chromium } = createRequire(join(process.env.GORSEL_ARAC ?? '.', 'package.json'))('playwright');
const PORT = 9523;
const kok = join(cikti, `profil-${dil}`);
const appdata = join(kok, 'Roaming');
mkdirSync(join(appdata, 'TekTikla'), { recursive: true });
mkdirSync(join(kok, 'Local'), { recursive: true });
mkdirSync(join(kok, 'indir'), { recursive: true });
writeFileSync(join(appdata, 'TekTikla', 'settings.json'), JSON.stringify({
  language: dil, account_skipped: true, support_seen: '3.0.0', auto_update_check: false, clipboard_watch: false,
  theme: 'mono', font: 'grotesk', download_dir: join(kok, 'indir'),
}));
const env = {
  ...process.env,
  APPDATA: appdata,
  LOCALAPPDATA: join(kok, 'Local'),
  WEBVIEW2_USER_DATA_FOLDER: join(kok, 'webview2'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
};
const surec = spawn(exe, [], { env, stdio: 'ignore', windowsHide: false });
const kapat = () => spawnSync('taskkill', ['/PID', String(surec.pid), '/T', '/F'], { windowsHide: true });
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
let tarayici;
try {
  for (let i = 0; i < 60 && !tarayici; i++) {
    try { tarayici = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`); } catch { await bekle(1000); }
  }
  if (!tarayici) throw new Error('WebView2 CDP ucu açılmadı');
  let sayfa;
  for (let i = 0; i < 60 && !sayfa; i++) {
    sayfa = tarayici.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools:') && p.url() !== 'about:blank');
    if (!sayfa) await bekle(500);
  }
  if (!sayfa) throw new Error('uygulama sayfası yok');
  await sayfa.waitForLoadState('load');
  await sayfa.evaluate(() => document.fonts.ready);
  await bekle(2500);
  if (baglanti) {
    const kutu = sayfa.getByPlaceholder(/link/i).first();
    await kutu.fill(baglanti);
    await bekle(400);
    await sayfa.keyboard.press('Enter');
    await sayfa.waitForFunction(() => /\b\d+ (kalite|quality)/i.test(document.body.innerText), null, { timeout: 90_000 }).catch(() => {});
    await bekle(2500);
  }
  const olcu = await sayfa.evaluate(() => ({ g: innerWidth, y: innerHeight, dil: document.documentElement.lang, surum: document.body.innerText.match(/v?3\.\d+\.\d+/)?.[0] ?? null }));
  const cdp = await sayfa.context().newCDPSession(sayfa);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: olcu.g, height: olcu.y, deviceScaleFactor: 2, mobile: false });
  await bekle(800);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  const dosya = join(cikti, `tt-uygulama-${dil}${baglanti ? '-analiz' : ''}.png`);
  writeFileSync(dosya, Buffer.from(data, 'base64'));
  console.log(JSON.stringify({ dosya, css: `${olcu.g}x${olcu.y}`, dpr: 2, lang: olcu.dil, surumMetni: olcu.surum, adres: sayfa.url().replace(/\?.*$/, ''), zaman: new Date().toISOString() }));
} finally {
  try { await tarayici?.close(); } catch { /* bağlantı kapanmış olabilir */ }
  kapat();
}
