/** a unified diff, coloured */
export function Diff({ text }: { text: string }) {
  const rows = text.split("\n");
  if (rows.at(-1) === "") rows.pop();
  return (
    <pre class="diff">
      {rows.map((row, i) => (
        <span
          key={i}
          class={
            row.startsWith("+")
              ? "added"
              : row.startsWith("-")
                ? "removed"
                : row.startsWith("@@")
                  ? "hunk"
                  : ""
          }
        >
          {row || " "}
        </span>
      ))}
    </pre>
  );
}
