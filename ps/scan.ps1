# RavenDrive scan. Read-only. Prints one JSON object per line (NDJSON).
#   sys   machine summary
#   count number of drivers about to be listed
#   drv   one installed driver (present devices only)
#   ghosts number of devices Windows remembers that are not connected
#   phase  a slow step is starting
#   upd   one driver update offered by Windows Update's catalog
#   done  end, with timing
param([switch]$SkipUpdates)

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$sw = [Diagnostics.Stopwatch]::StartNew()

function Emit($o) {
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $o -Compress -Depth 5))
  [Console]::Out.Flush()
}
# Dates are written the same way on every PC: regional settings can switch the calendar (Hijri, Thai) otherwise.
$inv = [Globalization.CultureInfo]::InvariantCulture
function Day($d) { if ($d) { ([datetime]$d).ToString('yyyy-MM-dd', $inv) } else { $null } }

try {
  $os = Get-CimInstance Win32_OperatingSystem
  $bb = Get-CimInstance Win32_BaseBoard
  $cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
  $gpu = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name })
  Emit @{ t = 'sys'; os = $os.Caption; build = $os.Version; board = ('{0} {1}' -f $bb.Manufacturer, $bb.Product)
          cpu = "$cpu".Trim(); gpu = $gpu; host = $env:COMPUTERNAME }
} catch { Emit @{ t = 'warn'; where = 'sys'; msg = "$($_.Exception.Message)" } }

# Present devices, keyed by instance id: status and hardware ids.
$ent = @{}
try { Get-CimInstance Win32_PnPEntity | ForEach-Object { $ent[$_.DeviceID] = $_ } }
catch { Emit @{ t = 'warn'; where = 'entities'; msg = "$($_.Exception.Message)" } }

$seen = @{}
try {
  $drv = @(Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceName } | Sort-Object DeviceClass, DeviceName)
  Emit @{ t = 'count'; n = $drv.Count }
  foreach ($d in $drv) {
    $e = $ent[$d.DeviceID]
    $seen[$d.DeviceID] = $true
    $err = 0; $hw = @()
    if ($e) { $err = [int]$e.ConfigManagerErrorCode; if ($e.HardwareID) { $hw = @($e.HardwareID) } }
    Emit @{ t = 'drv'; id = $d.DeviceID; name = $d.DeviceName; cls = $d.DeviceClass; ver = $d.DriverVersion
            date = (Day $d.DriverDate); prov = $d.DriverProviderName; mfr = $d.Manufacturer; inf = $d.InfName
            signed = [bool]$d.IsSigned; signer = $d.Signer; err = $err; hw = $hw }
  }
} catch { Emit @{ t = 'warn'; where = 'drivers'; msg = "$($_.Exception.Message)" } }

# Present devices with a problem that have no driver row at all (for example "no driver installed").
foreach ($e in $ent.Values) {
  if ($e.ConfigManagerErrorCode -and -not $seen[$e.DeviceID]) {
    $hw = @(); if ($e.HardwareID) { $hw = @($e.HardwareID) }
    Emit @{ t = 'drv'; id = $e.DeviceID; name = $e.Name; cls = $e.PNPClass; ver = $null; date = $null; prov = $null
            mfr = $e.Manufacturer; inf = $null; signed = $false; signer = $null; err = [int]$e.ConfigManagerErrorCode; hw = $hw }
  }
}

try {
  $g = @(Get-PnpDevice | Where-Object { -not $_.Present })
  Emit @{ t = 'ghosts'; n = $g.Count }
} catch { Emit @{ t = 'warn'; where = 'ghosts'; msg = "$($_.Exception.Message)" } }

if (-not $SkipUpdates) {
  Emit @{ t = 'phase'; name = 'updates' }
  try {
    $session = New-Object -ComObject Microsoft.Update.Session
    $searcher = $session.CreateUpdateSearcher()
    $searcher.ServerSelection = 2   # Windows Update
    $res = $searcher.Search("IsInstalled=0 and Type='Driver'")
    foreach ($u in $res.Updates) {
      $ver = $null
      if ($u.Title -match '(\d+\.\d+\.\d+\.\d+)') { $ver = $Matches[1] }
      Emit @{ t = 'upd'; id = $u.Identity.UpdateID; title = $u.Title; ver = $ver; cls = $u.DriverClass
              prov = $u.DriverProvider; mfr = $u.DriverManufacturer; model = $u.DriverModel
              hwid = $u.DriverHardwareID; date = (Day $u.DriverVerDate)
              mb = [math]::Round($u.MaxDownloadSize / 1MB, 1); reboot = [int]$u.InstallationBehavior.RebootBehavior }
    }
    Emit @{ t = 'updates-done'; n = $res.Updates.Count }
  } catch {
    Emit @{ t = 'updates-error'; msg = "$($_.Exception.Message)" }
  }
}

Emit @{ t = 'done'; ms = $sw.ElapsedMilliseconds }
