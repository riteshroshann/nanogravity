import { type ExecFileOptions, execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const found = new Map<string, string>();

/**
 * Where a program is, looked for in PATH and nowhere else. Given a bare name, Windows tries the
 * folder it runs in first, so a repository could bring its own git.exe.
 */
export function program(name: string): string {
  const known = found.get(name);
  if (known) return known;
  const file = process.platform === "win32" ? `${name}.exe` : name;
  for (const folder of (process.env.PATH ?? "").split(path.delimiter)) {
    const at = path.join(folder.replace(/^"|"$/g, ""), file);
    if (!path.isAbsolute(at) || !fs.statSync(at, { throwIfNoEntry: false })?.isFile()) continue;
    found.set(name, at);
    return at;
  }
  throw new Error(`${name} isn't installed.`);
}

// a repository's own config can name programs to run, and these are the ones reading can reach
const QUIET = [
  "core.fsmonitor=false",
  "log.showSignature=false",
  "diff.external=",
  "core.hooksPath=/dev/null",
  "protocol.allow=never",
  "safe.bareRepository=explicit",
].flatMap((setting) => ["-c", setting]);

/** asks git about a repository nobody has vouched for: it reads, and starts nothing else */
export async function readGit(
  cwd: string,
  args: string[],
  options: ExecFileOptions = {},
): Promise<string> {
  const { stdout } = await run(program("git"), [...QUIET, ...args], {
    ...options,
    cwd,
    windowsHide: true,
    encoding: "utf8",
    timeout: 60_000,
    env: {
      ...process.env,
      NoDefaultCurrentDirectoryInExePath: "1",
      GIT_NO_LAZY_FETCH: "1",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_TERMINAL_PROMPT: "0",
    },
  });
  return stdout as string;
}
