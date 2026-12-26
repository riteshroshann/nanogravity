import * as vscode from "vscode";

/** the shell of a panel; its script and styles come from dist */
export function page(webview: vscode.Webview, dist: vscode.Uri, script: string, title: string) {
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
