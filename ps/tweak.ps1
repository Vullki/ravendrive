# RavenDrive: settings a normal user may change without the admin prompt. Prints one JSON object.
#   -UsbSuspend 0|1   USB selective suspend on the active power plan (0 = off, 1 = on)
param([ValidateSet('0', '1')][string]$UsbSuspend)
$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'native.ps1')
$ok = $false; $now = $null
if ($UsbSuspend) {
  $sub = '2a737441-1930-4402-8d77-b2bebba308a3'; $set = '48e6b7a6-50f5-4782-a5d4-53bb8f07e226'
  & powercfg.exe /setacvalueindex SCHEME_CURRENT $sub $set $UsbSuspend 2>&1 | Out-Null
  $a = $LASTEXITCODE
  & powercfg.exe /setdcvalueindex SCHEME_CURRENT $sub $set $UsbSuspend 2>&1 | Out-Null
  & powercfg.exe /setactive SCHEME_CURRENT 2>&1 | Out-Null
  $now = Get-UsbSuspendAc                      # read back from Windows' power API, not from powercfg's text
  $ok = ($a -eq 0 -and "$now" -eq $UsbSuspend)
}
[Console]::Out.WriteLine((ConvertTo-Json -InputObject @{ ok = $ok; usbSuspend = $now } -Compress))
