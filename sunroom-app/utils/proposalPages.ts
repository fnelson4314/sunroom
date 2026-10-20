/**
 * Lay the proposal's first page out so it never spills a sliver onto page 2.
 *
 * The financing section always starts its own page, so a summary a few lines
 * too long used to put just the disclaimer on page 2 and leave the rest of it
 * blank (user, 2026-10-11, a 13-item quote). Run in the print window before
 * printing; the HTML fixes the body at 210mm wide, so what is measured here is
 * what the printer lays out.
 *
 *   fits             nothing changes
 *   a little long    page 1 is zoomed down to fit, never below MIN_SCALE
 *   longer than that the line items continue on a new page, opening with the
 *                    same top margin and the column headings again
 */

// A4 is 297mm, at the 96 CSS px per inch every browser prints at.
const PAGE_H = (297 / 25.4) * 96;
// The body's top padding, used as the bottom margin too. Keep in step with
// `body { padding }` and `.page-cont { height }` in quote.tsx's template.
const MARGIN = 28;
// 12.5px body text at 0.85 is about 8pt on paper; smaller than that a customer
// has to squint, and splitting reads better.
const MIN_SCALE = 0.85;

export function fitProposalPages(doc: Document): void {
  const page1 = doc.querySelector<HTMLElement>(".page1");
  if (!page1) return;
  const room = PAGE_H - 2 * MARGIN;
  const box = page1.getBoundingClientRect();
  if (box.height <= room) return;

  const scale = room / box.height;
  if (scale >= MIN_SCALE) {
    // Widen first so the zoomed page still spans the full content width; the
    // wider line wraps less, so the result can only come out shorter.
    page1.style.width = `${box.width / scale}px`;
    (page1.style as any).zoom = String(scale);
    return;
  }

  // Split. Screen layout ignores page breaks, so each new page is tracked by
  // where its break element sits on screen: that point is the paper's top edge.
  let pageTop = 0;
  const units = page1.querySelectorAll("tbody tr, .notes-box, .footer");
  units.forEach((unit) => {
    if (unit.getBoundingClientRect().bottom <= pageTop + PAGE_H - MARGIN) return;
    const brk = doc.createElement("div");
    brk.className = "page-cont";
    if (unit.tagName === "TR") {
      const table = unit.closest("table")!;
      const rest = table.cloneNode(false) as HTMLTableElement;
      if (table.tHead) rest.appendChild(table.tHead.cloneNode(true));
      const body = doc.createElement("tbody");
      for (let r: Element | null = unit; r; ) {
        const next: Element | null = r.nextElementSibling;
        body.appendChild(r);
        r = next;
      }
      rest.appendChild(body);
      table.after(brk, rest);
    } else {
      unit.before(brk);
    }
    pageTop = brk.getBoundingClientRect().top;
  });
}
