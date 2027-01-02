// The two looks, taken from nanogravity: white with ink and grey, and pure black with glacier blue.
// Goose puts these tokens on <html>; everything else is built from the --n-* names in ui/style.css.
type Tokens = Record<string, string>;

const shared: Tokens = {
  "--color-background-ghost": "transparent",
  "--color-border-ghost": "transparent",
};

export const light: Tokens = {
  ...shared,
  "--color-background-primary": "#ffffff",
  "--color-background-secondary": "#f7f7f5",
  "--color-background-tertiary": "#efeeec",
  "--color-background-inverse": "#1d1d1f",
  "--color-background-info": "#6e6e73",
  "--color-background-danger": "#d1453b",
  "--color-background-success": "#4a9e68",
  "--color-background-warning": "#c58a2b",
  "--color-background-disabled": "#efeeec",
  "--color-text-primary": "#1d1d1f",
  "--color-text-secondary": "#6e6e73",
  "--color-text-tertiary": "#86868b",
  "--color-text-inverse": "#ffffff",
  "--color-text-ghost": "#6e6e73",
  "--color-text-info": "#1d1d1f",
  "--color-text-danger": "#c0392f",
  "--color-text-success": "#3b8757",
  "--color-text-warning": "#895503",
  "--color-text-disabled": "#b4b3ae",
  "--color-border-primary": "#ebebe9",
  "--color-border-secondary": "#ebebe9",
  "--color-border-tertiary": "#dddcd8",
  "--color-border-inverse": "#1d1d1f",
  "--color-border-info": "#b4b3ae",
  "--color-border-danger": "#d1453b",
  "--color-border-success": "#4a9e68",
  "--color-border-warning": "#c58a2b",
  "--color-border-disabled": "#ebebe9",
  "--color-ring-primary": "#b4b3ae",
  "--color-ring-secondary": "#dddcd8",
  "--color-ring-inverse": "#ffffff",
  "--color-ring-info": "#86868b",
  "--color-ring-danger": "#d1453b",
  "--color-ring-success": "#4a9e68",
  "--color-ring-warning": "#c58a2b",
  "--shadow-hairline": "0 0 0 1px rgba(0,0,0,.06)",
  "--shadow-sm": "0 1px 2px rgba(0,0,0,.04)",
  "--shadow-md": "0 4px 12px rgba(0,0,0,.08)",
  "--shadow-lg": "0 12px 32px rgba(0,0,0,.12)",
};

export const dark: Tokens = {
  ...shared,
  "--color-background-primary": "#000000",
  "--color-background-secondary": "#0b0b0b",
  "--color-background-tertiary": "#161616",
  "--color-background-inverse": "#4fc3e8",
  "--color-background-info": "#4fc3e8",
  "--color-background-danger": "#ff7a90",
  "--color-background-success": "#9fe3d6",
  "--color-background-warning": "#f2c48d",
  "--color-background-disabled": "#161616",
  "--color-text-primary": "#e6f1f7",
  "--color-text-secondary": "#8fb0c4",
  "--color-text-tertiary": "#6b8799",
  "--color-text-inverse": "#000000",
  "--color-text-ghost": "#8fb0c4",
  "--color-text-info": "#4fc3e8",
  "--color-text-danger": "#ff7a90",
  "--color-text-success": "#9fe3d6",
  "--color-text-warning": "#f2c48d",
  "--color-text-disabled": "#4a6577",
  "--color-border-primary": "#1c1c1c",
  "--color-border-secondary": "#1c1c1c",
  "--color-border-tertiary": "#262626",
  "--color-border-inverse": "#4fc3e8",
  "--color-border-info": "#3d3d3d",
  "--color-border-danger": "#ff7a90",
  "--color-border-success": "#9fe3d6",
  "--color-border-warning": "#f2c48d",
  "--color-border-disabled": "#1c1c1c",
  "--color-ring-primary": "#3d3d3d",
  "--color-ring-secondary": "#262626",
  "--color-ring-inverse": "#000000",
  "--color-ring-info": "#4fc3e8",
  "--color-ring-danger": "#ff7a90",
  "--color-ring-success": "#9fe3d6",
  "--color-ring-warning": "#f2c48d",
  "--shadow-hairline": "0 0 0 1px rgba(255,255,255,.07)",
  "--shadow-sm": "none",
  "--shadow-md": "0 4px 12px rgba(0,0,0,.6)",
  "--shadow-lg": "0 12px 32px rgba(0,0,0,.6)",
};

// Goose's bundle holds each theme as one object literal: name={"--color-background-primary":`…`,…}
export function retheme(bundle: string, name: string, tokens: Tokens): string {
  const start = bundle.indexOf(`${name}={"--color-background-primary"`);
  if (start < 0) throw new Error(`theme ${name} not found; Goose's bundle changed`);
  const end = bundle.indexOf("}", start) + 1;
  const body = Object.entries(tokens).map(([k, v]) => `"${k}":\`${v}\``);
  return `${bundle.slice(0, start)}${name}={${body.join(",")}}${bundle.slice(end)}`;
}
