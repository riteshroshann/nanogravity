/** how much of the waiting text to show next: quicker when behind, never mid-word */
export function advance(text: string, shown: number, finished: boolean): number {
  const behind = text.length - shown;
  if (behind <= 0) return text.length;
  const target = shown + Math.max(4, Math.ceil(behind * (finished ? 0.35 : 0.16)));
  const space = target < text.length ? text.slice(target).search(/\s/) : -1;
  if (space >= 0) return target + space;
  // a word still being written waits, unless it is very long
  if (finished || behind > 60) return text.length;
  return Math.max(shown, text.search(/\s\S*$/));
}

/** closes marks that are still open, so half-written bold or links never show as symbols */
export function mend(text: string): string {
  if ((text.match(/^[ \t]*(```|~~~)/gm)?.length ?? 0) % 2) return text;
  const at = text.lastIndexOf("\n") + 1;
  let line = text.slice(at).replace(/!?\[([^\]]*)(\]\([^)]*|\])?$/, "$1");
  if ((line.match(/`/g)?.length ?? 0) % 2) line += line.endsWith("`") ? "" : "`";
  const plain = line.replace(/`[^`]*`/g, "");
  if ((plain.match(/\*\*/g)?.length ?? 0) % 2)
    line = /\*\*\s*$/.test(line) ? line.replace(/\*\*\s*$/, "") : `${line.trimEnd()}**`;
  if (line.endsWith("`") && (line.match(/`/g)?.length ?? 0) % 2) line = line.slice(0, -1);
  return text.slice(0, at) + line;
}
