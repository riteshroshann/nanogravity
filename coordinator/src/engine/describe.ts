import path from "node:path";

const LIMIT = 4000;

export const clip = (text: string, limit = LIMIT): string =>
  text.length > limit ? `${text.slice(0, limit)}\n… ${text.length - limit} more characters` : text;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const file = (value: unknown): string => path.basename(text(value)) || "a file";

/** one plain line for a tool call */
export function summarize(tool: string, input: Record<string, unknown>): string {
  switch (tool) {
    case "Bash":
    case "PowerShell":
      return text(input.description) || text(input.command).split("\n")[0] || "Run a command";
    case "Read":
      return `Read ${file(input.file_path)}`;
    case "Edit":
    case "MultiEdit":
      return `Edit ${file(input.file_path)}`;
    case "Write":
      return `Write ${file(input.file_path)}`;
    case "NotebookEdit":
      return `Edit ${file(input.notebook_path)}`;
    case "Glob":
      return `Find ${text(input.pattern)}`;
    case "Grep":
      return `Search for ${text(input.pattern)}`;
    case "WebFetch":
      return `Open ${text(input.url)}`;
    case "WebSearch":
      return `Search the web for ${text(input.query)}`;
    case "Agent":
    case "Task":
      return `Agent: ${text(input.description) || "helper"}`;
    case "Skill":
      return `Use the ${text(input.skill)} skill`;
    case "ToolSearch":
      return "Look up a tool";
    case "ExitPlanMode":
      return "Approve this plan";
  }
  const mcp = tool.match(/^mcp__(.+?)__(.+)$/);
  if (mcp) return `${mcp[1]?.replaceAll("_", " ")}: ${mcp[2]?.replaceAll("_", " ")}`;
  return tool;
}

/** the part of the input worth reading before you approve it */
export function detail(tool: string, input: Record<string, unknown>): string {
  if (tool === "ExitPlanMode") return clip(text(input.plan));
  if (typeof input.command === "string") return clip(input.command);
  if (typeof input.old_string === "string") {
    const mark = (sign: string, body: string) =>
      body
        .split("\n")
        .map((line) => `${sign} ${line}`)
        .join("\n");
    return clip(
      `${text(input.file_path)}\n${mark("-", input.old_string)}\n${mark("+", text(input.new_string))}`,
    );
  }
  if (tool === "Write") return clip(`${text(input.file_path)}\n${text(input.content)}`);
  const values = Object.values(input);
  const only = values[0];
  if (values.length === 1 && typeof only === "string") return clip(only);
  return clip(JSON.stringify(input, null, 2));
}
