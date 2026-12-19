#!/usr/bin/env node
// TOUCHLINE 27 kulüp kareleri (taktik ve sezon/finans), gerçek Electron ve gerçek GPU ile: FM deposunun site çekim
// kitaplığını (scripts/site-capture/lib, o27/site dalı) YALNIZ OKUYARAK kullanır; FM çalışma ağacına yazmaz.
//
//   FM_CEKIM_KITAPLIGI=<FM>/scripts/site-capture/lib CEKIM_KLASORU=<geçici klasör> node kaynak/gorsel/cekim/tl-kulup.mjs
//
// "Kulübünü kur" kariyeri (kurgu kulüp Kenar, kurgu oyuncular; gerçek oyuncu adıyla çakışan kadro yeniden kurulur),
// 6 hafta oynanır, kadro / finans / taktik ekranları 1920x1150 CSS görünümde üst çubuk dışarıda 1920x1080 kırpılır,
// DPR 2 ile 3840x2160 ana kopya olur; TR çekilir, kayıt EN olarak yeniden açılıp aynı ekranlar çekilir.
// Ayrı Vite portu (9521) ve önbelleği, ayrı CDP portu (9522) ve --user-data-dir (CEKIM_KLASORU altında); Electron
// örtülme bayraklarıyla açılır (launch.mjs). Çekimden önce pencere-tasi.ps1 -Target '\\.\DISPLAY2' -Fit -Tile ve
// isi-bekcisi.ps1 çalışıyor olmalı (meta.json'da watchers alanı). release/win-unpacked/userdata kullanılmaz
// (assertSafeUserData). Ana kopyalardan özgün kareler: node betikler/gorseller.mjs --ozgun <girdi.json>.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const LIB = process.env.FM_CEKIM_KITAPLIGI;
const SCR = process.env.CEKIM_KLASORU;
if (!LIB || !SCR) {
  console.error('FM_CEKIM_KITAPLIGI ve CEKIM_KLASORU gerekli');
  process.exit(1);
}
const L = (f) => import(pathToFileURL(path.join(LIB, f)).href);
const MAS = path.join(SCR, 'masters');
fs.mkdirSync(MAS, { recursive: true });
const LOG = path.join(SCR, 'cek.log');
const log = (s) => { const line = `${new Date().toISOString()} ${s}`; console.log(line); fs.appendFileSync(LOG, `${line}\n`); };

const cfg = await L('config.mjs');
const VIEW = { width: 1920, height: 1150, deviceScaleFactor: 2 };
cfg.CLUB.screens = [
  { key: 'squad', view: 'squad', viewport: VIEW },
  { key: 'finance', view: 'finance', viewport: VIEW },
  { key: 'tactics', view: 'tactics', viewport: VIEW },
];
const { runClub } = await L('club-run.mjs');
const { startVite, electronVersion } = await L('launch.mjs');
const { assertSafeUserData, ROOT } = await L('env.mjs');
const sys = await L('system.mjs');

const ud = path.join(SCR, 'userdata', `club-${Date.now()}`);
assertSafeUserData(ud);
const meta = { started: new Date().toISOString(), versions: sys.versions(ROOT), electron: electronVersion(), gpu: sys.gpuQuery(), watchers: sys.watcherStatus(), view: VIEW, vitePort: 9521, cdpPort: 9522, userDataDir: ud };
log(`başla ${JSON.stringify({ v: meta.versions, e: meta.electron, gpu: meta.gpu?.raw, tile: meta.watchers?.tile, heat: meta.watchers?.heat })}`);
const vite = await startVite({ port: 9521, cacheDir: path.join(SCR, 'vite-cache') });
log(`vite ${vite.url} ${vite.version}`);
let code = 0;
try {
  const out = await runClub({ url: vite.url, cdpPort: 9522, userDataDir: ud, masters: MAS, log, deny: { words: cfg.FORBIDDEN_WORDS, ownImg: cfg.OWN_IMG } });
  meta.out = { frames: out.frames, create: out.create, advance: out.advance, formation: out.formation, formationAfter: out.formationAfter, blockedFaces: out.blockedFaces, consoleErrors: out.consoleErrors, nameScreen: { n: out.nameScreen?.n, realPool: out.nameScreen?.realPool, hits: out.nameScreen?.hits } };
  meta.watchersEnd = sys.watcherStatus();
  meta.gpuEnd = sys.gpuQuery();
  log('bitti');
} catch (e) {
  code = 1;
  meta.error = String(e?.stack || e);
  log(`HATA ${e?.message || e}`);
} finally {
  fs.writeFileSync(path.join(SCR, 'meta.json'), JSON.stringify(meta, null, 2));
  await vite.server.close();
}
process.exit(code);
