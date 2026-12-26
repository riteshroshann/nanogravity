import fs from "node:fs";
import path from "node:path";

/** a small fake of one Claude Code transcript under a fake home */
export function history(home: string, session: string, cwd: string) {
  const file = path.join(home, ".claude", "projects", "fake", `${session}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let n = 0;
  const line = (type: "user" | "assistant", message: object, extra: object = {}) => {
    const uuid = `${session}-${++n}`;
    const timestamp = new Date().toISOString();
    return { type, uuid, timestamp, cwd, message, ...extra };
  };
  const write = (...lines: object[]) =>
    fs.appendFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
  const call = (name: string, input: object, detail: object) => {
    const id = `tool-${session}-${n}`;
    return [
      line("assistant", { content: [{ type: "tool_use", id, name, input }] }),
      line(
        "user",
        { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
        { toolUseResult: detail },
      ),
    ];
  };
  return {
    file,
    write,
    ask: (text: string) => line("user", { content: text }),
    reply: (text: string) =>
      line("assistant", {
        model: "claude-test",
        stop_reason: "end_turn",
        content: [{ type: "text", text }],
      }),
    created: (filePath: string, content: string) =>
      call("Write", { file_path: filePath }, { filePath, content, structuredPatch: [] }),
    decide: (question: string, answer: string) =>
      call("AskUserQuestion", {}, { answers: { [question]: answer } }),
  };
}
