# RavenDrive Audio Lab snapshot. Read-only. Prints one JSON object.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'native.ps1')
$inv = [Globalization.CultureInfo]::InvariantCulture   # dates the same on every PC, whatever the regional settings

# Which endpoint is the default: asked from Windows' own audio API.
$defaults = @{}
try {
  Add-Type -ErrorAction Stop -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace RavenDrive {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCls {}
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
  }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, out IntPtr o);
    [PreserveSig] int OpenPropertyStore(int access, out IntPtr props);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  }
  public static class Audio {
    public static string Default(int flow, int role) {
      var e = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCls());
      IMMDevice d;
      if (e.GetDefaultAudioEndpoint(flow, role, out d) != 0 || d == null) return "";
      string id; d.GetId(out id); return id ?? "";
    }
  }
}
'@
  $defaults['render']  = [RavenDrive.Audio]::Default(0, 0)
  $defaults['renderComm'] = [RavenDrive.Audio]::Default(0, 2)
  $defaults['capture'] = [RavenDrive.Audio]::Default(1, 0)
  $defaults['captureComm'] = [RavenDrive.Audio]::Default(1, 2)
} catch { $defaults['error'] = "$($_.Exception.Message)" }

function Read-Endpoints($flow) {
  $base = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\$flow"
  $out = @()
  foreach ($k in (Get-ChildItem $base)) {
    $state = (Get-ItemProperty $k.PSPath).DeviceState
    if ($state -ne 1) { continue }                       # 1 = active
    $p  = Get-ItemProperty "$($k.PSPath)\Properties"
    $fx = Get-ItemProperty "$($k.PSPath)\FxProperties"
    $fmt = $p.'{f19f064d-082c-4e27-bc73-6882a1bb8e4c},0'  # device format: 8-byte header, then WAVEFORMATEX
    $rate = $null; $bits = $null; $ch = $null
    if ($fmt -and $fmt.Length -ge 24) {
      $ch   = [BitConverter]::ToUInt16($fmt, 10)
      $rate = [BitConverter]::ToUInt32($fmt, 12)
      $bits = [BitConverter]::ToUInt16($fmt, 22)
    }
    $guid = $k.PSChildName
    $kind = if ($flow -eq 'Render') { 'render' } else { 'capture' }
    $inst = "$($p.'{b3f8fa53-0004-438e-9003-51a46e139bfc},2')" -replace '^\{\d+\}\.', ''
    $out += @{
      id = $guid; flow = $kind
      name = $p.'{a45c254e-df1c-4efd-8020-67d146a850e0},2'
      device = $p.'{b3f8fa53-0004-438e-9003-51a46e139bfc},6'
      rate = $rate; bits = $bits; channels = $ch
      instance = $inst
      isDefault = ("$($defaults[$kind])" -like "*$guid")
      isDefaultComm = ("$($defaults[$kind + 'Comm'])" -like "*$guid")
      enhancementsOff = ($fx.'{1da5d803-d492-4edd-8c23-e0c0ffee7f0e},5' -eq 1)
    }
  }
  return $out
}

$endpoints = @(Read-Endpoints 'Render') + @(Read-Endpoints 'Capture')

$services = @(Get-Service Audiosrv, AudioEndpointBuilder | ForEach-Object {
  @{ name = $_.Name; label = $_.DisplayName; status = "$($_.Status)" } })

# Hardware behind the sound: audio devices with their driver.
$hardware = @(Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceClass -eq 'MEDIA' -and $_.DeviceName } | ForEach-Object {
  $date = $null; if ($_.DriverDate) { $date = ([datetime]$_.DriverDate).ToString('yyyy-MM-dd', $inv) }
  @{ id = $_.DeviceID; name = $_.DeviceName; prov = $_.DriverProviderName; ver = $_.DriverVersion; date = $date
     usb = ($_.DeviceID -like 'USB\*') } })

# Errors and warnings from the audio logs, last 7 days.
$since = (Get-Date).AddDays(-7)
$events = @()
$ev = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Audio/Operational'; Level = 1, 2, 3; StartTime = $since } -MaxEvents 200)
$ev += @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Level = 1, 2, 3; StartTime = $since } -MaxEvents 2000 |
        Where-Object { $_.ProviderName -match 'audio|Audiosrv|HDAud|usbaudio|Realtek|RTK|FxSound' })
$groups = @($ev | Group-Object ProviderName, Id | Sort-Object Count -Descending | Select-Object -First 8 | ForEach-Object {
  $first = $_.Group | Sort-Object TimeCreated -Descending | Select-Object -First 1
  $msg = "$($first.Message)"; if ($msg.Length -gt 260) { $msg = $msg.Substring(0, 260) + '...' }
  # The level as a fixed word from its number: Windows' own label for it is translated.
  $level = @{ 1 = 'Critical'; 2 = 'Error'; 3 = 'Warning' }[[int]$first.Level]
  @{ provider = $first.ProviderName; id = $first.Id; count = $_.Count; level = $level
     last = $first.TimeCreated.ToString('yyyy-MM-dd HH:mm', $inv); message = ($msg -replace '\s+', ' ') } })

# Windows' own glitch log (off by default).
$glog = Get-WinEvent -ListLog 'Microsoft-Windows-Audio/GlitchDetection'
$glitch = @{ available = [bool]$glog; enabled = [bool]$glog.IsEnabled; last24h = 0; lastHour = 0; latest = $null }
if ($glog -and $glog.IsEnabled) {
  $g = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Audio/GlitchDetection'; StartTime = (Get-Date).AddHours(-24) } -MaxEvents 5000)
  $glitch.last24h = $g.Count
  $glitch.lastHour = @($g | Where-Object { $_.TimeCreated -gt (Get-Date).AddHours(-1) }).Count
  if ($g.Count) { $glitch.latest = $g[0].TimeCreated.ToString('yyyy-MM-dd HH:mm:ss', $inv) }
}

# USB selective suspend on the active power plan (0 = off, 1 = on), asked from Windows' power API.
$suspend = Get-UsbSuspendAc

$result = @{
  endpoints = $endpoints; services = $services; hardware = $hardware
  events = $groups; eventTotal = $ev.Count; glitch = $glitch
  usbSuspend = $suspend; defaultsError = $defaults['error']
  at = (Get-Date).ToString('s')
}
[Console]::Out.WriteLine((ConvertTo-Json -InputObject $result -Compress -Depth 6))
