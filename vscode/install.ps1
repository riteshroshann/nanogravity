# nanogravity for vs code: the same look with vs code's paths. antigravity is the main target, this is the side door.
$ErrorActionPreference = 'Stop'

# per-user install first, then the system-wide one
$cli = @("$env:LOCALAPPDATA\Programs\Microsoft VS Code\bin\code.cmd", "$env:ProgramFiles\Microsoft VS Code\bin\code.cmd") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $cli) { throw 'VS Code not found. Install it from code.visualstudio.com first.' }

& "$PSScriptRoot\..\install.ps1" -Cli $cli -UserDir "$env:APPDATA\Code\User"
