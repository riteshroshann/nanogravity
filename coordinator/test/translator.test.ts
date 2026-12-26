import { expect, test } from "bun:test";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { modelLabel, type SessionEvent, Translator } from "../src/engine/session";

function run(messages: unknown[]): SessionEvent[] {
  const events: SessionEvent[] = [];
  const translator = new Translator((event) => events.push(event));
  for (const message of messages) translator.accept(message as SDKMessage);
  return events;
}

const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 };
const delta = (text: string) => ({
  type: "stream_event",
  event: { type: "content_block_delta", delta: { type: "text_delta", text } },
});

test("streamed text and the final message share one id", () => {
  const events = run([
    {
      type: "stream_event",
      event: { type: "content_block_start", content_block: { type: "text" } },
    },
    delta("Hel"),
    delta("lo"),
    {
      type: "assistant",
      parent_tool_use_id: null,
      message: { model: "m", usage, content: [{ type: "text", text: "Hello" }] },
    },
  ]);
  const text = events.filter((e) => e.type === "text");
  expect(text.map((e) => e.text)).toEqual(["Hel", "Hello", "Hello"]);
  expect(new Set(text.map((e) => e.id)).size).toBe(1);
  expect(text.at(-1)?.done).toBe(true);
  expect(events.at(-1)).toEqual({ type: "context", used: 115 });
});

test("a limit carries its reset time; subagent chatter is left out", () => {
  const events = run([
    {
      type: "assistant",
      parent_tool_use_id: "x",
      message: { content: [{ type: "text", text: "sub" }] },
    },
    { type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1000 } },
    {
      type: "result",
      subtype: "success",
      is_error: true,
      result: "Limit reached",
      total_cost_usd: 0,
      modelUsage: {},
      user_message_uuids: ["a"],
    },
  ]);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ outcome: "failed", resetsAt: 1_000_000, answered: ["a"] });
});

test("model names read the way people say them", () => {
  expect(modelLabel("claude-opus-5-6", "Opus")).toBe("Opus 5.6");
  expect(modelLabel("claude-haiku-5-5-20260101", "Haiku")).toBe("Haiku 5.5");
  expect(modelLabel(undefined, "Custom")).toBe("Custom");
});
