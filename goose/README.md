# nanogoose

The same quiet workspace, in [Goose](https://github.com/aaif-goose/goose). Goose is its own Electron app, not a VS Code fork, so nothing here could be copied across: the look is rebuilt beside Goose's interface and patched into the app.

## install

Windows, Goose 1.58.1, and [bun](https://bun.sh). Close Goose first.

```
cd goose
bun install
bun theme/nano.ts "C:\path\to\Goose"
```

Add `--restore` to put the original back. The patched app is no longer signed, so it won't start with Smart App Control on. A Goose update replaces the patch; run it again.

The model menu expects the provider in `provider.json`. Copy it to `%APPDATA%\Block\goose\config\custom_providers\custom_neuralniti_claude.json` and put your key in the variable it names.

## what's inside

- White or pure black, the title bar tools, chat tabs, an explorer with git's colours, a read-only file pane, and the wolf.
- A message box with a plus, the model and nothing else. The plus brings the rest: files, commands, context, instructions, folder, extensions, permissions.
- `Ctrl+P` goes to a chat or file, `Ctrl+B` hides the sidebar, `Shift+Tab` changes the permission mode. Any mode but Auto shows its name.

Tracker, Whiteboard, Snow, Obsidian and Coordinator are an Antigravity extension, so they aren't here.

## how it works

Goose checks its own files at start. `theme/nano.ts` appends the changed ones to `app.asar`, redoes the hashes and stamps the new one into `Goose.exe`. It always starts from `stock/app.asar`, so it can run as often as you like.

`theme/ui/` is a second React root. It never touches Goose's tree: it adds hosts beside it and marks elements with attributes that `style.css` reads. There is no `:has()` in that stylesheet, because it cost 93 ms on every streamed frame of a long chat.

`bun run check` runs the formatter, types and tests.

Goose is Apache-2.0, and `stock/app.asar` is its unchanged interface code. The icons are Fluent Icons by Miguel Solorio (MIT).

Engineered by Ritesh Roshan.
