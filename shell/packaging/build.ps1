# RavenDrive release build: the app bundle, the GitHub installer and the Microsoft Store package.
#
#   .\shell\packaging\build.ps1               # bundle + installer + MSIX
#   .\shell\packaging\build.ps1 -Skip msix    # leave a step out (bundle, installer, msix)
#   pwsh .\shell\packaging\build.ps1 -Test    # also a test-signed copy of the MSIX, to install on this PC
#
# Needs: shell\.venv with shell\requirements-lock.txt, Inno Setup 6 (installer),
#        Windows 10/11 SDK (MSIX: makeappx.exe, makepri.exe; -Test also signtool.exe and PowerShell 7).
# Output: shell\packaging\out\RavenDrive-<ver>-Setup.exe and RavenDrive-<ver>.msix
#         (the .msix is unsigned: the Microsoft Store signs it. Never upload the test copy.)
#         While CHANNEL in app\js\store.js says 'beta', <ver> reads like 0.4.0-beta in the file names.
#
# -Test writes out\test\: the same package with a file that switches on the two test options
# (see shell\main.py), signed with a new self-signed certificate. The certificate's private key is
# made in memory, written to a temporary .pfx only for signtool, and deleted in the same run.
param([string[]]$Skip = @(), [switch]$Test)
$ErrorActionPreference = 'Stop'

# Windows PowerShell 5.1 turns a native tool's stderr log lines into errors: run tools
# with that switched off and judge them by their exit code instead.
function Invoke-Tool([string]$what, [scriptblock]$cmd) {
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { & $cmd 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $prev }
  if ($LASTEXITCODE) { throw "$what failed (exit $LASTEXITCODE)" }
}

$pkg   = $PSScriptRoot
$shell = Split-Path -Parent $pkg
$root  = Split-Path -Parent $shell
$work  = Join-Path $pkg 'build'
$dist  = Join-Path $pkg 'dist'
$out   = Join-Path $pkg 'out'
New-Item -ItemType Directory -Force $work, $out | Out-Null
$noBom = New-Object Text.UTF8Encoding $false

$py = Join-Path $shell '.venv\Scripts\python.exe'
if (-not (Test-Path $py)) { throw 'shell\.venv not found: py -3.14 -m venv shell\.venv, then pip install -r shell\requirements-lock.txt' }

# One version for everything: VERSION in app\js\store.js.
$m = Select-String -Path (Join-Path $root 'app\js\store.js') -Pattern "^export const VERSION = '([0-9]+\.[0-9]+\.[0-9]+)'"
if (-not $m) { throw "VERSION = 'x.y.z' not found in app\js\store.js" }
$ver = $m.Matches[0].Groups[1].Value
$v = $ver.Split('.')
# The release channel beside it: CHANNEL = 'beta' or ''. It goes into names people see, never into the numeric version.
$c = Select-String -Path (Join-Path $root 'app\js\store.js') -Pattern "^export const CHANNEL = '([a-z]*)'"
if (-not $c) { throw "CHANNEL = '...' not found in app\js\store.js" }
$chan = $c.Matches[0].Groups[1].Value
$file = $ver; $shown = $ver
if ($chan) { $file = "$ver-$chan"; $shown = "$ver $chan" }
Write-Host "RavenDrive $shown" -ForegroundColor White

# ── 1. App bundle (PyInstaller) ─────────────────────────────────────────────
if ($Skip -notcontains 'bundle') {
  $vi = @"
VSVersionInfo(
  ffi=FixedFileInfo(filevers=($($v[0]), $($v[1]), $($v[2]), 0), prodvers=($($v[0]), $($v[1]), $($v[2]), 0),
    mask=0x3f, flags=0x0, OS=0x40004, fileType=0x1, subtype=0x0, date=(0, 0)),
  kids=[
    StringFileInfo([StringTable('040904B0', [
      StringStruct('CompanyName', 'VULLKI'),
      StringStruct('FileDescription', 'RavenDrive'),
      StringStruct('FileVersion', '$ver'),
      StringStruct('InternalName', 'RavenDrive'),
      StringStruct('LegalCopyright', 'Copyright (c) 2026 VULLKI. MIT License.'),
      StringStruct('OriginalFilename', 'RavenDrive.exe'),
      StringStruct('ProductName', 'RavenDrive'),
      StringStruct('ProductVersion', '$shown')])]),
    VarFileInfo([VarStruct('Translation', [1033, 1200])])
  ]
)
"@
  [IO.File]::WriteAllText((Join-Path $work 'version_info.txt'), $vi, $noBom)
  Invoke-Tool 'PyInstaller' { & $py -m PyInstaller --noconfirm --clean --log-level WARN --distpath $dist --workpath (Join-Path $work 'pyi') (Join-Path $pkg 'ravendrive.spec') }
}
$app = Join-Path $dist 'RavenDrive'
if (-not (Test-Path (Join-Path $app 'RavenDrive.exe'))) { throw "No bundle at $app" }
$bad = Get-ChildItem -Recurse $app -Filter 'Satoshi-*'
if ($bad) { throw "Satoshi must not be bundled (its licence does not allow it): $($bad.FullName -join ', ')" }
if (Get-ChildItem -Recurse $app -Filter 'test-build.flag') { throw 'The bundle holds test-build.flag: it must only be in the test copy.' }

# ── 2. Installer for GitHub (Inno Setup) ────────────────────────────────────
if ($Skip -notcontains 'installer') {
  $iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
            "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
            "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $iscc) { throw 'Inno Setup 6 not found (winget install JRSoftware.InnoSetup)' }
  Invoke-Tool 'Inno Setup' { & $iscc /Qp "/DAppVersion=$ver" "/DAppShown=$shown" "/DAppFile=$file" "/DSourceDir=$app" "/DOutDir=$out" (Join-Path $pkg 'installer\ravendrive.iss') }
}

# ── 3. Microsoft Store package (MSIX) ───────────────────────────────────────
function New-Msix([string]$layout, [string]$msix, $id, [switch]$TestCopy) {
  if (Test-Path $layout) { Remove-Item -Recurse -Force $layout }
  Copy-Item -Recurse $app $layout
  Copy-Item -Recurse (Join-Path $pkg 'msix\Assets') (Join-Path $layout 'Assets')
  if ($TestCopy) { [IO.File]::WriteAllText((Join-Path $layout '_internal\test-build.flag'), "A test build: --debug-port and --no-claude work. Not for release.`n", $noBom) }
  $manifest = (Get-Content -Raw -Encoding UTF8 (Join-Path $pkg 'msix\AppxManifest.xml')).
    Replace('{{NAME}}', $id.name).Replace('{{PUBLISHER}}', $id.publisher).
    Replace('{{PUBLISHER_DISPLAY}}', $id.publisher_display).Replace('{{DISPLAY_NAME}}', $id.display_name).
    Replace('{{VERSION}}', "$ver.0")
  [IO.File]::WriteAllText((Join-Path $layout 'AppxManifest.xml'), $manifest, $noBom)

  # resources.pri maps "Assets\StoreLogo.png" to its scale and target-size variants.
  $pricfg = Join-Path $work 'priconfig.xml'
  Invoke-Tool 'makepri createconfig' { & $makepri createconfig /cf $pricfg /dq en-US /pv 10.0.0 /o } | Out-Null
  # One .msix loads only resources.pri: drop the default <packaging> block, or makepri splits
  # the 125% and 150% logos into resources.scale-*.pri files that never get read.
  $cfg = [IO.File]::ReadAllText($pricfg) -replace '(?s)\s*<packaging>.*?</packaging>', ''
  [IO.File]::WriteAllText($pricfg, $cfg, $noBom)
  Invoke-Tool 'makepri new' { & $makepri new /pr $layout /cf $pricfg /mn (Join-Path $layout 'AppxManifest.xml') /of (Join-Path $layout 'resources.pri') /o } | Out-Null
  Invoke-Tool 'makeappx' { & $sdk.FullName pack /o /h SHA256 /d $layout /p $msix } | Select-Object -Last 1
}

if ($Skip -notcontains 'msix' -or $Test) {
  $sdk = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" -ErrorAction SilentlyContinue |
         Sort-Object FullName -Descending | Select-Object -First 1
  if (-not $sdk) { throw 'makeappx.exe not found: install the Windows 10/11 SDK' }
  $makepri = Join-Path $sdk.DirectoryName 'makepri.exe'
  $example = Get-Content -Raw -Encoding UTF8 (Join-Path $pkg 'msix\identity.example.json') | ConvertFrom-Json
}

if ($Skip -notcontains 'msix') {
  $idFile = Join-Path $pkg 'msix\identity.json'
  $id = $example
  if (Test-Path $idFile) { $id = Get-Content -Raw -Encoding UTF8 $idFile | ConvertFrom-Json }
  else { Write-Warning 'Using the placeholder Store identity (msix\identity.example.json): fine for testing, not for the Store.' }
  New-Msix (Join-Path $work 'msix-layout') (Join-Path $out "RavenDrive-$file.msix") $id
}

# ── 4. A test-signed copy, to install on this PC ────────────────────────────
if ($Test) {
  if ($PSVersionTable.PSVersion.Major -lt 7) { throw '-Test needs PowerShell 7 (pwsh): it makes the certificate in memory.' }
  $testOut = Join-Path $out 'test'
  New-Item -ItemType Directory -Force $testOut | Out-Null
  $msix = Join-Path $testOut "RavenDrive-$file-test.msix"
  New-Msix (Join-Path $work 'msix-layout-test') $msix $example -TestCopy

  $rsa = [Security.Cryptography.RSA]::Create(2048)
  $req = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
    $example.publisher, $rsa, [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
  $req.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
  $req.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new(
    [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature, $true))
  $eku = [Security.Cryptography.OidCollection]::new()
  [void]$eku.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.3'))                    # code signing
  $req.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($eku, $true))
  $cert = $req.CreateSelfSigned([DateTimeOffset]::Now.AddMinutes(-10), [DateTimeOffset]::Now.AddDays(7))
  $pfx = Join-Path $work 'sign-temp.pfx'
  $pass = [Guid]::NewGuid().ToString('N')
  try {
    [IO.File]::WriteAllBytes($pfx, $cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx, $pass))
    Invoke-Tool 'signtool' { & (Join-Path $sdk.DirectoryName 'signtool.exe') sign /fd SHA256 /f $pfx /p $pass $msix } | Select-Object -Last 1
  } finally {
    if (Test-Path $pfx) { Remove-Item -Force $pfx }
    $rsa.Dispose()
  }
  [IO.File]::WriteAllBytes((Join-Path $testOut 'test.cer'), $cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert))
  [IO.File]::WriteAllText((Join-Path $testOut 'thumbprint.txt'), $cert.Thumbprint, $noBom)
  "Test certificate: $($example.publisher)  thumbprint $($cert.Thumbprint)  valid until $($cert.NotAfter.ToString('yyyy-MM-dd'))"
}

Get-ChildItem $out -Recurse -File | Select-Object @{n='File'; e={$_.FullName.Substring($out.Length + 1)}}, @{n='MB'; e={[math]::Round($_.Length / 1MB, 1)}} | Format-Table -AutoSize
