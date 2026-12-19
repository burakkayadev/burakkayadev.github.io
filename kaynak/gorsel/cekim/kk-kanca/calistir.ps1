# KolayKur'un gerçek penceresini 2x (192 DPI) çeker: kanca (StartupHook.cs) uygulama koduna dokunmaz.
#   dotnet build kaynak/gorsel/cekim/kk-kanca -c Release -o <klasör>\kanca
#   gh release download v1.0.0 -R burakkayadev/KolayKur -p KolayKur.exe -D <klasör>\uyg   (SHA-256 veri/surumler.json ile aynı olmalı)
#   powershell -File kaynak/gorsel/cekim/kk-kanca/calistir.ps1 -Klasor <klasör> -Dil tr|en [-Sayfa Settings] [-Ad -ayarlar]
# Ayarlar ve günlük KOLAYKUR_DATA_DIR ile <klasör>\veri-<dil> altına yazılır (kullanıcının KolayKur verisine dokunulmaz);
# dil ve koyu tema oradaki settings.json'dan gelir; lisans notu gösterilmiş sayılır.
param([string]$Klasor, [string]$Dil, [string]$Sorgu = "", [int]$Bekle = 6000, [int]$Sec = 0, [string]$Sayfa = "", [string]$Ad = "")
$veri = Join-Path $Klasor "veri-$Dil"
New-Item -ItemType Directory -Force -Path $veri | Out-Null
Set-Content -Path (Join-Path $veri 'settings.json') -NoNewline -Encoding ascii -Value ('{"Language":"' + $Dil + '","LicenseNoticeShown":true,"Theme":"Dark","LicenseNoticeVersion":2}')
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = Join-Path $Klasor 'uyg\KolayKur.exe'
$psi.WorkingDirectory = Join-Path $Klasor 'uyg'
$psi.UseShellExecute = $false
$psi.EnvironmentVariables['KOLAYKUR_DATA_DIR'] = $veri
$psi.EnvironmentVariables['DOTNET_STARTUP_HOOKS'] = Join-Path $Klasor 'kanca\KareKancasi.dll'
$psi.EnvironmentVariables['KARE_CIKTI'] = Join-Path $Klasor "kare-$Dil$Ad.png"
$psi.EnvironmentVariables['KARE_SORGU'] = $Sorgu
$psi.EnvironmentVariables['KARE_BEKLE'] = "$Bekle"
$psi.EnvironmentVariables['KARE_SEC'] = "$Sec"
$psi.EnvironmentVariables['KARE_SAYFA'] = $Sayfa
$p = [System.Diagnostics.Process]::Start($psi)
"pid=$($p.Id)"
if (-not $p.WaitForExit(120000)) { "zaman asimi; pid $($p.Id) kapatiliyor"; Stop-Process -Id $p.Id -Force }
"cikis=$($p.ExitCode)"
