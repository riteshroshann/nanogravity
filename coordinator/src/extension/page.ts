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
