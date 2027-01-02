/** everything that ships as a bundle: what is built is also what licences are collected for */
export const PROGRAMS = {
  "extension.js": "src/extension/main.ts",
  "memory.js": "src/artifacts/worker.ts",
  "mcp.js": "src/artifacts/mcp.ts",
};
export const PAGES = {
  "ui.js": "src/ui/main.tsx",
  "artifacts.js": "src/ui/artifacts/main.tsx",
  "tracker.js": "src/ui/tracker/main.tsx",
  "picture.js": "src/ui/picture/main.ts",
};
/** documents: each is one module, with its parts in a folder of the same name */
export const PAPERS = {
  "pdf.js": "src/ui/pdf/main.ts",
  "word.js": "src/ui/word/main.tsx",
  "excel.js": "src/ui/excel/main.ts",
  "text.js": "src/ui/text/main.ts",
};
export const WHITEBOARD = "src/ui/whiteboard/main.tsx";
