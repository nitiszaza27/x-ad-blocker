param(
  [switch]$LaunchIsolated
)

$ErrorActionPreference = "Stop"
$extDir = $PSScriptRoot
$edgeExe = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

if (-not (Test-Path $edgeExe)) {
  $appPath = Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" -ErrorAction SilentlyContinue
  if ($appPath -and $appPath.'(default)') {
    $edgeExe = $appPath.'(default)'
  } else {
    throw "Microsoft Edge executable not found."
  }
}

# Copy extension folder path to clipboard for instant Load Unpacked paste
Set-Clipboard -Value $extDir

if ($LaunchIsolated) {
  $profileDir = Join-Path $env:LOCALAPPDATA "XAdBlockerEdgeProfile"
  Start-Process -FilePath $edgeExe -ArgumentList @(
    "--user-data-dir=`"$profileDir`"",
    "--load-extension=`"$extDir`"",
    "https://x.com"
  )
  Write-Host "Launched isolated Microsoft Edge profile with X Ad Blocker loaded."
} else {
  Start-Process -FilePath $edgeExe -ArgumentList @("edge://extensions")
  Write-Host "Opened edge://extensions in Microsoft Edge."
  Write-Host "Extension path copied to clipboard: $extDir"
}
