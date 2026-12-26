# nanogravity: a bare windows machine to the whole workspace. safe to run again: it keeps what is there
# and backs up your settings and keybindings. settings go last because writing them reloads the window.
# vscode/install.ps1 reuses this with VS Code's paths; with no arguments it only ever touches Antigravity.
param([string]$Cli, [string]$UserDir)
$ErrorActionPreference = 'Stop'

# a program that fails doesn't stop powershell by itself
function Assert-Ok($what) { if ($LASTEXITCODE) { throw "$what failed ($LASTEXITCODE)" } }
# for what the workspace can do without: said now, and once more at the end
$missed = @()
function Test-Ok($what) { if ($LASTEXITCODE) { $script:missed += $what; Write-Warning "$what failed ($LASTEXITCODE), the rest goes on" } }

# installs a program unless it is there already
$env:Path += ";$env:LOCALAPPDATA\Microsoft\WindowsApps"
function Add-Program($id, [switch]$Optional) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        if ($Optional) { Write-Host "no winget, so $id is left out"; return }
        throw "$id is missing and so is winget. Get 'App Installer' from the Microsoft Store, then run this again."
    }
    winget list --id $id -e --source winget --accept-source-agreements | Out-Null
    if (-not $LASTEXITCODE) { return }
    winget install --id $id -e --source winget --accept-source-agreements --accept-package-agreements
    if ($Optional) { if ($LASTEXITCODE) { Write-Host "$id didn't install, the rest goes on" } } else { Assert-Ok "installing $id" }
}

if (-not $Cli) {
    # both the "Antigravity" and "Antigravity IDE" builds are out there
    function Find-App { @('Antigravity IDE', 'Antigravity') | Where-Object { Test-Path "$env:LOCALAPPDATA\Programs\$_\bin" } | Select-Object -First 1 }
    if (-not (Find-App)) { Add-Program 'Google.AntigravityIDE' }
    $app = Find-App
    if (-not $app) { throw "Antigravity not found under $env:LOCALAPPDATA\Programs" }
    $Cli = (Get-ChildItem "$env:LOCALAPPDATA\Programs\$app\bin\*.cmd" | Select-Object -First 1).FullName
    $UserDir = "$env:APPDATA\$app\User"
}
Write-Host "editor: $Cli`nsettings: $UserDir`n"

# extensions, then the glacier theme built locally. only these two can't be missed
$needed = 'subframe7536.custom-ui-style', 'anthropic.claude-code'
Get-Content "$PSScriptRoot\extensions.txt" | Where-Object { $_ -and $_ -notmatch '^\s*#' } | ForEach-Object {
    & $Cli --install-extension $_.Trim() --force
    if ($_.Trim() -in $needed) { Assert-Ok "installing $_" } else { Test-Ok "installing $_" }
}
$vsix = & "$PSScriptRoot\glacier-oled\build.ps1" "$env:TEMP\glacier-oled.vsix"
& $Cli --install-extension $vsix --force
Assert-Ok 'installing the theme'

# coordinator, artifacts, tracker, whiteboard and the pet: one extension, built here with bun
$env:Path += ";$HOME\.bun\bin"
if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
    Add-Program 'Oven-sh.Bun'
    $env:Path += ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
Push-Location "$PSScriptRoot\coordinator"
try {
    bun install --frozen-lockfile --ignore-scripts
    Assert-Ok 'bun install'
    bun scripts/build.ts
    Assert-Ok 'building coordinator'
    bun scripts/sbom.ts
    Assert-Ok 'collecting licences'
    bun x vsce package --no-dependencies --allow-missing-repository --out "$env:TEMP\coordinator.vsix"
    Assert-Ok 'packaging coordinator'
} finally { Pop-Location }
& $Cli --install-extension "$env:TEMP\coordinator.vsix" --force
Assert-Ok 'installing coordinator'

# the companion above antigravity's message box: a plugin, added with the claude that ships in its extension
$claude = '.antigravity-ide', '.antigravity', '.vscode' |
    ForEach-Object { Get-Item "$HOME\$_\extensions\anthropic.claude-code-*\resources\native-binary\claude.exe" -ErrorAction SilentlyContinue } |
    Sort-Object LastWriteTime | Select-Object -Last 1
if ($claude) {
    & $claude plugin marketplace add riteshroshann/nanogravity
    Test-Ok 'adding the companion''s marketplace'
    & $claude plugin install companion@nanogravity
    Test-Ok 'installing the companion'
} else {
    Write-Host 'claude code not found, so the companion only lives in coordinator for now'
}

# jetbrains mono for code, and obsidian for the graphs. google sans is optional, segoe ui stands in
# the font may have come some other way, and installing it asks for an administrator
$fonts = 'HKCU:', 'HKLM:' | ForEach-Object { (Get-Item "$_\Software\Microsoft\Windows NT\CurrentVersion\Fonts" -ErrorAction SilentlyContinue).Property }
if (-not ($fonts -like 'JetBrainsMono N*')) { Add-Program 'DEVCOM.JetBrainsMonoNerdFont' -Optional }
if (-not (Test-Path 'HKCU:\Software\Classes\obsidian')) { Add-Program 'Obsidian.Obsidian' -Optional }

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
if ($missed) { Write-Warning "without: $($missed -join ', '). run this again to try once more." }
Write-Host "`ndone. run 'Custom UI Style: Reload' from the command palette."
