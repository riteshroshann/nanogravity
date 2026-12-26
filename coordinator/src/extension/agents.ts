import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { writeAtomic } from "../engine/store";

const run = promisify(execFile);
const NAME = "snow";
/** what it was called before; Claude has artifacts of its own */
const OLD = "artifacts";

interface Config {
  mcpServers?: Record<string, unknown>;
}

function read(file: string): Config {
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : "";
  return text ? (JSON.parse(text) as Config) : {};
}

/**
 * Lets Claude Code read the memory, through a small MCP server. Antigravity's own agent runs one
 * for all its windows, in no folder, so it could only be given every project or none.
 */
export class Agents {
  private claudeConfig = path.join(process.env.CLAUDE_CONFIG_DIR ?? os.homedir(), ".claude.json");
  private antigravityConfig = path.join(os.homedir(), ".gemini", "config", "mcp_config.json");

  constructor(
    private root: string,
    private dist: string,
    private claude: () => string,
  ) {
    if (fs.existsSync(this.program)) this.copy();
    void this.renamed().catch(() => {});
  }

  /** kept outside the extension, whose folder changes with every version */
  private get program(): string {
    return path.join(this.root, "bin", "mcp.js");
  }

  get connected(): boolean {
    try {
      const servers = read(this.claudeConfig).mcpServers;
      return Boolean(servers?.[NAME] ?? servers?.[OLD]);
    } catch {
      return false;
    }
  }

  /** whoever was connected under the old name stays connected under the new one */
  async renamed(): Promise<void> {
    const old = read(this.claudeConfig).mcpServers?.[OLD] as { args?: unknown[] } | undefined;
    if (old?.args?.[0] !== this.program) return;
    if (!read(this.claudeConfig).mcpServers?.[NAME]) await this.connect();
    await this.remove(OLD);
  }

  private async remove(name: string): Promise<void> {
    await run(this.claude(), ["mcp", "remove", "--scope", "user", name], { windowsHide: true });
  }

  private copy(): void {
    fs.mkdirSync(path.dirname(this.program), { recursive: true });
    for (const name of ["mcp.js", "model.bin"]) {
      const from = path.join(this.dist, name);
      const to = path.join(path.dirname(this.program), name);
      if (
        fs.statSync(to, { throwIfNoEntry: false })?.size !== fs.statSync(from).size ||
        name === "mcp.js"
      )
        fs.copyFileSync(from, to);
    }
  }

  async connect(): Promise<void> {
    this.copy();
    // the editor's own program doubles as Node, so nothing else has to be installed
    const server = {
      command: process.execPath,
      args: [this.program, this.root],
      env: { ELECTRON_RUN_AS_NODE: "1" },
    };
    await run(
      this.claude(),
      ["mcp", "add-json", "--scope", "user", NAME, JSON.stringify({ type: "stdio", ...server })],
      { windowsHide: true },
    );
  }

  async disconnect(): Promise<void> {
    for (const name of [NAME, OLD])
      if (read(this.claudeConfig).mcpServers?.[name]) await this.remove(name);
    // an earlier version connected this one too
    const config = read(this.antigravityConfig);
    if (!config.mcpServers?.[OLD]) return;
    delete config.mcpServers[OLD];
    writeAtomic(this.antigravityConfig, `${JSON.stringify(config, null, 2)}\n`);
  }
}
