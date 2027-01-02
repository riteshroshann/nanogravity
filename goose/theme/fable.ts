// Goose 1.58.1 picks how to ask Claude to think from a built-in list of model names. Fable 5.2 is
// not on it, so Goose sends the old thinking format and the API answers 400. Fable 5.1 is on it;
// renaming that entry in place trades 5.1 for 5.2. Same length, so nothing else in the binary moves.
const listed = (minor: 1 | 2) => `claude-opus-5claude-fable-5.${minor}claude-haiku-5.5`;

// returns whether the binary changed
export function supportFable52(cli: Buffer, on: boolean): boolean {
  if (on && cli.includes("claude-fable-5.2")) return false; // already swapped, or a newer Goose knows 5.2
  const at = cli.indexOf(listed(on ? 1 : 2));
  if (at < 0) return false;
  cli.write(listed(on ? 2 : 1), at);
  return true;
}
