# nanogravity: put this look into Antigravity. settings go last because writing them reloads the window.
$ErrorActionPreference = 'Stop'

# both the "Antigravity" and "Antigravity IDE" builds are out there
$app = @('Antigravity IDE', 'Antigravity') | Where-Object { Test-Path "$env:LOCALAPPDATA\Programs\$_\bin" } | Select-Object -First 1
if (-not $app) { throw "Antigravity not found under $env:LOCALAPPDATA\Programs" }
$cli = Get-ChildItem "$env:LOCALAPPDATA\Programs\$app\bin\*.cmd" | Select-Object -First 1
$user = "$env:APPDATA\$app\User"

# extensions from open vsx, then the glacier theme built locally
Get-Content "$PSScriptRoot\extensions.txt" | Where-Object { $_ -and $_ -notmatch '^\s*#' } | ForEach-Object {
    & $cli.FullName --install-extension $_.Trim() --force
}
$vsix = & "$PSScriptRoot\glacier-oled\build.ps1" "$env:TEMP\glacier-oled.vsix"
& $cli.FullName --install-extension $vsix --force

# fonts: jetbrains mono for code. google sans is optional, segoe ui stands in
if (Get-Command winget -ErrorAction SilentlyContinue) {
    winget install --id DEVCOM.JetBrainsMonoNerdFont -e --accept-source-agreements --accept-package-agreements
}

# settings, keeping whatever was there as a dated backup
New-Item -ItemType Directory -Force $user | Out-Null
$dest = "$user\settings.json"
if (Test-Path $dest) { Copy-Item $dest "$dest.bak-$(Get-Date -Format yyyyMMdd-HHmmss)" }
Copy-Item "$PSScriptRoot\settings.json" $dest -Force
Write-Host "settings -> $dest"
Write-Host "`ndone. in $app run 'Custom UI Style: Reload' from the command palette."
