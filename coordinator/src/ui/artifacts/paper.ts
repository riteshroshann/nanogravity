import DOMPurify from "dompurify";
import { render } from "../markdown";

const escaped = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** links work again, and nothing is fetched from anywhere when the copy is opened */
function settled(page: Document): Document {
  for (const link of page.querySelectorAll("a")) {
    const to = link.dataset.href ?? "";
    link.removeAttribute("data-href");
    if (/^https?:\/\//.test(to)) link.href = to;
    else link.removeAttribute("href");
  }
  for (const node of page.querySelectorAll("[src], [srcset], [background], [poster]")) {
    for (const name of ["srcset", "background", "poster"]) node.removeAttribute(name);
    if (!node.getAttribute("src")?.startsWith("data:")) node.removeAttribute("src");
  }
  const local = (css: string) =>
    css.replace(/@import[^;]*;?/gi, "").replace(/url\((?!\s*["']?(?:data:|#))[^)]*\)/gi, "none");
  for (const style of page.querySelectorAll("style")) style.textContent = local(style.textContent);
  for (const node of page.querySelectorAll("[style]"))
    node.setAttribute("style", local(node.getAttribute("style") ?? ""));
  return page;
}

/** a document as a page of its own, clean and complete, for a PDF or for Word */
export function paper(
  kind: "pdf" | "doc",
  title: string,
  content: string,
  picture?: (src: string) => string | null,
): string {
  const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
  if (/\.html?$/i.test(title)) {
    const page = settled(
      parse(DOMPurify.sanitize(content, { WHOLE_DOCUMENT: true, FORBID_TAGS: ["form"] })),
    );
    if (!page.body.textContent?.trim() && !page.body.querySelector("svg, img"))
      throw new Error("This page is drawn by its scripts, which don't run here.");
    return page.documentElement.innerHTML;
  }
  const prose = !/\.[a-z\d]+$/i.test(title) || /\.(?:mdx?|markdown)$/i.test(title);
  const page = settled(
    parse(
      prose
        ? render(content, true, picture)
        : `<h2>${escaped(title)}</h2><pre>${escaped(content)}</pre>`,
    ),
  );
  // Word can't lay out what KaTeX draws, so it gets the formula as it was written
  if (kind === "doc") {
    // Word goes by the old attributes where it and a style disagree
    for (const table of page.querySelectorAll("table"))
      for (const [name, value] of Object.entries({
        border: 1,
        cellspacing: 0,
        cellpadding: 6,
        width: "100%",
      }))
        table.setAttribute(name, String(value));
    for (const box of page.querySelectorAll("input"))
      box.replaceWith(box.hasAttribute("checked") ? "\u2611 " : "\u2610 ");
    for (const math of page.querySelectorAll("[role=math]"))
      math.replaceWith(math.getAttribute("aria-label") ?? "");
  }
  return page.body.innerHTML;
}
