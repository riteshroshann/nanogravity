# nanogravity for VS Code

The same look, on VS Code. Antigravity is the main target and gets fixed first; this is the side door. It works because Antigravity is built on VS Code, so the settings, extensions and CSS mostly carry straight over. A couple of rules aim at Antigravity-only parts (like its start page promo) and simply match nothing here.

There's nothing to copy in this folder. It reuses the repo's `settings.json`, `extensions.txt` and theme, so the two editors never drift apart.

## the prompt

Paste this into Claude Code inside VS Code:

```
Make my VS Code look like the repo riteshroshann/nanogravity, using its vscode/ folder.

1. Clone it with `gh repo clone riteshroshann/nanogravity` into ~/dev, or `git pull` if it's already there. If `gh` is missing, install it with `winget install GitHub.cli`; if it isn't signed in, have me run `gh auth login`. This is Windows only.
2. Read vscode/install.ps1, install.ps1, settings.json, keybindings.json, extensions.txt and antigravity-ui/titlebar.js before running anything.
3. Run `powershell -ExecutionPolicy Bypass -File vscode/install.ps1` from the repo. Only VS Code changes, never Antigravity. My old settings are kept as settings.json.bak-<date>.
4. Copying settings reloads the window and ends this chat. Tell me before you run it, and tell me to run "Custom UI Style: Reload" from the command palette afterwards.
5. When I say continue, run `shot.ps1 -App Code` and check the screenshot: Windows buttons flush top right, one row of tabs with close buttons, rounded white panes on a soft grey canvas, no lines or square focus boxes, and grey, never orange, in Claude Code.

Don't edit the repo's files to make something fit. If anything differs, tell me what and why.
```

## by hand

```powershell
powershell -ExecutionPolicy Bypass -File vscode\install.ps1
```

Then Ctrl+Shift+P, Custom UI Style: Reload. Extensions come from the VS Code Marketplace; all 27 are there.
