/**
 * The row layout (one grid row high) at reduced widths.
 *
 * A full-width row is at least 300 px. When the user makes it narrower in the
 * layout menu, the host gets a `row-size` attribute:
 *
 *   m   three quarters to a wide half: tighter, no chevron on the mood button
 *   s   half (6 columns): the text and at most two buttons
 *   xs  a third or less: a small icon button, no controls
 */

import { css, type ReactiveController, type ReactiveControllerHost } from "lit";

export type RowSizeName = "m" | "s" | "xs";

export function rowSize(width: number): RowSizeName | null {
  // Not laid out yet.
  if (width <= 0 || width >= 300) return null;
  return width > 200 ? "m" : width > 142 ? "s" : "xs";
}

/**
 * A tile made narrower than its 6 columns (at least 158 px): `s` has room for
 * two buttons under the texts, `xs` (3 columns on a phone) for the texts only.
 */
export function tileSize(width: number): "s" | "xs" | null {
  if (width <= 0 || width > 118) return null;
  return width > 96 ? "s" : "xs";
}

/** A full-width row on a phone: a slider and a mood button leave little for the name. */
export const isPhoneRow = (width: number): boolean => width >= 300 && width < 380;

/** Sets the host's `row-size`, `tile-size` and `phone-row`, and tells a card whether it is a small button. */
export class RowSize implements ReactiveController {
  private observer?: ResizeObserver;

  constructor(private readonly host: ReactiveControllerHost & HTMLElement) {
    host.addController(this);
  }

  hostConnected(): void {
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(this.host);
  }

  hostDisconnected(): void {
    this.observer?.disconnect();
    this.observer = undefined;
  }

  get isButton(): boolean {
    return this.host.getAttribute("row-size") === "xs";
  }

  private measure(): void {
    const width = this.host.offsetWidth;
    this.set("row-size", rowSize(width));
    this.set("tile-size", tileSize(width));
    this.set("phone-row", isPhoneRow(width) ? "" : null);
  }

  private set(name: string, value: string | null): void {
    if (value === this.host.getAttribute(name)) return;
    if (value === null) this.host.removeAttribute(name);
    else this.host.setAttribute(name, value);
  }
}

const HOLD_MS = 500;

/** Tap and hold; a hold swallows the click that follows it. */
export class TapHold {
  private timer?: number;
  private held = false;

  down(hold: (() => void) | undefined): void {
    this.cancel();
    this.held = false;
    if (!hold) return;
    this.timer = window.setTimeout(() => {
      this.held = true;
      hold();
    }, HOLD_MS);
  }

  /** The finger left or lifted. */
  cancel = (): void => window.clearTimeout(this.timer);

  /** Keeps the browser's own menu away after a hold. */
  contextmenu = (ev: Event): void => {
    if (this.held) ev.preventDefault();
  };

  click(tap: () => void): void {
    this.cancel();
    if (!this.held) tap();
    this.held = false;
  }
}

/** Shared by the cards whose row is icon, text and controls. Goes last in `styles`. */
export const rowSizeStyles = css`
  :host([phone-row]) .row .controls .slider:has(~ .moods) {
    width: 96px;
  }
  :host([phone-row]) .row .controls .slider:has(+ .switch + .moods) {
    width: 80px;
  }
  :host([phone-row]) .row .controls .slider + .switch + .moods {
    width: 40px;
    padding: 0;
    justify-content: center;
  }
  :host([phone-row]) .row .controls .slider + .switch + .moods > ha-icon {
    display: none;
  }
  :host([row-size]) .row {
    gap: 8px;
    padding: 0 8px 0 10px;
  }
  :host([row-size]) .row .text {
    flex: 1 1 0;
  }
  :host([row-size]) .row .controls,
  :host([row-size]) .row .all-buttons {
    --lx-control: 36px;
    gap: 4px;
    flex: none;
  }
  :host([row-size]) .row .all {
    width: 36px;
    height: 36px;
  }
  :host([row-size]) .row .moods {
    width: 36px;
    height: 36px;
    padding: 0;
    justify-content: center;
  }
  :host([row-size]) .row .moods > ha-icon {
    display: none;
  }
  :host([row-size]) .row .controls .slider {
    flex: none;
    width: 64px;
    min-width: 0;
  }
  /* A slider with two neighbours leaves no room for the text: keep the slider
     and the switch, the mood stands in the text. */
  :host([row-size="m"]) .row .slider ~ .switch ~ .moods,
  :host([row-size="m"]) .row .square:nth-child(3) ~ .moods {
    display: none;
  }
  /* Three buttons at most, and then they take the icon's place. */
  :host([row-size="m"]) .row .controls > .square:nth-child(n + 4) {
    display: none;
  }
  :host([row-size="m"]) .row:has(.controls > :nth-child(3)) > .icon,
  :host([row-size="m"]) .row:has(.all-buttons > :nth-child(3)) > .icon {
    display: none;
  }

  /* Half: the text and one control with the icon, or two without it. */
  :host([row-size="s"]) .row .controls,
  :host([row-size="s"]) .row .all-buttons {
    --lx-control: 34px;
  }
  :host([row-size="s"]) .row .all {
    width: 34px;
    height: 34px;
  }
  :host([row-size="s"]) .row .slider:not(:only-child) + .switch ~ *,
  :host([row-size="s"]) .row .slider:has(+ .switch),
  :host([row-size="s"]) .row .switch + .moods,
  :host([row-size="s"]) .row .square + .square ~ .moods,
  :host([row-size="s"]) .row .slider + .moods,
  :host([row-size="s"]) .row .all-buttons > :nth-child(n + 3),
  :host([row-size="s"]) .row .controls > .square:nth-child(n + 3) {
    display: none;
  }
  :host([row-size="s"]) .row .controls .slider {
    width: 60px;
  }
  :host([row-size="s"]) .row:has(.square + .square) > .icon,
  :host([row-size="s"]) .row:has(.square + .moods) > .icon,
  :host([row-size="s"]) .row:has(.all + .all) > .icon,
  :host([row-size="s"]) .row:has(.slider:only-child) > .icon,
  :host([row-size]:not([row-size="xs"])) .row:has(.slider + .moods) > .icon {
    display: none;
  }

  /* A third or less: an icon over one line. */
  :host([row-size="xs"]) .row {
    flex-direction: column;
    justify-content: center;
    gap: 1px;
    padding: 4px 6px;
    text-align: center;
  }
  :host([row-size="xs"]) .row .controls,
  :host([row-size="xs"]) .row .all-buttons {
    display: none;
  }
  :host([row-size="xs"]) .row .icon {
    height: var(--lx-icon);
    display: flex;
    align-items: center;
  }
  :host([row-size="xs"]) .row .text {
    flex: none;
    max-width: 100%;
    font-size: 0.85em;
    line-height: 1.3;
  }
  :host([row-size="xs"]) .row .text > * {
    font-size: inherit;
    font-weight: 500;
    color: var(--primary-text-color);
  }
`;
