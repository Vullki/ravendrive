# Runs elevated (one Windows prompt). Adds or removes the test build's certificate in
# LocalMachine\TrustedPeople, which is what lets Windows install a package signed with it.
#   trust-cert.ps1 -Cer <file> -Log <file>              add
#   trust-cert.ps1 -Remove -Thumbprint <hex> -Log <file>  remove
param([string]$Cer, [string]$Thumbprint, [switch]$Remove, [Parameter(Mandatory = $true)][string]$Log)
$ErrorActionPreference = 'Stop'
$store = 'Cert:\LocalMachine\TrustedPeople'
try {
  if ($Remove) {
    if ($Thumbprint -notmatch '^[0-9A-Fa-f]{40}$') { throw 'Bad thumbprint.' }
    $found = @(Get-ChildItem $store | Where-Object Thumbprint -eq $Thumbprint)
    $found | Remove-Item
    $left = @(Get-ChildItem $store | Where-Object Thumbprint -eq $Thumbprint).Count
    "removed=$($found.Count) left=$left thumbprint=$Thumbprint" | Set-Content -Encoding UTF8 $Log
  } else {
    $c = Import-Certificate -FilePath $Cer -CertStoreLocation $store
    "added subject=$($c.Subject) thumbprint=$($c.Thumbprint)" | Set-Content -Encoding UTF8 $Log
  }
} catch {
  "error: $($_.Exception.Message)" | Set-Content -Encoding UTF8 $Log
  exit 1
}
