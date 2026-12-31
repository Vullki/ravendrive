# RavenDrive: opens Claude Code in its own terminal window, in the workspace folder,
# and hands it the task RavenDrive just wrote to task.md.
#   -Model, -Effort   optional: Claude Code's own --model and --effort, as chosen in the panel
param([Parameter(Mandatory = $true)][string]$Dir, [string]$Model, [string]$Effort)
if (-not (Test-Path (Join-Path $Dir 'task.md'))) { exit 3 }
# Both go into a command line, so only plain names get through.
$extra = ''
if ($Model -match '^[A-Za-z0-9][A-Za-z0-9.\-]{0,39}$') { $extra += " --model $Model" }
if ($Effort -in 'low', 'medium', 'high', 'xhigh', 'max') { $extra += " --effort $Effort" }
Start-Process powershell.exe -WorkingDirectory $Dir -ArgumentList @(
  '-NoExit', '-Command', "claude$extra 'Read task.md in this folder and carry it out.'")
[Console]::Out.WriteLine('{"t":"opened"}')
