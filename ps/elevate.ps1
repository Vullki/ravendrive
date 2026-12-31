# RavenDrive: asks Windows for administrator rights (the UAC prompt), then runs admin.ps1 with one job.
# Exit code 1223 means the prompt was declined.
param([Parameter(Mandatory = $true)][string]$Job)
if ($Job -notmatch '^[a-z0-9]{6,40}$') { exit 2 }
$admin = Join-Path $PSScriptRoot 'admin.ps1'
try {
  $p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$admin`"", '-Job', $Job)
  exit $p.ExitCode
} catch {
  exit 1223
}
