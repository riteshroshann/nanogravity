// Look inside a running Goose, for checking a theme change without guessing.
// Start Goose with: Goose.exe --remote-debugging-port=9333 --remote-debugging-address=127.0.0.1
//   bun tools/page.ts eval '<js expression>'
//   bun tools/page.ts shot out.png
// GOOSE_DEBUG_PORT picks another port than 9333.
const [mode, arg] = process.argv.slice(2);
if ((mode !== "eval" && mode !== "shot") || !arg) throw new Error("usage: page.ts eval <expression> | shot <file.png>");

const port = process.env.GOOSE_DEBUG_PORT ?? "9333";
const targets = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { webSocketDebuggerUrl: string }[];
const target = targets[0];
if (!target) throw new Error(`Goose has no page open on port ${port}`);

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
const call =
  mode === "eval"
    ? { method: "Runtime.evaluate", params: { expression: arg, returnByValue: true, awaitPromise: true } }
    : { method: "Page.captureScreenshot", params: { format: "png" } };
ws.send(JSON.stringify({ id: 1, ...call }));
const reply = await new Promise<string>((r) => ws.addEventListener("message", (e) => r(String(e.data))));
ws.close();

const { result } = JSON.parse(reply);
if (mode === "shot") await Bun.write(arg, Buffer.from(result.data, "base64"));
else {
  const value = result.result.value ?? result;
  console.log(typeof value === "string" ? value : JSON.stringify(value, null, 1));
}
