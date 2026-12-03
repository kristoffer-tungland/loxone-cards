/**
 * Helpers for Home Assistant's sections grid.
 *
 * In a sections view every built-in card ends on a grid line: n rows of
 * `--row-height` (56 px) with `--row-gap` (8 px) between them. Home Assistant
 * sets `layout = "grid"` on cards placed there.
 */

/** Height of `rows` grid rows. */
export function gridHeight(rows: number, rowHeight = 56, rowGap = 8): number {
  return rows * (rowHeight + rowGap) - rowGap;
}

/** Fewest whole rows that hold `height` pixels. */
export function rowsFor(height: number, rowHeight = 56, rowGap = 8): number {
  return Math.max(1, Math.ceil((height + rowGap) / (rowHeight + rowGap)));
}

/**
 * Give `card` the min-height of the next whole grid row, measured from
 * `body` (its content, whose size does not depend on that min-height).
 * Outside a sections view the min-height is removed.
 */
export function snapToGrid(host: HTMLElement, card: HTMLElement, body: HTMLElement, layout?: string): void {
  // A card on pages has the height the user gave it.
  if (layout !== "grid" || host.hasAttribute("paged") || host.hasAttribute("fixed-height")) {
    card.style.minHeight = "";
    return;
  }
  const vars = getComputedStyle(host);
  const rowHeight = Number.parseFloat(vars.getPropertyValue("--row-height")) || 56;
  const rowGap = Number.parseFloat(vars.getPropertyValue("--row-gap")) || 8;
  const style = getComputedStyle(card);
  const frame =
    Number.parseFloat(style.paddingTop) +
    Number.parseFloat(style.paddingBottom) +
    Number.parseFloat(style.borderTopWidth) +
    Number.parseFloat(style.borderBottomWidth);
  const height = `${gridHeight(rowsFor(body.offsetHeight + frame, rowHeight, rowGap), rowHeight, rowGap)}px`;
  if (card.style.minHeight !== height) card.style.minHeight = height;
}

/** Keeps a card snapped to the grid while its content changes size. */
export class GridSnapper {
  private observer?: ResizeObserver;
  private body?: HTMLElement;

  constructor(private readonly host: HTMLElement & { layout?: string }) {}

  /** Call from `updated()` with the card and its content wrapper. */
  update(card: HTMLElement | null | undefined, body: HTMLElement | null | undefined): void {
    if (!card || !body) return;
    if (body !== this.body) {
      this.observer?.disconnect();
      this.observer = new ResizeObserver(() => snapToGrid(this.host, card, body, this.host.layout));
      this.observer.observe(body);
      this.body = body;
    }
    snapToGrid(this.host, card, body, this.host.layout);
  }

  disconnect(): void {
    this.observer?.disconnect();
    this.observer = undefined;
    this.body = undefined;
  }
}
