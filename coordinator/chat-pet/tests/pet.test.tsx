import { expect, mock, test } from "claude-code/testing";

const BAND = {
  plugin: "white-wolf",
  component: "AbovePrompt",
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const;

const ANTIGRAVITY = {
  CLAUDE_CODE_ENTRYPOINT: "claude-vscode",
  VSCODE_CODE_CACHE_PATH: "/home/.config/Antigravity IDE/CachedData/1",
};

const sit = async (
  $: Parameters<Parameters<typeof test>[1]>[0],
  on: Parameters<Parameters<typeof test>[1]>[1],
  pet: string,
  env: Record<string, string> = ANTIGRAVITY,
) => {
  mock.clock(on);
  on("env.get", (_, e) => ({ value: { USERPROFILE: "/home", ...env }[e.name] }));
  on("fs.read", () => ({ value: pet }));
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  on("turn.start", (_, e) => ({ turnId: e.turnId }));
  on("tool.call", () => ({ result: {} }));
  await $.session.start({ cwd: "/", surface: "vscode", isInteractive: true });
  const ui = await $.ui.mount({ ...BAND, surface: "vscode" });
  return { ui, alt: async () => (await ui.find({ type: "Svg" }))?.props?.alt };
};

test("it is drawn above the message box and follows the turn", async ($, on) => {
  const { ui, alt } = await sit($, on, "");
  expect(await alt()).toBe("Your companion, a white wolf, resting");
  await $.turn.start({ text: "hi", turnId: "t1" });
  expect(await alt()).toBe("Your companion, a white wolf, thinking along");
  await $.tool.call({ tool: "Bash", command: "ls" });
  expect(await alt()).toBe("Your companion, a white wolf, running");
  await ui.unmount();
});

test("it is who you chose, and does what you asked", async ($, on) => {
  const { ui, alt } = await sit($, on, '{"animal":"corgi","habit":"sleep"}');
  expect(await alt()).toBe("Your companion, a corgi, asleep");
  await $.turn.start({ text: "hi", turnId: "t1" });
  expect(await alt()).toBe("Your companion, a corgi, asleep");
  await ui.unmount();
});

test("nobody is there when you chose nobody", async ($, on) => {
  const { ui, alt } = await sit($, on, '{"animal":"none","habit":"auto"}');
  expect(await alt()).toBe(undefined);
  await ui.unmount();
});

for (const [where, env] of Object.entries({
  "the desktop app": { CLAUDE_CODE_ENTRYPOINT: "claude-desktop" },
  "the desktop app, opened from Antigravity": {
    ...ANTIGRAVITY,
    CLAUDE_CODE_ENTRYPOINT: "claude-desktop",
  },
  "VS Code": {
    ...ANTIGRAVITY,
    VSCODE_CODE_CACHE_PATH: "/home/.config/Code/CachedData/1",
  },
  "an app that says nothing": {},
}))
  test(`it stays out of ${where}`, async ($, on) => {
    const { ui, alt } = await sit($, on, '{"animal":"corgi","habit":"auto"}', env);
    expect(await alt()).toBe(undefined);
    await $.turn.start({ text: "hi", turnId: "t1" });
    expect(await alt()).toBe(undefined);
    await ui.unmount();
  });
