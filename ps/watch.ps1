# RavenDrive live watch. Read-only. Prints one JSON line a second until it is stopped.
# These are Windows' own performance counters (share of CPU time spent in DPCs and interrupts),
# not a latency trace in microseconds.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'native.ps1')
# Numbers always with a point: regional settings that use a comma would break the JSON.
$inv = [Globalization.CultureInfo]::InvariantCulture
function Num($x, $digits) { if ([double]::IsNaN($x)) { 'null' } else { [math]::Round($x, $digits).ToString($inv) } }
try {
  # Asked by their English names through Windows' counter API, which accepts them in every display language.
  $c = New-Counters @(
    '\Processor Information(_Total)\% DPC Time',
    '\Processor Information(_Total)\% Interrupt Time',
    '\Processor Information(_Total)\DPCs Queued/sec',
    '\Processor Information(_Total)\% Processor Time')
  while ($true) {
    if (-not $c.Paced) { Start-Sleep -Milliseconds 1000 }
    $v = $c.Read()
    [Console]::Out.WriteLine('{"t":"w","dpc":' + (Num $v[0] 2) + ',"intr":' + (Num $v[1] 2) + ',"dpcq":' + (Num $v[2] 0) + ',"cpu":' + (Num $v[3] 1) + '}')
    [Console]::Out.Flush()
  }
} catch {
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject @{ t = 'error'; msg = "$($_.Exception.Message)" } -Compress))
}
