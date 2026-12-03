/**
 * Pages for a full card that the user made lower than its content.
 *
 * The card keeps rendering everything; the pager measures what fits and hides
 * the rest, so a card needs no knowledge of heights. Some parts stay on every
 * page (the title, the master brightness …) as long as they leave room for the
 * content; the least important of them gives way first.
 */

import { css, html, nothing, render, type ReactiveController, type ReactiveControllerHost } from "lit";

import { localize } from "./localize";
import type { HomeAssistant } from "./types";

export interface PagerOptions {
  /** The card and, in it, the wrapper of its content. */
  card: string;
  body: string;
  /** The parts that are spread over the pages. */
  items: string;
  /** Parts on every page; the first in the list gives way first. Others never do. */
  pinned?: string[];
  /** Items that belong with the one after them. */
  heading?: string;
  /** A part that moves into the bar, so that every page has it. */
  action?: { part: string; render: () => unknown };
}

/** Lines (heights in order) on pages of `room`; a heading never ends a page. */
export function paginate(
  count: number,
  fits: (first: number, last: number) => boolean,
  heading: (index: number) => boolean = () => false,
): Array<[number, number]> {
  const pages: Array<[number, number]> = [];
  let first = 0;
  while (first < count) {
    let last = first;
    while (last + 1 < count && fits(first, last + 1)) last++;
    while (last > first && last + 1 < count && heading(last)) last--;
    pages.push([first, last]);
    first = last + 1;
  }
  return pages;
}

const BAR = 30;
const SWIPE = 40;

type PagerHost = ReactiveControllerHost & HTMLElement & { hass?: HomeAssistant };

export class Pager implements ReactiveController {
  private page = 0;
  private pages: Array<[number, number]> = [];
  private unpinned: string[] = [];
  private signature = "";
  private key = "";
  private observer?: ResizeObserver;
  private from?: { x: number; y: number; id: number };
  private swallow = 0;

  constructor(
    private readonly host: PagerHost,
    private readonly options: PagerOptions,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(this.host);
    // Moved to another place, the card may have another height.
    this.host.requestUpdate();
  }

  hostDisconnected(): void {
    this.observer?.disconnect();
    this.observer = undefined;
  }

  hostUpdated(): void {
    this.layout();
  }

  /** Another view of the card starts on its first page. */
  show(key: string): void {
    if (key === this.key) return;
    this.key = key;
    this.page = 0;
    this.signature = "";
  }

  private query<T extends HTMLElement = HTMLElement>(selector: string): T[] {
    return [...((this.host as unknown as { renderRoot?: ParentNode }).renderRoot?.querySelectorAll<T>(selector) ?? [])];
  }

  private action(): HTMLElement[] {
    return this.options.action ? this.query(`${this.options.card} ${this.options.action.part}`) : [];
  }

  private layout(): void {
    const [card] = this.query(this.options.card);
    const [body] = this.query(`${this.options.card} ${this.options.body}`);
    if (!card || !body) {
      this.host.removeAttribute("paged");
      return;
    }
    for (const element of this.query("[paged-out]")) element.removeAttribute("paged-out");
    // A card on pages may be styled tighter: measure it as it is without.
    this.host.removeAttribute("paged");
    const minHeight = card.style.minHeight;
    card.style.minHeight = "";
    const style = getComputedStyle(card);
    const frame =
      Number.parseFloat(style.paddingTop) +
      Number.parseFloat(style.paddingBottom) +
      Number.parseFloat(style.borderTopWidth) +
      Number.parseFloat(style.borderBottomWidth);
    const height = this.host.offsetHeight;
    const natural = body.offsetHeight;
    if (!this.options.items || height <= 0 || height >= natural + frame - 1) {
      card.style.minHeight = minHeight;
      this.signature = "";
      this.pages = [];
      this.bar(card);
      return;
    }
    this.host.setAttribute("paged", "");
    // The bar takes part of the card's own padding.
    const room = height - frame - BAR + Number.parseFloat(style.paddingBottom) / 2;
    this.host.style.setProperty("--pager-room", `${room}px`);
    if (body.offsetHeight <= height - frame) {
      // Tighter, everything fits: no pages after all.
      this.signature = "";
      this.pages = [];
      this.bar(card);
      return;
    }
    for (const part of this.action()) part.toggleAttribute("paged-out", true);
    const signature = [height, this.host.offsetWidth, natural, ...this.query(this.options.items).map((item) => item.offsetHeight)].join();
    if (signature !== this.signature) {
      this.signature = signature;
      this.measure(body, room);
    }
    this.page = Math.min(this.page, Math.max(0, this.pages.length - 1));
    this.apply(this.lines());
    this.bar(card);
  }

  /** Items in document order; those side by side form one line. */
  private lines(): HTMLElement[][] {
    const selector = [this.options.items, ...this.unpinned].join(", ");
    const lines: HTMLElement[][] = [];
    let top: number | undefined;
    for (const element of this.query(selector)) {
      const y = element.getBoundingClientRect().top;
      if (lines.length && top !== undefined && Math.abs(y - top) < 2) lines[lines.length - 1].push(element);
      else lines.push([element]);
      top = y;
    }
    return lines;
  }

  private measure(body: HTMLElement, room: number): void {
    const pinned = [...(this.options.pinned ?? [])];
    this.unpinned = [];
    let lines = this.lines();
    const show = (first: number, last: number): boolean => {
      lines.forEach((line, index) => {
        for (const element of line) element.toggleAttribute("paged-out", index < first || index > last);
      });
      return body.offsetHeight <= room;
    };
    const reset = () => lines.flat().forEach((element) => element.removeAttribute("paged-out"));
    const { heading } = this.options;
    let best: { pages: Array<[number, number]>; unpinned: string[] } | undefined;
    // As few pages as possible; of those, with the most on every page.
    for (;;) {
      const all = lines.length ? lines.every((_line, index) => show(index, index)) : body.offsetHeight <= room;
      if (all || !pinned.length) {
        const pages = paginate(lines.length, show, (index) => Boolean(heading && lines[index][0].matches(heading)));
        if (!best || pages.length < best.pages.length) best = { pages, unpinned: [...this.unpinned] };
      }
      reset();
      if (!pinned.length) break;
      this.unpinned.push(pinned.shift()!);
      lines = this.lines();
    }
    this.pages = best!.pages;
    this.unpinned = best!.unpinned;
  }

  private apply(lines: HTMLElement[][]): void {
    const [first, last] = this.pages[this.page] ?? [0, lines.length - 1];
    lines.forEach((line, index) => {
      for (const element of line) element.toggleAttribute("paged-out", index < first || index > last);
    });
  }

  private go(page: number): void {
    const next = Math.min(this.pages.length - 1, Math.max(0, page));
    if (next === this.page) return;
    this.page = next;
    this.layout();
  }

  private bar(card: HTMLElement): void {
    const bar = card.querySelector<HTMLElement>(":scope > .pager");
    if (!bar) return;
    const count = this.pages.length;
    const action = count && this.action().length ? this.options.action!.render() : nothing;
    const t = (key: "page_previous" | "page_next") => localize(this.host.hass, key);
    const arrow = (step: 1 | -1) => html`<button
      class="pager-arrow"
      aria-label=${t(step > 0 ? "page_next" : "page_previous")}
      ?disabled=${step > 0 ? this.page >= count - 1 : this.page <= 0}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        this.go(this.page + step);
      }}
    >
      <ha-icon icon=${step > 0 ? "mdi:chevron-right" : "mdi:chevron-left"}></ha-icon>
    </button>`;
    render(
      count < 2
        ? action === nothing
          ? nothing
          : html`<div class="pager-nav"></div><div class="pager-action">${action}</div>`
        : html`<div class="pager-nav">${arrow(-1)}
            <div class="pager-dots">
              ${Array.from(
                { length: count },
                (_, index) => html`<button
                  class="pager-dot"
                  aria-label=${localize(this.host.hass, "page_of", { page: index + 1, count })}
                  aria-current=${index === this.page ? "page" : nothing}
                  @click=${(ev: Event) => {
                    ev.stopPropagation();
                    this.go(index);
                  }}
                ></button>`,
              )}
            </div>
            ${arrow(1)}</div>
            <div class="pager-action">${action}</div>`,
      bar,
    );
  }

  /** The place of the bar; goes last in the card. */
  template() {
    return html`<div class="pager"></div>`;
  }

  // --- Swipe ---------------------------------------------------------------------

  /** For the card's `@pointerdown`. A slider or a colour circle keeps its own drag. */
  pointerdown = (ev: PointerEvent): void => {
    this.from = undefined;
    if (this.pages.length < 2) return;
    const own = ev
      .composedPath()
      .some((node) => node instanceof Element && node.matches("input, [role=slider], [popover], .menu, .slider"));
    if (!own) this.from = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
  };

  pointerup = (ev: PointerEvent): void => {
    const { from } = this;
    this.from = undefined;
    if (!from || from.id !== ev.pointerId) return;
    const dx = ev.clientX - from.x;
    const dy = ev.clientY - from.y;
    if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    this.swallow = ev.timeStamp;
    this.go(this.page + (dx < 0 ? 1 : -1));
  };

  /** For the card's click, in the capture phase: a swipe presses nothing. */
  click = {
    capture: true,
    handleEvent: (ev: Event): void => {
      if (this.swallow && ev.timeStamp - this.swallow < 300) ev.stopPropagation();
      this.swallow = 0;
    },
  };
}

export const pagerStyles = css`
  [paged-out] {
    display: none !important;
  }
  :host([paged]) ha-card {
    position: relative;
    touch-action: pan-y;
  }
  /* The margins of the first and the last part count as height. */
  :host([paged]) .full-body,
  :host([paged]) .lm-body {
    display: flow-root;
  }
  :host(:not([paged])) .pager {
    display: none;
  }
  .pager {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 4px;
    height: 32px;
    display: grid;
    /* The pages in the middle, or beside a wide action. */
    grid-template-columns: minmax(0, 1fr) minmax(0, auto) minmax(max-content, 1fr);
    align-items: center;
  }
  .pager-nav {
    grid-column: 2;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .pager-action {
    grid-column: 3;
    justify-self: end;
    padding-right: 12px;
  }
  .pager-action:empty {
    padding: 0;
  }
  .pager-dots {
    min-width: 0;
    display: flex;
    align-items: center;
  }
  .pager-arrow,
  .pager-dot {
    all: unset;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    color: var(--secondary-text-color);
  }
  .pager-arrow {
    flex: none;
    width: 44px;
    height: 32px;
    border-radius: 8px;
    --mdc-icon-size: 22px;
  }
  .pager-arrow:disabled {
    opacity: 0.3;
    cursor: default;
  }
  .pager-dot {
    flex: 0 1 20px;
    min-width: 9px;
    height: 32px;
  }
  .pager-dot::before {
    content: "";
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.4;
  }
  .pager-dot[aria-current]::before {
    width: 8px;
    height: 8px;
    opacity: 1;
    background: var(--primary-text-color);
  }
  .pager-arrow:focus-visible,
  .pager-dot:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
    border-radius: 8px;
  }
`;
