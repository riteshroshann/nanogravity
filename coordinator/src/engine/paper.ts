import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { program } from "./program";

const run = promisify(execFile);

/** the browser that is already here prints better than anything that could be shipped */
function browser(): string {
  const { ProgramFiles = "", "ProgramFiles(x86)": x86 = "", LOCALAPPDATA = "" } = process.env;
  const places = [
    ...[x86, ProgramFiles].map((at) => path.join(at, "Microsoft/Edge/Application/msedge.exe")),
    ...[ProgramFiles, x86, LOCALAPPDATA].map((at) =>
      path.join(at, "Google/Chrome/Application/chrome.exe"),
    ),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ];
  const found = places.find((at) => path.isAbsolute(at) && fs.existsSync(at));
  if (found) return found;
  for (const name of ["google-chrome", "chromium", "microsoft-edge"])
    try {
      return program(name);
    } catch {
      // the next one, then
    }
  throw new Error("Saving a PDF needs Edge or Chrome.");
}

export const fileName = (title: string): string =>
  title
    .replace(/\.(?:mdx?|html?)$/i, "")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Windows refuses them in a name
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 80)
    .replace(/^[. ]+|[. ]+$/g, "") || "document";

const escaped = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** the whole file. Its policy lets nothing run and nothing be fetched, whatever the document says */
export function sheet(title: string, body: string, css: string): string {
  return `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"><title>${escaped(title)}</title><style>${css}</style>${body}`;
}

/** what Word understands of a page's styles */
export const WORD = `body{font-family:Calibri,sans-serif;font-size:11pt;line-height:1.4}h1,h2,h3,h4{font-family:Calibri,sans-serif;margin:14pt 0 6pt 0}h1{font-size:20pt}h2{font-size:15pt}h3,h4{font-size:12pt}p,ul,ol{margin:0 0 8pt 0}table{width:100%;border-collapse:collapse;margin-bottom:8pt}th,td{border:1px solid #bbb;padding:4pt 6pt;text-align:left}pre,code{font-family:Consolas,monospace;font-size:9.5pt}blockquote{margin:0 0 8pt 18pt;color:#555}`;

/** the styles of a printed document, with its fonts inside */
export const printed = (dist: string): string =>
  fs
    .readFileSync(path.join(dist, "print.css"), "utf8")
    .replace(/url\(["']?\.?\/?(fonts\/[\w.-]+)["']?\)/g, (_, font: string) => {
      const data = fs.readFileSync(path.join(dist, font), "base64");
      return `url(data:font/woff2;base64,${data})`;
    });

/** LibreOffice, when it is here: it lays out Word and Excel files as they were meant to look */
function office(): string | null {
  const { ProgramFiles = "", "ProgramFiles(x86)": x86 = "" } = process.env;
  const found = [
    ...[ProgramFiles, x86].map((at) => path.join(at, "LibreOffice/program/soffice.exe")),
    "/Applications/LibreOffice.app/Contents/MacOS/soffice",
  ].find((at) => path.isAbsolute(at) && fs.existsSync(at));
  if (found) return found;
  try {
    return program("soffice");
  } catch {
    return null;
  }
}
export const officeThere = (): boolean => office() !== null;

export async function officePdf(bytes: Uint8Array, kind: string, target: string): Promise<void> {
  const at = office();
  if (!at) throw new Error("Making a PDF of this needs LibreOffice.");
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "paper-"));
  try {
    const file = path.join(folder, `file.${kind}`);
    fs.writeFileSync(file, bytes);
    await run(
      at,
      [
        // a place of its own, so one that is already open isn't asked to do it
        `-env:UserInstallation=${pathToFileURL(path.join(folder, "profile")).href}`,
        "--headless",
        "--norestore",
        "--convert-to",
        "pdf",
        "--outdir",
        folder,
        file,
      ],
      { windowsHide: true, timeout: 120_000 },
    );
    const made = path.join(folder, "file.pdf");
    if (!fs.existsSync(made)) throw new Error("The PDF couldn't be made.");
    fs.copyFileSync(made, target);
  } finally {
    await fs.promises
      .rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      .catch(() => {});
  }
}

export async function toPdf(html: string, target: string): Promise<void> {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "snow-"));
  try {
    const page = path.join(folder, "page.html");
    const made = path.join(folder, "page.pdf");
    fs.writeFileSync(page, html);
    await run(
      browser(),
      [
        "--headless=new",
        "--disable-gpu",
        "--disable-extensions",
        "--disable-sync",
        "--disable-background-networking",
        "--no-first-run",
        // no name leads anywhere, so nothing in the document can call home
        "--host-resolver-rules=MAP * ~NOTFOUND",
        `--user-data-dir=${path.join(folder, "profile")}`,
        "--no-pdf-header-footer",
        `--print-to-pdf=${made}`,
        pathToFileURL(page).href,
      ],
      { windowsHide: true, timeout: 60_000 },
    );
    if (!fs.existsSync(made)) throw new Error("The PDF couldn't be made.");
    fs.copyFileSync(made, target);
  } finally {
    // the browser may still hold its profile for a moment
    await fs.promises
      .rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      .catch(() => {});
  }
}
