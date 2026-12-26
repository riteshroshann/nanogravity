// runs while building: every clip of every animal, drawn as one tall picture with a frame per row
import { CLIPS, film, LOOKS, type Pose, type Species, WIDTH } from "./art";
import { png } from "./png";

export type Sheets = Record<Species, Record<Pose, string>>;

export function sheets(): Sheets {
  const each = <K extends string, V>(from: Record<K, unknown>, make: (key: K) => V) =>
    Object.fromEntries((Object.keys(from) as K[]).map((key) => [key, make(key)])) as Record<K, V>;
  return each(LOOKS, (species) =>
    each(CLIPS, (pose) => png(film(species, pose), WIDTH).toString("base64")),
  );
}
