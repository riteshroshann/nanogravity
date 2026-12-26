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
# a program that fails doesn't stop powershell by itself
function Assert-Ok($what) { if ($LASTEXITCODE) { throw "$what failed ($LASTEXITCODE)" } }
Write-Host "editor: $Cli`nsettings: $UserDir`n"

# extensions, then the glacier theme built locally
Get-Content "$PSScriptRoot\extensions.txt" | Where-Object { $_ -and $_ -notmatch '^\s*#' } | ForEach-Object {
    & $Cli --install-extension $_.Trim() --force
    Assert-Ok "installing $_"
}
$vsix = & "$PSScriptRoot\glacier-oled\build.ps1" "$env:TEMP\glacier-oled.vsix"
& $Cli --install-extension $vsix --force
Assert-Ok 'installing the theme'

# coordinator, artifacts and the companion: one extension, built here with bun
if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
    winget install --id Oven-sh.Bun -e --accept-source-agreements --accept-package-agreements
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:Path
}
Push-Location "$PSScriptRoot\coordinator"
try {
    bun install --frozen-lockfile --ignore-scripts
    Assert-Ok 'bun install'
    bun scripts/build.ts
    Assert-Ok 'building coordinator'
    bun x vsce package --no-dependencies --allow-missing-repository --out "$env:TEMP\coordinator.vsix"
    Assert-Ok 'packaging coordinator'
} finally { Pop-Location }
& $Cli --install-extension "$env:TEMP\coordinator.vsix" --force
Assert-Ok 'installing coordinator'

# the companion in every claude chat: a plugin, added with the claude that ships in its extension
$claude = '.antigravity-ide', '.antigravity', '.vscode' |
    ForEach-Object { Get-Item "$HOME\$_\extensions\anthropic.claude-code-*\resources\native-binary\claude.exe" -ErrorAction SilentlyContinue } |
    Sort-Object LastWriteTime | Select-Object -Last 1
if ($claude) {
    & $claude plugin marketplace add riteshroshann/nanogravity
    & $claude plugin install companion@nanogravity
} else {
    Write-Host 'claude code not found, so the companion only lives in coordinator for now'
}

# fonts: jetbrains mono for code. google sans is optional, segoe ui stands in
if (Get-Command winget -ErrorAction SilentlyContinue) {
    winget install --id DEVCOM.JetBrainsMonoNerdFont -e --accept-source-agreements --accept-package-agreements
}

# the title bar buttons: a script custom-ui-style loads, and the shortcuts its buttons press
$ui = "$HOME\.antigravity-ui"
New-Item -ItemType Directory -Force $ui, $UserDir | Out-Null
Copy-Item "$PSScriptRoot\antigravity-ui\titlebar.js" $ui -Force

function Install-UserFile($name, $text) {
    $dest = "$UserDir\$name"
    if (Test-Path $dest) { Copy-Item $dest "$dest.bak-$(Get-Date -Format yyyyMMdd-HHmmss)" }
    [IO.File]::WriteAllText($dest, $text)  # utf-8, no bom
    Write-Host "$name -> $dest"
}
Install-UserFile 'keybindings.json' ([IO.File]::ReadAllText("$PSScriptRoot\keybindings.json"))

# settings last. the script path in them is the author's home, so point it at this one
$titlebar = 'file:///' + ($HOME -replace '\\', '/') + '/.antigravity-ui/titlebar.js'
$settings = [IO.File]::ReadAllText("$PSScriptRoot\settings.json") -replace 'file:///[^"]*/\.antigravity-ui/titlebar\.js', $titlebar
Install-UserFile 'settings.json' $settings
Write-Host "`ndone. run 'Custom UI Style: Reload' from the command palette."
