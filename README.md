# nanogravity

Antigravity, restyled. The editor stays stock; the whole look is one `settings.json`, a list of extensions and a theme.

## The prompt

Paste this into Claude Code inside Antigravity:

```
Make my Antigravity look exactly like the repo riteshroshann/nanogravity.

1. Clone it with `gh repo clone riteshroshann/nanogravity` into ~/dev, or `git pull` if it's already there. If `gh` is missing, install it with `winget install GitHub.cli`; if it isn't signed in, have me run `gh auth login`. This is Windows only.
2. Read settings.json, extensions.txt, install.ps1 and glacier-oled/build.ps1 before running anything.
3. Run `powershell -ExecutionPolicy Bypass -File install.ps1` from the repo. It installs every extension, the Glacier OLED theme and the JetBrains Mono font, then copies settings.json last. My old settings are kept as settings.json.bak-<date>.
4. Copying settings reloads the window and ends this chat. Tell me before you run it, and tell me to run "Custom UI Style: Reload" from the command palette afterwards.
5. When I say continue, run shot.ps1 and check the screenshot: Windows buttons flush top right, sidebar toggle, search and terminal at top left, one row of tabs with close buttons, rounded white panes on a soft grey canvas, no lines or square focus boxes, and grey, never orange, in Claude Code.

Don't edit the repo's files to make something fit. If anything differs, tell me what and why.
```

## Good to know

- The repo is private, so cloning needs a GitHub account with access.
- Restyle anything in `settings.json` under `custom-ui-style.stylesheet`. Saving reloads the window.
- For pure black, set `"workbench.colorTheme": "Glacier OLED"`.

---

Engineered by Ritesh Roshan
