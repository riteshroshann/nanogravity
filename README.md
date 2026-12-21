# nanogravity

The smallest possible fork of Antigravity: no fork at all. The editor stays stock, and every change lives in one settings file, a handful of extensions and a theme. Clean white canvas, Claude-app title bar, Windows buttons flush right, one row of tabs, a tight rounded sidebar, grey instead of orange in Claude Code. Glacier OLED is there when you want pure black.

## Get it

1. Install [Antigravity](https://antigravity.google) the normal way.
2. Close it, then in PowerShell:

```powershell
git clone https://github.com/riteshroshann/nanogravity
cd nanogravity
powershell -ExecutionPolicy Bypass -File install.ps1
```

3. Open Antigravity, `Ctrl+Shift+P`, run **Custom UI Style: Reload**. Done.

Your old `settings.json` is kept next to the new one as `settings.json.bak-<date>`.

## What's here

```
settings.json        the whole look: layout, colours, and the CSS that restyles the workbench
extensions.txt       every extension, pulled from Open VSX
glacier-oled/        the pure-black theme, source plus build.ps1 that packs it into a .vsix
install.ps1          copies settings, installs extensions and theme, gets the font
shot.ps1             screenshots the editor window so you can check a change
```

## Why there's no editor source

Antigravity ships closed and prebuilt, so there's nothing to fork. You don't need it: `custom-ui-style` injects CSS into the running workbench, which reaches anything a real fork could restyle, and it survives updates.

## Changing things

All the styling is in `settings.json`:

- `custom-ui-style.stylesheet` is CSS for the editor chrome. Keys are selectors, values are style objects. Find a selector with **Developer: Toggle Developer Tools**.
- `custom-ui-style.webview.stylesheet` is the same for panels such as Claude Code.
- `workbench.colorCustomizations` sets colours per theme. `[Default Light Modern]` is the white look, `[Rosé Pine]` is tuned to glacier blue.
- For pure black, set `"workbench.colorTheme": "Glacier OLED"`.

Saving the file reloads the window. Run `.\shot.ps1` and look before you call it done.

Fonts are JetBrains Mono Nerd Font for code (the installer fetches it) and Google Sans for the UI, which falls back to Segoe UI if you don't have it.

---

Engineered by Ritesh Roshan
