// what a careful eye would catch in a screenshot, measured: clipped words, things on top of each
// other, icons off their line, targets too small to hit, and whatever axe finds
import type { Page } from "playwright-core";

const axe = await Bun.file(new URL(import.meta.resolve("axe-core/axe.min.js"))).text();

export async function looks(page: Page): Promise<string[]> {
  const seen = await page.evaluate(() => {
    const found = new Set<string>();
    const name = (e: Element) => {
      const own = e.getAttribute("class")?.trim().replace(/\s+/g, ".");
      return `${e.tagName.toLowerCase()}${own ? `.${own}` : ""} “${(e.textContent ?? "").trim().slice(0, 24)}”`;
    };
    const shown = (e: Element) => e.checkVisibility({ opacityProperty: true });
    const box = (e: Element) => e.getBoundingClientRect();
    const page = document.getElementById("root")?.getBoundingClientRect();
    if (page?.left !== 0 || page.width !== innerWidth)
      found.add("the page doesn't reach its edges");
    // under a dialog, only the dialog is there to look at
    const root = [...document.querySelectorAll(".veil")].at(-1) ?? document.body;
    for (const e of root.querySelectorAll<HTMLElement>("*")) {
      if (e.closest("svg *, .katex, .excalidraw, .unseen") || !shown(e)) continue;
      const style = getComputedStyle(e);
      const at = box(e);
      const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());

      if (text && Number.parseFloat(style.fontSize) < 12)
        found.add(`too small to read: ${name(e)}`);
      if (text && at.width < 4) found.add(`squeezed to nothing: ${name(e)}`);
      const cuts = style.overflowX === "hidden" && style.textOverflow !== "ellipsis";
      if (text && cuts && e.scrollWidth > e.clientWidth + 1) found.add(`cut off: ${name(e)}`);
      if (style.textOverflow === "ellipsis" && at.width < 28 && e.scrollWidth > e.clientWidth + 1)
        found.add(`clipped to almost nothing: ${name(e)}`);

      if (
        e.matches("button, input:enabled, textarea, [role=button], [role=option], [role=combobox]")
      ) {
        const target = e.closest("label") ?? e;
        const { width, height } = box(target);
        if (width < 24 || height < 24)
          found.add(`hard to hit, ${Math.round(width)}×${Math.round(height)}: ${name(e)}`);
        if (e.closest("[role=dialog]") && (at.left < 0 || at.right > innerWidth + 1))
          found.add(`off the screen: ${name(e)}`);
      }

      if (!style.display.includes("flex") || style.flexDirection !== "row") continue;
      const kids = [...e.children].filter(
        (k) =>
          shown(k) && box(k).width && !/absolute|fixed|sticky/.test(getComputedStyle(k).position),
      );
      for (let i = 1; i < kids.length; i++) {
        const [a, b] = [box(kids[i - 1] as Element), box(kids[i] as Element)];
        const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (across > 1 && down > 1)
          found.add(
            `on top of each other: ${name(kids[i - 1] as Element)} and ${name(kids[i] as Element)}`,
          );
      }
      if (style.alignItems !== "center" || style.flexWrap === "wrap") continue;
      const inside =
        (Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom)) / 2;
      for (const kid of kids) {
        const own = getComputedStyle(kid);
        if (
          own.alignSelf !== "auto" ||
          Number.parseFloat(own.marginTop) ||
          Number.parseFloat(own.marginBottom)
        )
          continue;
        const off = box(kid).top + box(kid).height / 2 - (at.top + at.height / 2 + inside);
        if (Math.abs(off) > 1) found.add(`${off.toFixed(1)} px off its line: ${name(kid)}`);
      }
    }
    return [...found];
  });
  await page.addScriptTag({ content: axe });
  const broken = await page.evaluate(async () => {
    type Axe = {
      run(
        where: Node,
        options: object,
      ): Promise<{
        violations: { id: string; nodes: { html: string; failureSummary?: string }[] }[];
      }>;
    };
    // what floats covers the rest, which has a picture of its own
    const top = [...document.querySelectorAll(".veil, .popover")].at(-1) ?? document;
    const { violations } = await (window as unknown as { axe: Axe }).axe.run(top, {
      // the harness page has no title, language or landmarks of its own; the editor's has
      rules: Object.fromEntries(
        [
          "document-title",
          "html-has-lang",
          "region",
          "landmark-one-main",
          "page-has-heading-one",
        ].map((id) => [id, { enabled: false }]),
      ),
      runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"],
    });
    return violations.map(
      (v) =>
        `axe ${v.id} ×${v.nodes.length}: ${v.nodes[0]?.html.slice(0, 120)} ${v.nodes[0]?.failureSummary?.split("\n")[1]?.trim().slice(0, 160)}`,
    );
  });
  return [...seen, ...broken];
}
