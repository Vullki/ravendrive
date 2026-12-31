# RavenDrive: how many glitches Windows' own audio glitch log recorded since a moment.
# Read-only. Prints one JSON object. The log must be switched on first (Audio Lab).
param([string]$Since)
$ErrorActionPreference = 'SilentlyContinue'
$log = Get-WinEvent -ListLog 'Microsoft-Windows-Audio/GlitchDetection'
$n = $null
if ($log -and $log.IsEnabled) {
  $from = (Get-Date).AddMinutes(-5)
  # The app sends an ISO time. Read as such, not by the PC's regional settings (a Hijri calendar rejects the year).
  if ($Since) { $from = [datetime]::Parse($Since, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind).ToLocalTime() }
  $n = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Audio/GlitchDetection'; StartTime = $from } -MaxEvents 5000).Count
}
[Console]::Out.WriteLine((ConvertTo-Json -InputObject @{ enabled = [bool]$log.IsEnabled; count = $n } -Compress))
