# Tests the question the admin worker asks the app (the Ask function in ps\admin.ps1), without admin rights
# and without touching a driver or a restore point. It lifts the functions out of admin.ps1 and runs them
# against a temporary folder, with the app's side played by a background job that writes the answer file.
#   powershell -NoProfile -ExecutionPolicy Bypass -File dev\test-ask.ps1
$ErrorActionPreference = 'Stop'
$src = Join-Path (Split-Path $PSScriptRoot -Parent) 'ps\admin.ps1'
$ast = [Management.Automation.Language.Parser]::ParseFile($src, [ref]$null, [ref]$null)
$want = 'Log', 'Say', 'Ask'
foreach ($f in $ast.FindAll({ param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
  if ($want -contains $f.Name) { . ([scriptblock]::Create($f.Extent.Text)) }
}

$base = Join-Path ([IO.Path]::GetTempPath()) ('rd-ask-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force -Path (Join-Path $base 'run') | Out-Null
$Job = 'jtest01'
$log = Join-Path $base "run\$Job.log"
$file = Join-Path $base "run\$Job.answer"
$utf8 = New-Object System.Text.UTF8Encoding($false)
$inv = [Globalization.CultureInfo]::InvariantCulture

$fail = 0
function Check($name, $got, $expect) {
  $ok = ($got -eq $expect)
  if (-not $ok) { $script:fail++ }
  '{0}  {1}  (got {2}, expected {3})' -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $name, $got, $expect
}
# Plays the app: writes each text to the answer file, after the given wait in milliseconds.
# It returns only once the job is really running, so the waits below start from a known moment.
function Answer-Later($steps) {
  $mark = "$file.started"
  Remove-Item -LiteralPath $mark -Force -ErrorAction SilentlyContinue
  $job = Start-Job -ArgumentList $file, $steps, $mark -ScriptBlock {
    param($file, $steps, $mark)
    [IO.File]::WriteAllText($mark, '1')
    foreach ($s in $steps) { Start-Sleep -Milliseconds $s[0]; [IO.File]::WriteAllText($file, $s[1]) }
  }
  while (-not (Test-Path -LiteralPath $mark)) { Start-Sleep -Milliseconds 50 }
  Remove-Item -LiteralPath $mark -Force -ErrorAction SilentlyContinue
  $job
}

$j = Answer-Later @(, @(700, 'no-restore=yes'));                     Check 'yes is a yes' (Ask 'no-restore' 'q' @{} 8) $true;  $j | Wait-Job | Remove-Job
$j = Answer-Later @(, @(700, 'no-restore=no'));                      Check 'no is a no' (Ask 'no-restore' 'q' @{} 8) $false;   $j | Wait-Job | Remove-Job
$t = [Diagnostics.Stopwatch]::StartNew();                            Check 'no answer is a no' (Ask 'no-restore' 'q' @{} 2) $false
Check 'and it waited its full time' ($t.Elapsed.TotalSeconds -ge 2) $true
$j = Answer-Later @(, @(500, 'yes'));                                Check 'a bare yes is not an answer' (Ask 'no-restore' 'q' @{} 2) $false; $j | Wait-Job | Remove-Job
$j = Answer-Later @(, @(500, 'other=yes'));                          Check 'an answer to another question is not an answer' (Ask 'no-restore' 'q' @{} 2) $false; $j | Wait-Job | Remove-Job
$j = Answer-Later @(@(500, 'no-rest'), @(600, 'no-restore=yes'));    Check 'a half-written answer is waited out' (Ask 'no-restore' 'q' @{} 8) $true; $j | Wait-Job | Remove-Job
[IO.File]::WriteAllText($file, 'no-restore=yes');                    Check 'an answer left from before the question is thrown away' (Ask 'no-restore' 'q' @{} 2) $false
Check 'the answer file is gone afterwards' (Test-Path $file) $false

$asks = @(Get-Content $log -Encoding UTF8 | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object { $_.t -eq 'ask' })
Check 'every question is in the log' $asks.Count 7
Check 'the question carries its id' $asks[0].id 'no-restore'
$null = Ask 'no-restore' 'q' @{ last = '2026-12-28T10:00:00' } 1
$last = Get-Content $log -Encoding UTF8 | Select-Object -Last 1 | ConvertFrom-Json
Check 'extra facts travel with the question' $last.last '2026-12-28T10:00:00'

Remove-Item -LiteralPath $base -Recurse -Force
if ($fail) { "$fail check(s) failed."; exit 1 }
'All checks passed.'
