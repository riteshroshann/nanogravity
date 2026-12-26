import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { writeAtomic } from "../engine/store";

const run = promisify(execFile);
const NAME = "artifacts";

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
  }

  /** kept outside the extension, whose folder changes with every version */
  private get program(): string {
    return path.join(this.root, "bin", "mcp.js");
  }

  get connected(): boolean {
    try {
      return Boolean(read(this.claudeConfig).mcpServers?.[NAME]);
    } catch {
      return false;
    }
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
    await run(this.claude(), ["mcp", "remove", "--scope", "user", NAME], { windowsHide: true });
    // an earlier version connected this one too
    const config = read(this.antigravityConfig);
    if (!config.mcpServers?.[NAME]) return;
    delete config.mcpServers[NAME];
    writeAtomic(this.antigravityConfig, `${JSON.stringify(config, null, 2)}\n`);
  }
}
