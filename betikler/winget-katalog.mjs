#!/usr/bin/env node
// winget kataloğu: KolayKur "Kurulum listeni hazırla" adası (6. paket) için doğrulanmış winget kimlikleri
// (şartname bölüm 5; 2. paket kabulü: en az 30 kimlik, her birinin microsoft/winget-pkgs'te manifest yolu var).
//
//   node betikler/winget-katalog.mjs            denetler ve veri/winget-katalog.json'u yazar
//   node betikler/winget-katalog.mjs --denetle  anlık görüntüdeki kimlikleri yeniden denetler (yazmaz); eksik varsa 1
//   node betikler/winget-katalog.mjs --dosya <yol>
//
// Aday listesi bu dosyadadır (ADAYLAR): yaygın, ücretsiz ya da ücretsiz sürümü olan Windows uygulamaları. ad ürün
// adıdır (çevrilmez); kategori kodu adada TR/EN etikete çevrilir (metin kaynak/metin'de durur).
// Denetim GitHub REST contents API ile, microsoft/winget-pkgs'in o anki master commit'i üzerinde yapılır: kimliğin
// klasörü (manifests/<ilk harf, küçük>/<noktayla ayrılan parçalar>) listelenir, en yeni sürüm klasöründe
// <kimlik>.installer.yaml ya da tek dosyalık <kimlik>.yaml aranır (en çok 3 sürüm klasörü denenir). Katalogda
// her kimliğin klasör yolu ve bulunan sürümü, denetimin tarihi ve commit'i durur. Denetimden geçmeyen kimlik
// kataloğa girmez; 30'un altına düşerse dosya yazılmaz, çıkış 1. Kimlik: GH_TOKEN ya da GITHUB_TOKEN gerekir
// (aday başına 2 istek; kimliksiz sınır saatte 60). Token yalnız Authorization başlığına girer.

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

// derle.mjs içe aktarılırken Node sürümü package.json engines.node'a göre denetlenir (desteklenmeyen sürümde hata).
import { KOK } from './derle.mjs';
import { API, githubGetir, tokenAl, yerelSaat } from './surumleri-cek.mjs';

export const VARSAYILAN_DOSYA = join(KOK, 'veri', 'winget-katalog.json');
export const VERI_SURUMU = 1;
export const EN_AZ = 30;
export const WINGET_DEPO = 'microsoft/winget-pkgs';
export const KATEGORILER = Object.freeze(['tarayici', 'iletisim', 'medya', 'grafik', 'ofis', 'gelistirme', 'arac', 'guvenlik', 'oyun']);

/** [kimlik, ad, kategori]; kimlikler winget-pkgs'teki büyük/küçük harfiyle. */
export const ADAYLAR = Object.freeze([
  ['Mozilla.Firefox', 'Firefox', 'tarayici'],
  ['Google.Chrome', 'Google Chrome', 'tarayici'],
  ['Brave.Brave', 'Brave', 'tarayici'],
  ['Opera.Opera', 'Opera', 'tarayici'],
  ['Vivaldi.Vivaldi', 'Vivaldi', 'tarayici'],
  ['Discord.Discord', 'Discord', 'iletisim'],
  ['Telegram.TelegramDesktop', 'Telegram Desktop', 'iletisim'],
  ['Zoom.Zoom', 'Zoom', 'iletisim'],
  ['SlackTechnologies.Slack', 'Slack', 'iletisim'],
  ['OpenWhisperSystems.Signal', 'Signal', 'iletisim'],
  ['Microsoft.Teams', 'Microsoft Teams', 'iletisim'],
  ['VideoLAN.VLC', 'VLC', 'medya'],
  ['Spotify.Spotify', 'Spotify', 'medya'],
  ['OBSProject.OBSStudio', 'OBS Studio', 'medya'],
  ['Audacity.Audacity', 'Audacity', 'medya'],
  ['HandBrake.HandBrake', 'HandBrake', 'medya'],
  ['Daum.PotPlayer', 'PotPlayer', 'medya'],
  ['clsid2.mpc-hc', 'MPC-HC', 'medya'],
  ['GIMP.GIMP.3', 'GIMP', 'grafik'],
  ['Inkscape.Inkscape', 'Inkscape', 'grafik'],
  ['KDE.Krita', 'Krita', 'grafik'],
  ['BlenderFoundation.Blender', 'Blender', 'grafik'],
  ['IrfanSkiljan.IrfanView', 'IrfanView', 'grafik'],
  ['dotPDN.PaintDotNet', 'Paint.NET', 'grafik'],
  ['TheDocumentFoundation.LibreOffice', 'LibreOffice', 'ofis'],
  ['Notepad++.Notepad++', 'Notepad++', 'ofis'],
  ['SumatraPDF.SumatraPDF', 'SumatraPDF', 'ofis'],
  ['Obsidian.Obsidian', 'Obsidian', 'ofis'],
  ['Notion.Notion', 'Notion', 'ofis'],
  ['Microsoft.VisualStudioCode', 'Visual Studio Code', 'gelistirme'],
  ['Git.Git', 'Git', 'gelistirme'],
  ['OpenJS.NodeJS.LTS', 'Node.js LTS', 'gelistirme'],
  ['Python.Python.3.14', 'Python 3.14', 'gelistirme'],
  ['GitHub.GitHubDesktop', 'GitHub Desktop', 'gelistirme'],
  ['Microsoft.WindowsTerminal', 'Windows Terminal', 'gelistirme'],
  ['7zip.7zip', '7-Zip', 'arac'],
  ['Microsoft.PowerToys', 'PowerToys', 'arac'],
  ['voidtools.Everything', 'Everything', 'arac'],
  ['ShareX.ShareX', 'ShareX', 'arac'],
  ['AntibodySoftware.WizTree', 'WizTree', 'arac'],
  ['CrystalDewWorld.CrystalDiskInfo', 'CrystalDiskInfo', 'arac'],
  ['REALiX.HWiNFO', 'HWiNFO', 'arac'],
  ['CPUID.CPU-Z', 'CPU-Z', 'arac'],
  ['Rufus.Rufus', 'Rufus', 'arac'],
  ['qBittorrent.qBittorrent', 'qBittorrent', 'arac'],
  ['AnyDesk.AnyDesk', 'AnyDesk', 'arac'],
  ['Google.GoogleDrive', 'Google Drive', 'arac'],
  ['Dropbox.Dropbox', 'Dropbox', 'arac'],
  ['Bitwarden.Bitwarden', 'Bitwarden', 'guvenlik'],
  ['KeePassXCTeam.KeePassXC', 'KeePassXC', 'guvenlik'],
  ['Malwarebytes.Malwarebytes', 'Malwarebytes', 'guvenlik'],
  ['Valve.Steam', 'Steam', 'oyun'],
  ['EpicGames.EpicGamesLauncher', 'Epic Games Launcher', 'oyun'],
  ['GOG.Galaxy', 'GOG Galaxy', 'oyun'],
]);

/** winget kimliği biçimi (winget-cli PackageIdentifier deseni: en çok 128 karakter, nokta ayraçlı parçalar). */
export const KIMLIK_DESENI = /^[^.\s\\/:*?"<>|\x01-\x1f]{1,32}(\.[^.\s\\/:*?"<>|\x01-\x1f]{1,32}){1,7}$/;

/** Kimliğin winget-pkgs'teki klasörü: Mozilla.Firefox → manifests/m/Mozilla/Firefox. */
export function manifestYolu(kimlik) {
  if (!KIMLIK_DESENI.test(kimlik) || kimlik.length > 128) throw new Error(`winget kimliği geçersiz: ${kimlik}`);
  return `manifests/${kimlik[0].toLowerCase()}/${kimlik.split('.').join('/')}`;
}

/** Sürüm adlarını sayı parçalarıyla karşılaştırır (10.2 > 9.10); azalan sıra için ters çevir. */
export function surumKarsilastir(a, b) {
  const pa = a.split(/[^0-9]+/).filter(Boolean).map(Number);
  const pb = b.split(/[^0-9]+/).filter(Boolean).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (d) return d;
  }
  return a.localeCompare(b);
}

const yolKodla = (yol) => yol.split('/').map(encodeURIComponent).join('/');

/**
 * Bir kimliği denetler: { kimlik, yol, surum } ya da { kimlik, yol, hata }. Klasör listesindeki alt klasörlerden
 * rakamla başlayanlar sürüm sayılır (iç içe paket klasörleri, ör. Firefox/ESR, sürüm değildir).
 */
export async function kimlikDenetle(kimlik, { ref, ...secenek }) {
  const yol = manifestYolu(kimlik);
  const sorgu = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  let liste;
  try {
    liste = await githubGetir(`/repos/${WINGET_DEPO}/contents/${yolKodla(yol)}${sorgu}`, secenek);
  } catch (hata) {
    return { kimlik, yol, hata: hata.message };
  }
  if (!Array.isArray(liste)) return { kimlik, yol, hata: 'klasör değil' };
  const surumler = liste.filter((g) => g.type === 'dir' && /^\d/.test(g.name)).map((g) => g.name).sort(surumKarsilastir).reverse();
  for (const surum of surumler.slice(0, 3)) {
    let dosyalar;
    try {
      dosyalar = await githubGetir(`/repos/${WINGET_DEPO}/contents/${yolKodla(`${yol}/${surum}`)}${sorgu}`, secenek);
    } catch (hata) {
      return { kimlik, yol, hata: hata.message };
    }
    const adlar = new Set(Array.isArray(dosyalar) ? dosyalar.map((d) => d.name) : []);
    if (adlar.has(`${kimlik}.installer.yaml`) || adlar.has(`${kimlik}.yaml`)) return { kimlik, yol, surum };
  }
  return { kimlik, yol, hata: surumler.length ? 'sürüm klasöründe manifest yok' : 'sürüm klasörü yok' };
}

/** Adayları denetler; dönüş { katalog, eksikler }. */
export async function katalogUret({ adaylar = ADAYLAR, fetch = globalThis.fetch, token = tokenAl(), taban = process.env.GITHUB_API_URL || API, simdi = () => new Date() } = {}) {
  const secenek = { fetch, token, taban };
  const ref = (await githubGetir(`/repos/${WINGET_DEPO}/commits/master`, secenek)).sha;
  if (!/^[0-9a-f]{40}$/.test(ref ?? '')) throw new Error(`${WINGET_DEPO}: master commit'i okunamadı`);
  const sonuclar = [];
  for (const [kimlik] of adaylar) sonuclar.push(await kimlikDenetle(kimlik, { ref, ...secenek }));
  const paketler = adaylar
    .map(([kimlik, ad, kategori], i) => ({ kimlik, ad, kategori, ...sonuclar[i] }))
    .filter((p) => !p.hata)
    .map(({ kimlik, ad, kategori, yol, surum }) => ({ kimlik, ad, kategori, yol, surum }));
  const katalog = {
    surum: VERI_SURUMU,
    denetim: {
      tarih: simdi().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      depo: WINGET_DEPO,
      commit: ref,
      yontem: 'GitHub REST contents API: kimlik klasörü ve en yeni sürüm klasöründe <kimlik>.installer.yaml',
      aday: adaylar.length,
      dogrulanan: paketler.length,
    },
    paketler,
  };
  return { katalog, eksikler: sonuclar.filter((s) => s.hata) };
}

if (import.meta.main) {
  const arg = process.argv.slice(2);
  const i = arg.indexOf('--dosya');
  const dosya = i > -1 ? resolve(arg[i + 1]) : VARSAYILAN_DOSYA;
  const ad = relative(KOK, dosya) || dosya;
  try {
    if (arg.includes('--denetle')) {
      if (!existsSync(dosya)) throw new Error(`${ad} yok`);
      const eski = JSON.parse(await readFile(dosya, 'utf8'));
      const adaylar = eski.paketler.map((p) => [p.kimlik, p.ad, p.kategori]);
      const { katalog, eksikler } = await katalogUret({ adaylar });
      for (const e of eksikler) console.error(`EKSİK: ${e.kimlik} (${e.yol}): ${e.hata}`);
      console.log(`${ad}: ${katalog.paketler.length}/${adaylar.length} kimlik ${katalog.denetim.depo}@${katalog.denetim.commit.slice(0, 12)} üzerinde doğrulandı (${yerelSaat(katalog.denetim.tarih)})`);
      if (eksikler.length || katalog.paketler.length < EN_AZ) process.exit(1);
    } else {
      const { katalog, eksikler } = await katalogUret();
      for (const e of eksikler) console.error(`UYARI: kataloğa alınmadı: ${e.kimlik} (${e.yol}): ${e.hata}`);
      if (katalog.paketler.length < EN_AZ) throw new Error(`yalnız ${katalog.paketler.length} kimlik doğrulandı (en az ${EN_AZ}); dosya yazılmadı`);
      await mkdir(dirname(dosya), { recursive: true });
      const metin = `${JSON.stringify(katalog, null, 2)}\n`;
      await writeFile(dosya, metin);
      const { brotliCompressSync, constants } = await import('node:zlib');
      const br = brotliCompressSync(Buffer.from(metin), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
      console.log(`${ad} yazıldı: ${katalog.paketler.length}/${katalog.denetim.aday} kimlik doğrulandı (${katalog.denetim.depo}@${katalog.denetim.commit.slice(0, 12)}, ${yerelSaat(katalog.denetim.tarih)}); ${Buffer.byteLength(metin)} B, br ${br} B`);
    }
  } catch (hata) {
    console.error(`winget-katalog başarısız: ${hata.message}`);
    process.exit(1);
  }
}
