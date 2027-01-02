// Goose ships without zoom. This is appended to its main process: Ctrl with plus, minus or 0,
// and Ctrl with the mouse wheel, zoom every Goose window. Chromium forgets the level on restart,
// so it is kept in a small file beside Goose's own settings.
// It is plain JavaScript text because it runs inside Goose, not here. A syntax error in it stops
// Goose from starting, so test on a copy.
export const ZOOM_SNIPPET = `
;(() => {
  const { app } = require("electron");
  const fs = require("fs");
  const path = require("path");
  const STEP = 0.5, MIN = -3, MAX = 4;
  const file = () => path.join(app.getPath("userData"), "glacier-zoom.json");
  let level = null;
  const saved = () => {
    if (level === null) {
      try { level = Number(JSON.parse(fs.readFileSync(file(), "utf8")).level) || 0; } catch { level = 0; }
    }
    return level;
  };
  app.on("web-contents-created", (_event, contents) => {
    const zoom = (direction) => {
      level = direction === 0 ? 0 : Math.max(MIN, Math.min(MAX, saved() + direction * STEP));
      contents.setZoomLevel(level);
      try { fs.writeFileSync(file(), JSON.stringify({ level })); } catch {}
    };
    contents.on("did-finish-load", () => contents.setZoomLevel(saved()));
    contents.on("before-input-event", (event, input) => {
      if (input.type === "keyUp" || !input.control || input.alt || input.meta) return;
      const direction = { "=": 1, "+": 1, "-": -1, "_": -1, "0": 0 }[input.key];
      if (direction === undefined) return;
      zoom(direction);
      event.preventDefault();
    });
    contents.on("zoom-changed", (_e, way) => zoom(way === "in" ? 1 : -1));
  });
})();
`;
