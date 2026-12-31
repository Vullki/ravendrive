# Runs the Windows App Certification Kit on a test-signed package. Must run elevated (one Windows prompt).
# The kit installs the package, starts the app several times, and removes it again: windows open and
# close on their own for some minutes. When it is done, the test certificate is taken out of
# LocalMachine\TrustedPeople again (pass its thumbprint), whether the kit passed or not.
#
#   run-wack.ps1 -Msix <signed .msix> -Report <new .xml> -Log <file> [-Thumbprint <hex>]
param([Parameter(Mandatory = $true)][string]$Msix, [Parameter(Mandatory = $true)][string]$Report,
      [Parameter(Mandatory = $true)][string]$Log, [string]$Thumbprint)
$ErrorActionPreference = 'Continue'
$kit = "${env:ProgramFiles(x86)}\Windows Kits\10\App Certification Kit\appcert.exe"
$lines = New-Object System.Collections.ArrayList
function Note($s) { [void]$lines.Add("$((Get-Date).ToString('HH:mm:ss'))  $s"); $lines | Set-Content -Encoding UTF8 $Log }
try {
  if (-not (Test-Path $kit)) { throw "appcert.exe not found at $kit" }
  if (Test-Path $Report) { Remove-Item -Force $Report }
  Note "kit: $kit"
  & $kit reset 2>&1 | ForEach-Object { Note "reset: $_" }
  & $kit test -appxpackagepath $Msix -reportoutputpath $Report 2>&1 | ForEach-Object { Note "test: $_" }
  Note "appcert exit: $LASTEXITCODE"
} catch {
  Note "error: $($_.Exception.Message)"
} finally {
  if ($Thumbprint -match '^[0-9A-Fa-f]{40}$') {
    $found = @(Get-ChildItem Cert:\LocalMachine\TrustedPeople | Where-Object Thumbprint -eq $Thumbprint)
    $found | Remove-Item
    $left = @(Get-ChildItem Cert:\LocalMachine\TrustedPeople | Where-Object Thumbprint -eq $Thumbprint).Count
    Note "certificate removed=$($found.Count) left=$left"
  }
  Note 'done'
}
