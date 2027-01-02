import * as vscode from "vscode";

/** the shell of a panel; its script and styles come from dist */
export function page(webview: vscode.Webview, dist: vscode.Uri, script: string, title: string) {
  if (script === "whiteboard") return canvas(webview, dist, title);
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const uri = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, name));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src data:; font-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${uri("ui.css")}">
<title>${title}</title>
</head>
<body class="coordinator">
<div id="root"></div>
<script nonce="${nonce}" src="${uri(`${script}.js`)}"></script>
</body>
</html>`;
}

/**
 * The whiteboard's own shell. Excalidraw loads its parts and fonts as it needs them, so scripts
 * may also come from dist, and from nowhere else.
 */
function canvas(webview: vscode.Webview, dist: vscode.Uri, title: string) {
  const base = webview.asWebviewUri(vscode.Uri.joinPath(dist, "whiteboard"));
  const from = webview.cspSource;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src data: blob:; font-src ${from}; connect-src ${from}; style-src ${from} 'unsafe-inline'; script-src ${from}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${base}/styles.css">
<title>${title}</title>
</head>
<body data-base="${base}/">
<div id="root"></div>
<script type="module" src="${base}/main.js"></script>
</body>
</html>`;
}

/** the shell of a picture: nothing but the picture, and the bar that floats over it */
export function picturePage(
  webview: vscode.Webview,
  dist: vscode.Uri,
  src: string,
  { drawing, past }: { drawing: boolean; past: boolean },
) {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const uri = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, name));
  const quoted = src.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  const icon = (path: string) =>
    `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;
  const empty = past ? "It isn't in this version." : "This file is empty.";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src ${webview.cspSource}; font-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${uri("picture.css")}">
<title>Picture</title>
</head>
<body data-state="${src ? "loading" : "empty"}" data-src="${quoted}" data-vscode-context='{"preventDefaultContextMenuItems":true}'>
<div id="stage"><img id="picture" alt="" draggable="false"></div>
<div id="note"><p>${src ? "This picture can't be shown." : empty}</p><button class="as-text">Open as text</button></div>
<div id="bar" role="toolbar" aria-label="Zoom">
<button id="less" title="Zoom out (-)" aria-label="Zoom out">${icon("M3.500 8h9")}</button>
<button id="level"></button>
<button id="more" title="Zoom in (+)" aria-label="Zoom in">${icon("M8 3.500v9M3.500 8h9")}</button>
<span id="measure"></span>
<button id="download" title="Download" aria-label="Download">${icon("M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.2h10")}</button>
${drawing ? `<button class="as-text" title="Open as text" aria-label="Open as text">${icon("M5.500 4.500 2 8l3.500 3.500M10.500 4.500 14 8l-3.500 3.500")}</button>` : ""}
</div>
<script nonce="${nonce}" src="${uri("picture.js")}"></script>
</body>
</html>`;
}

/**
 * The shell of a document that can be edited. Its parts, fonts and workers come from dist; the
 * document itself comes as a message. Only a page of text may also load the pictures beside it.
 */
export function paperPage(webview: vscode.Webview, dist: vscode.Uri, name: string, title: string) {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const uri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, file));
  const from = webview.cspSource;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src ${from} data: blob:; font-src ${from} data: blob:; connect-src ${from} blob:; worker-src blob:; style-src ${from} 'unsafe-inline'; script-src 'nonce-${nonce}' ${from} 'wasm-unsafe-eval'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${uri(`${name}.css`)}">
<title>${title}</title>
</head>
<body data-state="loading" data-base="${uri(name)}/">
<div id="root"></div>
<script type="module" nonce="${nonce}" src="${uri(`${name}.js`)}"></script>
</body>
</html>`;
}
