# RavenDrive ghosts. Read-only. Prints one JSON object:
#   ghosts    devices Windows remembers that are not connected now
#   packages  third-party driver packages in the driver store, and whether a connected device uses each
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$all = @(Get-PnpDevice)
$gone = @($all | Where-Object { -not $_.Present })

# When each ghost was last connected.
$last = @{}
if ($gone.Count) {
  # Piped one device at a time on purpose: a list of ids returns rows labelled with the wrong device.
  $gone | Get-PnpDeviceProperty -KeyName 'DEVPKEY_Device_LastArrivalDate' | ForEach-Object {
    if ($_.Data) { $last[$_.InstanceId] = ([datetime]$_.Data).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture) }
  }
}
$ghosts = @($gone | Sort-Object Class, FriendlyName | ForEach-Object {
  $name = "$($_.FriendlyName)"; if (-not $name) { $name = "$($_.InstanceId)" }
  @{ id = $_.InstanceId; name = $name; cls = "$($_.Class)"; last = $last[$_.InstanceId] } })

# Which .inf each connected device runs on, and which ghosts would use which.
$inUse = @{}
Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.InfName } | ForEach-Object { $inUse[$_.InfName.ToLower()] = $true }

# Driver store packages, parsed by position so a translated Windows still works.
$packages = @()
$block = @()
$lines = @(pnputil /enum-drivers) + ''
foreach ($line in $lines) {
  if ("$line".Trim() -eq '') {
    if ($block.Count -ge 5 -and $block[0] -match 'oem\d+\.inf') {
      $vals = @($block | ForEach-Object { ($_ -split ':', 2)[1].Trim() })
      $inf = $vals[0]
      $date = $null; $ver = $null
      $dv = $vals | Where-Object { $_ -match '^\d{1,2}/\d{1,2}/\d{4}\s+\S+' } | Select-Object -First 1
      if ($dv -and $dv -match '^(\d{1,2})/(\d{1,2})/(\d{4})\s+(\S+)') { $date = '{0}-{1:00}-{2:00}' -f $Matches[3], [int]$Matches[1], [int]$Matches[2]; $ver = $Matches[4] }
      $orig = $vals[1]
      # Size on disk: the package's folder in the driver store.
      $mb = $null
      $stem = [IO.Path]::GetFileNameWithoutExtension($orig)
      $cands = @(Get-ChildItem "$env:WINDIR\System32\DriverStore\FileRepository" -Directory -Filter "$stem.inf_*")
      if ($cands.Count -gt 1) {
        $ref = Get-Item "$env:WINDIR\INF\$inf"
        $same = @($cands | Where-Object { (Get-Item (Join-Path $_.FullName $orig)).Length -eq $ref.Length })
        if ($same.Count -eq 1) { $cands = $same } else { $cands = @() }
      }
      if ($cands.Count -eq 1) {
        $sum = (Get-ChildItem $cands[0].FullName -Recurse -File | Measure-Object Length -Sum).Sum
        $mb = [math]::Round($sum / 1MB, 1)
      }
      $packages += @{ inf = $inf; orig = $orig; prov = $vals[2]; cls = $vals[3]; ver = $ver; date = $date
                      inUse = [bool]$inUse[$inf.ToLower()]; mb = $mb }
    }
    $block = @()
  } elseif ($line -match ':') { $block += $line }
}

$result = @{ ghosts = $ghosts; packages = $packages; at = (Get-Date).ToString('s') }
[Console]::Out.WriteLine((ConvertTo-Json -InputObject $result -Compress -Depth 5))
