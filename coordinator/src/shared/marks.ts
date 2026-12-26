import {
  Atom,
  AudioLines,
  Bird,
  BookOpen,
  Bot,
  Box,
  Braces,
  Camera,
  ChartSpline,
  Clapperboard,
  Compass,
  Cpu,
  CreditCard,
  Database,
  Dna,
  Infinity as Endless,
  Feather,
  Flame,
  FlaskConical,
  Gamepad2,
  Gem,
  Globe,
  GraduationCap,
  HeartPulse,
  Hexagon,
  Layers,
  Leaf,
  MessageCircle,
  Moon,
  Mountain,
  Orbit,
  PenTool,
  Rocket,
  ShieldCheck,
  ShoppingBag,
  Snowflake,
  Sparkle,
  Terminal,
  Zap,
} from "lucide";
import type { ColorName } from "./types";

/** the shapes of a 24 by 24 line drawing */
export type Shapes = [tag: string, attributes: Record<string, string | number | undefined>][];

interface Mark {
  id: string;
  shapes: Shapes;
  /** a project named with one of these starts out with this mark */
  words: string;
}

const STRANDS: Shapes = [
  ["circle", { cx: 5, cy: 12, r: 2.6 }],
  ["circle", { cx: 19, cy: 5, r: 2.6 }],
  ["circle", { cx: 19, cy: 19, r: 2.6 }],
  ["path", { d: "M7.6 12c4.6 0 4-7 8.8-7" }],
  ["path", { d: "M7.6 12c4.6 0 4 7 8.8 7" }],
];

const mark = (id: string, shapes: unknown, words: string): Mark => ({
  id,
  shapes: shapes as Shapes,
  words,
});

export const MARKS: Mark[] = [
  mark("strands", STRANDS, ""),
  mark("sparkle", Sparkle, "ai magic assistant llm"),
  mark("zap", Zap, "fast speed latency power energy"),
  mark("rocket", Rocket, "launch startup ship release"),
  mark("orbit", Orbit, "space agent swarm system"),
  mark("atom", Atom, "physics quantum science"),
  mark("endless", Endless, "loop infinite ops devops"),
  mark("hexagon", Hexagon, "core hive kernel"),
  mark("box", Box, "package product sandbox container docker"),
  mark("layers", Layers, "stack design layers"),
  mark("terminal", Terminal, "cli shell command script tool"),
  mark("braces", Braces, "api code sdk library json"),
  mark("cpu", Cpu, "hpc gpu chip hardware vision"),
  mark("database", Database, "data database sql bda warehouse"),
  mark("globe", Globe, "web site website portfolio world"),
  mark("bot", Bot, "bot robot chatbot baymax rl"),
  mark("chart", ChartSpline, "analytics stats finance trading maths math model"),
  mark("flask", FlaskConical, "lab labs experiment research chemistry"),
  mark("dna", Dna, "bio biology gene protein"),
  mark("pulse", HeartPulse, "health med medical medcare heart care hospital"),
  mark("shield", ShieldCheck, "security safety auth alignment"),
  mark("card", CreditCard, "pay payment payments billing bank checkout"),
  mark("bag", ShoppingBag, "shop store kiosk commerce hotel"),
  mark("message", MessageCircle, "chat feedback support message"),
  mark("book", BookOpen, "notes docs handbook journal reading"),
  mark("cap", GraduationCap, "semester course college exam fellowship study school"),
  mark("feather", Feather, "writing blog cv resume essay letter"),
  mark("pen", PenTool, "design brand logo art"),
  mark("camera", Camera, "photo camera image"),
  mark("clapper", Clapperboard, "video film movie"),
  mark("audio", AudioLines, "audio voice music sound podcast"),
  mark("gamepad", Gamepad2, "game games play cricket cric sport"),
  mark("compass", Compass, "travel explore guide trip"),
  mark("mountain", Mountain, "goal outdoor hike"),
  mark("snowflake", Snowflake, "snow winter ice"),
  mark("leaf", Leaf, "nature green plant climate"),
  mark("flame", Flame, "fire hot streak"),
  mark("moon", Moon, "night sleep dark"),
  mark("bird", Bird, "bird fly swift"),
  mark("gem", Gem, "ruby premium crystal"),
];

export const DEFAULT_MARK = "strands";

export const shapesOf = (id: string | undefined): Shapes =>
  MARKS.find((m) => m.id === id)?.shapes ?? STRANDS;

/** a mark that fits the name, or null when nothing in it says */
export function suggestMark(name: string): string | null {
  const said: string[] = name.toLowerCase().match(/[a-z]+/g) ?? [];
  const fits = (word: string) => MARKS.find((m) => m.words.split(" ").includes(word))?.id;
  return said.map(fits).find(Boolean) ?? null;
}

export const HUES: Record<ColorName, string> = {
  clay: "#c0572c",
  amber: "#9c6b06",
  moss: "#3f7f45",
  lagoon: "#0f7d7c",
  sky: "#1f76c2",
  indigo: "#4658d6",
  iris: "#7c4fd0",
  rose: "#c93a78",
  slate: "#586577",
  ink: "#262624",
};

export const COLORS = Object.keys(HUES) as ColorName[];

/** the same drawing as a file, for the parts of the editor that only take files */
export function markSvg(id: string | undefined, color: string): string {
  const body = shapesOf(id)
    .map(([tag, attributes]) => {
      const list = Object.entries(attributes).map(([k, v]) => `${k}="${v}"`);
      return `<${tag} ${list.join(" ")}/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}
