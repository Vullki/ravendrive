# RavenDrive admin worker. Runs elevated, started by elevate.ps1 after the Windows prompt.
# Reads its orders from <base>\run\<Job>.json and writes progress, one JSON object per line,
# to <base>\run\<Job>.log. The last line is always {"t":"end", ...}.
# A {"t":"ask", ...} line is a question for the person: the app answers in <base>\run\<Job>.answer.
param([Parameter(Mandatory = $true)][string]$Job)

$ErrorActionPreference = 'Continue'
if ($Job -notmatch '^[a-z0-9]{6,40}$') { exit 2 }
$base = Split-Path $PSScriptRoot -Parent
$jobFile = Join-Path $base "run\$Job.json"
$log = Join-Path $base "run\$Job.log"
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Log($o) { [IO.File]::AppendAllText($log, (ConvertTo-Json -InputObject $o -Compress -Depth 6) + "`n", $utf8) }
$inv = [Globalization.CultureInfo]::InvariantCulture     # time stamps the same on every PC, whatever the regional settings
function Say($msg, $kind = 'info') { Log @{ t = 'log'; kind = $kind; msg = "$msg"; at = (Get-Date).ToString('HH:mm:ss', $inv) } }
function Text($o) { (@($o) | ForEach-Object { "$_".Trim() } | Where-Object { $_ }) -join ' ' }
function Test-Inf($s) { "$s" -match '^oem\d+\.inf$' }
function Test-DevId($s) { ("$s".Length -gt 3) -and ("$s".Length -lt 400) -and ("$s" -notmatch '["`\r\n]') }
function Test-Guid($s) { "$s" -match '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$' }
function Is-Admin {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}
function Stamp { (Get-Date).ToString('yyyyMMdd-HHmmss', $inv) }

function Export-Package($inf, $dir) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $o = & pnputil.exe /export-driver $inf $dir 2>&1
  return @{ ok = ($LASTEXITCODE -eq 0); text = (Text $o) }
}

# Asks the person a yes or no question through the app and waits for the answer.
# The app shows it in the progress sheet and writes "<id>=yes" or "<id>=no" to <base>\run\<Job>.answer.
# No answer in time counts as no.
function Ask($id, $msg, $extra = @{}, $seconds = 300) {
  $file = Join-Path $base "run\$Job.answer"
  Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
  $q = @{ t = 'ask'; id = $id; msg = "$msg"; seconds = $seconds }
  foreach ($k in $extra.Keys) { $q[$k] = $extra[$k] }
  Log $q
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    if (Test-Path -LiteralPath $file) {
      $a = ''
      try { $a = ([IO.File]::ReadAllText($file)).Trim() } catch { }
      if ($a -eq "$id=yes" -or $a -eq "$id=no") {
        Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
        return ($a -eq "$id=yes")
      }
    }
    Start-Sleep -Milliseconds 300
  }
  return $false
}

# The newest restore point on this PC, or $null when there is none or Windows will not list them.
function Get-NewestRestorePoint {
  try {
    $p = @(Get-ComputerRestorePoint -ErrorAction Stop) | Sort-Object SequenceNumber | Select-Object -Last 1
    if ($p) { return @{ seq = [int]$p.SequenceNumber; at = $p.ConvertToDateTime($p.CreationTime); name = "$($p.Description)" } }
  } catch { }
  return $null
}

# Makes a restore point and then checks that one really exists: what Windows says is not taken on trust.
# Returns ok (a restore point from now, or one Windows kept from the last 24 hours), reused, msg, and the newest one found.
function New-RestorePoint($j) {
  $before = Get-NewestRestorePoint
  $said = ''
  if ($j.testNoRestore) { $said = 'Test run: the restore point step was skipped.' }   # only ever makes the worker stricter
  else {
    try { Checkpoint-Computer -Description 'RavenDrive: before driver update' -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop -WarningAction SilentlyContinue }
    catch { $said = "$($_.Exception.Message)" }
  }
  $now = Get-NewestRestorePoint
  $last = $null; if ($now) { $last = $now.at.ToString('s', $inv) }
  if (-not $j.testNoRestore -and $now) {
    if (-not $before -or $now.seq -ne $before.seq) { return @{ ok = $true; reused = $false; last = $last } }
    if ($now.at -gt (Get-Date).AddHours(-24)) { return @{ ok = $true; reused = $true; last = $last } }
  }
  if (-not $said) { $said = 'Windows made no restore point. System Protection may be turned off for this drive.' }
  return @{ ok = $false; reused = $false; msg = $said; last = $last }
}

function Do-Install($j) {
  $bdir = Join-Path $base ("backups\" + (Stamp))
  if ($j.restorePoint) {
    Say 'Creating a restore point...'
    $rp = New-RestorePoint $j
    if ($rp.ok) {
      if ($rp.reused) { Say 'Windows already made a restore point in the last 24 hours and kept that one.' 'warn' } else { Say 'Restore point created.' 'ok' }
      Log @{ t = 'restore'; ok = $true; reused = $rp.reused }
    } else {
      # No restore point: nothing goes further until the person has said so.
      Say "No restore point: $($rp.msg)" 'warn'
      Say 'Waiting for your answer...'
      $go = Ask 'no-restore' $rp.msg @{ last = $rp.last }
      Log @{ t = 'restore'; ok = $false; msg = $rp.msg; accepted = $go }
      if (-not $go) { return @{ ok = $false; stopped = 'no-restore'; msg = 'Windows could not make a restore point, so the update did not start.' } }
      Say 'Going on without a restore point, as you chose. The driver backup is still made first.' 'warn'
    }
  }
  foreach ($b in @($j.backup)) {
    if (-not (Test-Inf $b.inf)) { continue }
    $dir = Join-Path $bdir ($b.inf -replace '\.inf$', '')
    Say "Backing up the current driver of $($b.name) ($($b.inf))..."
    $r = Export-Package $b.inf $dir
    if ($r.ok) { Log @{ t = 'backup'; ok = $true; inf = $b.inf; dir = $dir; deviceId = $b.deviceId; name = $b.name; ver = $b.ver } }
    else { Say "Backup failed for $($b.inf): $($r.text)" 'warn'; Log @{ t = 'backup'; ok = $false; inf = $b.inf; name = $b.name } }
  }

  $want = @($j.updates | Where-Object { Test-Guid $_ })
  Say 'Asking Windows Update for the update files...'
  $session = New-Object -ComObject Microsoft.Update.Session
  $searcher = $session.CreateUpdateSearcher()
  $searcher.ServerSelection = 2
  $res = $searcher.Search("IsInstalled=0 and Type='Driver'")
  $picked = @($res.Updates | Where-Object { $want -contains $_.Identity.UpdateID })
  if ($picked.Count -eq 0) { Say 'Windows Update no longer offers these updates. Nothing was changed.' 'warn'; return @{ ok = $false; msg = 'Nothing to install.' } }

  $anyReboot = $false; $failed = 0
  foreach ($u in $picked) {
    $coll = New-Object -ComObject Microsoft.Update.UpdateColl
    if (-not $u.EulaAccepted) { $u.AcceptEula() }
    [void]$coll.Add($u)
    Say "Downloading: $($u.Title)"
    $dl = $session.CreateUpdateDownloader(); $dl.Updates = $coll
    $dr = $dl.Download()
    if ([int]$dr.ResultCode -notin 2, 3) {
      $failed++
      Say "Download failed (code $([int]$dr.ResultCode)): $($u.Title)" 'error'
      Log @{ t = 'installed'; id = $u.Identity.UpdateID; title = $u.Title; code = [int]$dr.ResultCode; stage = 'download'; reboot = $false }
      continue
    }
    Say "Installing: $($u.Title)"
    $in = $session.CreateUpdateInstaller(); $in.Updates = $coll
    $ir = $in.Install()
    $one = $ir.GetUpdateResult(0)
    $code = [int]$one.ResultCode   # 2 = done, 3 = done with errors, 4 = failed, 5 = aborted
    if ($code -notin 2, 3) { $failed++ }
    if ($one.RebootRequired) { $anyReboot = $true }
    $kind = 'ok'; if ($code -notin 2, 3) { $kind = 'error' }
    Say ("{0}: {1}" -f $(if ($kind -eq 'ok') { 'Installed' } else { "Install failed (code $code, 0x{0:X8})" -f $one.HResult }), $u.Title) $kind
    Log @{ t = 'installed'; id = $u.Identity.UpdateID; title = $u.Title; code = $code; stage = 'install'; reboot = [bool]$one.RebootRequired }
  }
  Log @{ t = 'install-done'; failed = $failed; total = $picked.Count; reboot = $anyReboot; backupDir = $bdir }
  return @{ ok = ($failed -eq 0); msg = "$($picked.Count - $failed) of $($picked.Count) installed."; reboot = $anyReboot }
}

function Do-Backup($j) {
  $bdir = Join-Path $base ("backups\" + (Stamp))
  $n = 0
  foreach ($b in @($j.backup)) {
    if (-not (Test-Inf $b.inf)) { Say "$($b.name): Windows' built-in drivers need no backup." 'warn'; continue }
    $dir = Join-Path $bdir ($b.inf -replace '\.inf$', '')
    $r = Export-Package $b.inf $dir
    if ($r.ok) { $n++; Say "Backed up $($b.name) to $dir" 'ok'; Log @{ t = 'backup'; ok = $true; inf = $b.inf; dir = $dir; deviceId = $b.deviceId; name = $b.name; ver = $b.ver } }
    else { Say "Backup failed for $($b.name): $($r.text)" 'error' }
  }
  return @{ ok = ($n -gt 0); msg = "$n driver(s) backed up."; dir = $bdir }
}

function Do-Rollback($j) {
  $root = [IO.Path]::GetFullPath((Join-Path $base 'backups'))
  $dir = [IO.Path]::GetFullPath("$($j.backupDir)")
  if (-not $dir.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $dir)) { return @{ ok = $false; msg = 'That backup folder is missing.' } }
  if (-not (Test-DevId $j.deviceId)) { return @{ ok = $false; msg = 'Bad device id.' } }
  $cur = Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceID -eq $j.deviceId } | Select-Object -First 1
  if ($cur -and $cur.DriverVersion -eq $j.oldVer) { Say 'This device is already on the backed-up version.' 'ok'; return @{ ok = $true; msg = 'Already on the old driver.' } }
  if ($cur -and (Test-Inf $cur.InfName)) {
    Say "Removing the newer package $($cur.InfName) ($($cur.DriverVersion))..."
    $o = & pnputil.exe /delete-driver $cur.InfName /uninstall 2>&1
    Say (Text $o)
  }
  Say 'Installing the backed-up driver...'
  $o = & pnputil.exe /add-driver (Join-Path $dir '*.inf') /install 2>&1
  Say (Text $o)
  & pnputil.exe /scan-devices | Out-Null
  Start-Sleep -Seconds 3
  $now = Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceID -eq $j.deviceId } | Select-Object -First 1
  $ok = ($now -and $now.DriverVersion -eq $j.oldVer)
  Log @{ t = 'rollback'; ok = $ok; ver = "$($now.DriverVersion)" }
  if ($ok) { return @{ ok = $true; msg = "Back on $($j.oldVer)." } }
  return @{ ok = $false; msg = "The device now reports $($now.DriverVersion), not $($j.oldVer)." }
}

function Do-RestartAudio {
  Say 'Stopping the audio engine...'
  Stop-Service Audiosrv -Force -ErrorAction SilentlyContinue
  Stop-Service AudioEndpointBuilder -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 600
  Say 'Starting it again...'
  Start-Service AudioEndpointBuilder -ErrorAction SilentlyContinue
  Start-Service Audiosrv -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 800
  $a = (Get-Service Audiosrv).Status; $b = (Get-Service AudioEndpointBuilder).Status
  $ok = ("$a" -eq 'Running' -and "$b" -eq 'Running')
  return @{ ok = $ok; msg = "Windows Audio: $a. Endpoint Builder: $b." }
}

function Do-Device($j, $verb) {
  if (-not (Test-DevId $j.id)) { return @{ ok = $false; msg = 'Bad device id.' } }
  $o = & pnputil.exe "/$verb-device" "$($j.id)" 2>&1
  $ok = ($LASTEXITCODE -eq 0)
  return @{ ok = $ok; msg = (Text $o) }
}

function Do-RemoveGhosts($j) {
  $okN = 0; $failN = 0
  foreach ($id in @($j.ids)) {
    if (-not (Test-DevId $id)) { $failN++; continue }
    $d = Get-PnpDevice -InstanceId $id -ErrorAction SilentlyContinue
    if ($d -and $d.Present) { $failN++; Say "Skipped (it is connected now): $($d.FriendlyName)" 'warn'; continue }
    $o = & pnputil.exe /remove-device "$id" 2>&1
    if ($LASTEXITCODE -eq 0) { $okN++ } else { $failN++; Say "Could not remove ${id}: $(Text $o)" 'warn' }
  }
  Log @{ t = 'ghosts-removed'; ok = $okN; failed = $failN }
  return @{ ok = ($okN -gt 0 -or $failN -eq 0); msg = "$okN removed, $failN left." ; removed = $okN }
}

function Do-DeletePackages($j) {
  $bdir = Join-Path $base ("backups\" + (Stamp))
  $inUse = @{}
  Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.InfName } | ForEach-Object { $inUse[$_.InfName.ToLower()] = $true }
  $okN = 0; $failN = 0
  foreach ($inf in @($j.infs)) {
    if (-not (Test-Inf $inf)) { $failN++; continue }
    if ($inUse[$inf.ToLower()]) { $failN++; Say "Skipped ${inf}: a connected device uses it." 'warn'; continue }
    $dir = Join-Path $bdir ($inf -replace '\.inf$', '')
    $r = Export-Package $inf $dir
    if (-not $r.ok) { $failN++; Say "Skipped ${inf}: could not back it up first." 'warn'; continue }
    $o = & pnputil.exe /delete-driver $inf 2>&1
    if ($LASTEXITCODE -eq 0) { $okN++; Log @{ t = 'package-removed'; inf = $inf; dir = $dir } }
    else { $failN++; Say "Windows kept ${inf}: $(Text $o)" 'warn' }
  }
  return @{ ok = ($okN -gt 0 -or $failN -eq 0); msg = "$okN removed, $failN kept."; removed = $okN; dir = $bdir }
}

function Do-GlitchLog($j) {
  $flag = 'false'; if ($j.on) { $flag = 'true' }
  $o = & wevtutil.exe sl 'Microsoft-Windows-Audio/GlitchDetection' "/e:$flag" 2>&1
  $ok = ($LASTEXITCODE -eq 0)
  return @{ ok = $ok; msg = $(if ($ok) { "Glitch log is $(if ($j.on) { 'on' } else { 'off' })." } else { Text $o }) }
}

function Do-UsbSuspend($j) {
  $v = 0; if ($j.on) { $v = 1 }
  & powercfg.exe /setacvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 $v | Out-Null
  & powercfg.exe /setdcvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 $v | Out-Null
  & powercfg.exe /setactive SCHEME_CURRENT | Out-Null
  return @{ ok = ($LASTEXITCODE -eq 0); msg = "USB power saving is $(if ($j.on) { 'on' } else { 'off' })." }
}

$result = @{ ok = $false; msg = 'Unknown action.' }
try {
  $j = Get-Content $jobFile -Raw -Encoding UTF8 | ConvertFrom-Json
  $admin = Is-Admin
  if (-not $admin -and $j.action -ne 'ping') { throw 'Not running as administrator.' }
  switch ("$($j.action)") {
    'ping'            { $result = @{ ok = $true; msg = "admin=$admin user=$env:USERNAME" } }
    'install'         { $result = Do-Install $j }
    'backup'          { $result = Do-Backup $j }
    'rollback'        { $result = Do-Rollback $j }
    'restart-audio'   { $result = Do-RestartAudio }
    'restart-device'  { $result = Do-Device $j 'restart' }
    'enable-device'   { $result = Do-Device $j 'enable' }
    'disable-device'  { $result = Do-Device $j 'disable' }
    'remove-ghosts'   { $result = Do-RemoveGhosts $j }
    'delete-packages' { $result = Do-DeletePackages $j }
    'glitch-log'      { $result = Do-GlitchLog $j }
    'usb-suspend'     { $result = Do-UsbSuspend $j }
  }
} catch {
  $result = @{ ok = $false; msg = "$($_.Exception.Message)" }
}
$result['t'] = 'end'
Log $result
exit 0
