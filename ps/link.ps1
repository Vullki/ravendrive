# RavenDrive Link Check snapshot. Read-only. Prints one JSON object:
# where every USB audio device sits, and which 2.4 GHz radios this PC has.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'native.ps1')

$present = @(Get-PnpDevice -PresentOnly)
$byId = @{}
foreach ($d in $present) { $byId[$d.InstanceId] = $d }

# Parent, bus name and location for every USB device. Piped one device at a time on purpose:
# passing a list of ids to -InstanceId returns rows labelled with the wrong device.
$usb = @($present | Where-Object { $_.InstanceId -like 'USB\*' })
$parent = @{}; $bus = @{}; $loc = @{}; $inf = @{}; $desc = @{}
if ($usb.Count) {
  $usb | Get-PnpDeviceProperty -KeyName 'DEVPKEY_Device_Parent', 'DEVPKEY_Device_BusReportedDeviceDesc', 'DEVPKEY_Device_LocationInfo',
                                         'DEVPKEY_Device_DriverInfPath', 'DEVPKEY_Device_DeviceDesc' | ForEach-Object {
    if     ($_.KeyName -eq 'DEVPKEY_Device_Parent')                { $parent[$_.InstanceId] = "$($_.Data)" }
    elseif ($_.KeyName -eq 'DEVPKEY_Device_BusReportedDeviceDesc') { $bus[$_.InstanceId] = "$($_.Data)".Trim() }
    elseif ($_.KeyName -eq 'DEVPKEY_Device_LocationInfo')          { $loc[$_.InstanceId] = "$($_.Data)" }
    elseif ($_.KeyName -eq 'DEVPKEY_Device_DriverInfPath')         { $inf[$_.InstanceId] = "$($_.Data)".ToLower() }
    elseif ($_.KeyName -eq 'DEVPKEY_Device_DeviceDesc')            { $desc[$_.InstanceId] = "$($_.Data)" }
  }
}

# Windows' own generic drivers give a device a generic name ("USB Composite Device", "USB Input Device",
# "USB Audio Device"), and those names are translated. So a generic device is told by the driver that
# runs it, never by its name.
function IsGenericUsb($id) {
  $svc = "$($byId[$id].Service)"
  return (($svc -eq 'usbccgp' -and $inf[$id] -eq 'usb.inf') -or ($svc -eq 'HidUsb' -and $inf[$id] -eq 'input.inf'))
}
function IsGenericAudio($id) {
  return ($inf[$id] -in 'wdma_usb.inf', 'usbaudio2.inf') -and ("$($byId[$id].FriendlyName)" -eq $desc[$id])
}
function IsHub($id) {
  $d = $byId[$id]
  return [bool](@($d.CompatibleID) -match '^USB\\Class_09') -or ("$($d.Service)" -match '^usbhub')
}

function NameOf($id) {
  $d = $byId[$id]
  if ($bus[$id] -and (-not $d -or (IsGenericUsb $id))) { return $bus[$id] }
  if ($d -and $d.FriendlyName) { return "$($d.FriendlyName)" }
  return "$($bus[$id])"
}

# The chain from a device up to its USB controller.
function Chain($id) {
  $steps = @(); $cur = $id; $guard = 0
  while ($cur -and $guard -lt 12) {
    $guard++
    $p = $parent[$cur]
    if (-not $p) { break }
    $kind = 'device'
    if ($p -like 'USB\ROOT_HUB*') { $kind = 'root' }
    elseif ($p -like 'PCI\*') { $kind = 'controller' }
    elseif (IsHub $p) { $kind = 'hub' }
    $steps += @{ id = $p; name = (NameOf $p); kind = $kind; location = $loc[$p] }
    if ($kind -eq 'controller') { break }
    $cur = $p
  }
  return $steps
}

# Physical USB devices: no interface suffix, a real vendor id.
$physical = @($usb | Where-Object { $_.InstanceId -like 'USB\VID*' -and $_.InstanceId -notmatch '&MI_\d\d' })

# USB audio devices, one per physical device.
$audio = @()
$audioIds = @{}
foreach ($d in ($present | Where-Object { $_.Class -eq 'MEDIA' -and $_.InstanceId -like 'USB\*' })) {
  $phys = $d.InstanceId
  if ($phys -match '&MI_\d\d' -and $parent[$phys]) { $phys = $parent[$phys] }
  if ($audioIds[$phys]) { continue }
  $audioIds[$phys] = $true
  $chain = @(Chain $phys)
  $vidpid = $null; if ($phys -match 'VID_([0-9A-Fa-f]{4})&PID_([0-9A-Fa-f]{4})') { $vidpid = "$($Matches[1]):$($Matches[2])".ToUpper() }
  $first = $null; if ($chain.Count) { $first = $chain[0] }
  $siblings = @()
  if ($first) {
    foreach ($s in $physical) {
      if ($s.InstanceId -ne $phys -and $parent[$s.InstanceId] -eq $first.id) { $siblings += (NameOf $s.InstanceId) }
    }
  }
  $name = "$($d.FriendlyName)"
  if ((IsGenericAudio $d.InstanceId) -and $bus[$phys]) { $name = $bus[$phys] }
  $audio += @{
    id = $phys; audioId = $d.InstanceId; name = $name; vidpid = $vidpid
    wireless = [bool]($name -match 'wireless|2\.4|dongle|receiver')
    location = $loc[$phys]; chain = $chain
    hubCount = @($chain | Where-Object { $_.kind -eq 'hub' }).Count
    onRootHub = [bool]($first -and $first.kind -eq 'root')
    siblings = $siblings
  }
}

# Radios in the 2.4 GHz band on this PC.
$radios = @()
foreach ($b in ($present | Where-Object { $_.Class -eq 'Bluetooth' -and ($_.InstanceId -like 'USB\*' -or $_.InstanceId -like 'PCI\*') })) {
  $radios += @{ kind = 'bluetooth'; id = $b.InstanceId; name = "$($b.FriendlyName)"; state = 'on'; usb = ($b.InstanceId -like 'USB\*')
                parent = $(if ($parent[$b.InstanceId]) { NameOf $parent[$b.InstanceId] } else { $null }) }
}
# What each Wi-Fi adapter is doing, asked from Windows' wireless service (not from netsh's text), by adapter.
$wlan = @{}
foreach ($w in (Get-WifiInterfaces)) { $wlan[$w.Guid] = $w }
$wifiIds = @{}
foreach ($a in (Get-NetAdapter | Where-Object { $_.PhysicalMediaType -match '802\.11' -or $_.InterfaceDescription -match 'Wireless|Wi-?Fi|802\.11|WLAN' })) {
  $state = 'idle'
  if ($a.Status -eq 'Disabled') { $state = 'off' } elseif ($a.Status -eq 'Up') { $state = 'connected' }
  $wifiIds[$a.PnPDeviceID] = $true
  $w = $wlan["$($a.InterfaceGuid)".ToUpper()]
  $ssid = $null; $channel = $null; $band = $null; $radioTypes = $null
  if ($w) {
    $radioTypes = $w.RadioTypes; $band = $w.Band
    if ($w.Ssid) { $ssid = $w.Ssid }
    if ($w.Channel -gt 0) { $channel = "$($w.Channel)" }
  }
  $radios += @{ kind = 'wifi'; id = $a.PnPDeviceID; name = $a.InterfaceDescription; adapter = $a.Name; state = $state
                radioTypes = $radioTypes; ssid = $ssid; channel = $channel; band = $band
                usb = ($a.PnPDeviceID -like 'USB\*')
                parent = $(if ($parent[$a.PnPDeviceID]) { NameOf $parent[$a.PnPDeviceID] } else { $null }) }
}
# Other wireless receivers (mouse, keyboard): told by their own name.
foreach ($s in $physical) {
  $id = $s.InstanceId
  if ($audioIds[$id] -or $wifiIds[$id] -or $s.Class -eq 'Bluetooth' -or $s.Class -eq 'Net') { continue }
  $n = NameOf $id
  if ($n -match 'wireless|receiver|dongle|2\.4 ?G|unifying|lightspeed|nano') {
    $radios += @{ kind = 'receiver'; id = $id; name = $n.Trim(); state = 'on'; usb = $true
                  parent = $(if ($parent[$id]) { NameOf $parent[$id] } else { $null }) }
  }
}

$wired = @(Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' -and $_.PhysicalMediaType -match '802\.3' } | ForEach-Object {
  @{ name = $_.InterfaceDescription; speed = $_.LinkSpeed } })

$suspend = Get-UsbSuspendAc                      # from Windows' power API, not from powercfg's text
$glog = Get-WinEvent -ListLog 'Microsoft-Windows-Audio/GlitchDetection'

$result = @{ audio = $audio; radios = $radios; wired = $wired; usbSuspend = $suspend
             glitchLog = [bool]$glog.IsEnabled; at = (Get-Date).ToString('s') }
[Console]::Out.WriteLine((ConvertTo-Json -InputObject $result -Compress -Depth 7))
