# nanogravity: put this look into Antigravity. settings go last because writing them reloads the window.
# vscode/install.ps1 reuses this with VS Code's paths; with no arguments it only ever touches Antigravity.
param([string]$Cli, [string]$UserDir)
$ErrorActionPreference = 'Stop'

if (-not $Cli) {
    # both the "Antigravity" and "Antigravity IDE" builds are out there
    $app = @('Antigravity IDE', 'Antigravity') | Where-Object { Test-Path "$env:LOCALAPPDATA\Programs\$_\bin" } | Select-Object -First 1
    if (-not $app) { throw "Antigravity not found under $env:LOCALAPPDATA\Programs" }
    $Cli = (Get-ChildItem "$env:LOCALAPPDATA\Programs\$app\bin\*.cmd" | Select-Object -First 1).FullName
    $UserDir = "$env:APPDATA\$app\User"
}
Write-Host "editor: $Cli`nsettings: $UserDir`n"

# extensions, then the glacier theme built locally
Get-Content "$PSScriptRoot\extensions.txt" | Where-Object { $_ -and $_ -notmatch '^\s*#' } | ForEach-Object {
    & $Cli --install-extension $_.Trim() --force
}
$vsix = & "$PSScriptRoot\glacier-oled\build.ps1" "$env:TEMP\glacier-oled.vsix"
& $Cli --install-extension $vsix --force

# fonts: jetbrains mono for code. google sans is optional, segoe ui stands in
if (Get-Command winget -ErrorAction SilentlyContinue) {
    winget install --id DEVCOM.JetBrainsMonoNerdFont -e --accept-source-agreements --accept-package-agreements
}

# settings, keeping whatever was there as a dated backup
New-Item -ItemType Directory -Force $UserDir | Out-Null
$dest = "$UserDir\settings.json"
if (Test-Path $dest) { Copy-Item $dest "$dest.bak-$(Get-Date -Format yyyyMMdd-HHmmss)" }
Copy-Item "$PSScriptRoot\settings.json" $dest -Force
Write-Host "`ndone. run 'Custom UI Style: Reload' from the command palette."
