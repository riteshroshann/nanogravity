import { expect, test } from "bun:test";
import { ZOOM_SNIPPET } from "../theme/zoom";

// a syntax error here stops Goose from starting, so at least make sure it parses
test("the zoom snippet is valid javascript", () => {
  expect(() => new Function("require", ZOOM_SNIPPET)).not.toThrow();
});

test("the zoom snippet registers its handlers", () => {
  const seen: string[] = [];
  const contents = { on: (name: string) => seen.push(name), setZoomLevel: () => {} };
  const app = {
    getPath: () => ".",
    on: (name: string, handler: (event: unknown, contents: unknown) => void) => {
      seen.push(name);
      handler({}, contents);
    },
  };
  const fakeRequire = (name: string) => (name === "electron" ? { app } : require(`node:${name}`));
  new Function("require", ZOOM_SNIPPET)(fakeRequire);
  expect(seen).toEqual(["web-contents-created", "did-finish-load", "before-input-event", "zoom-changed"]);
});
