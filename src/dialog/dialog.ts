/**
 * The dialog of all cards, which looks and works as Home Assistant's own
 * (`ha-adaptive-dialog`): a header with the name, a sheet from the bottom on
 * small screens, closed with a swipe down.
 */

import { css, html, nothing, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from "lit";

import type { ActivityLog } from "../activity-log/log";
import { localize } from "../localize";
import type { HomeAssistant } from "../types";
import { SwipeDown } from "./swipe";

export type DialogHost = ReactiveControllerHost & HTMLElement & { hass?: HomeAssistant };

/** Where Home Assistant's own dialogs are sheets from the bottom (`ha-adaptive-dialog`). */
const SHEET = "(max-width: 870px), (max-height: 500px)";

/** Holds the page behind still while a dialog is open; returns what lets it go. */
function lockPage(): () => void {
  const root = document.documentElement;
  const { style } = root;
  const before = [style.overflow, style.overscrollBehavior, style.scrollbarGutter];
  // Without its scrollbar the page would become wider.
  if (window.innerWidth > root.clientWidth) style.scrollbarGutter = "stable";
  style.overflow = "hidden";
  style.overscrollBehavior = "none";
  return () => {
    [style.overflow, style.overscrollBehavior, style.scrollbarGutter] = before;
  };
}

export interface DialogContent {
  title: string;
  /** In place of the close button: back to the dialog's first page. */
  back?: () => void;
  /** Going back drops what was changed: a cross. */
  cancel?: boolean;
  /** At the end of the header, of `dialogButton`. */
  actions?: unknown;
  body: unknown;
}

/** A page that a full card shows inside a dialog, whose header is its bar. */
export interface DialogPage {
  /** Without one the dialog keeps the name of the card. */
  title?: string;
  back: () => void;
  /** Going back drops what was changed: a cross in place of the arrow. */
  cancel?: boolean;
  /** Of what the page is about: the buttons in the header. */
  log?: ActivityLog;
  entity?: string;
  /** Its own buttons there, of `dialogButton`. */
  actions?: unknown;
}

/** A card with pages; none while it shows its first. */
export interface PagedCard {
  dialogPage?(): DialogPage | undefined;
}

/** Tells the dialog around the card, if any, that `dialogPage()` is another. */
export function dialogPageChanged(card: HTMLElement): void {
  card.dispatchEvent(new CustomEvent("loxone-dialog-page", { bubbles: true, composed: true }));
}

export class Dialog implements ReactiveController {
  private opening = false;
  private closing = false;
  private unlockPage?: () => void;
  private swipe = new SwipeDown(
    () => (window.matchMedia(SHEET).matches && !this.closing ? this.element : null),
    () => this.close(),
  );

  constructor(
    private readonly host: DialogHost,
    /** Its class, for a card with several. */
    private readonly name: string,
    private readonly onClosed: () => void,
  ) {
    host.addController(this);
  }

  /** Once the host has rendered it. */
  open(): void {
    this.opening = true;
    this.host.requestUpdate();
  }

  hostUpdated(): void {
    const { element } = this;
    if (!this.opening || !element) return;
    this.opening = false;
    if (element.open) return;
    element.style.transform = "";
    element.showModal();
    this.unlockPage ??= lockPage();
    this.animate(element, false);
  }

  hostDisconnected(): void {
    this.opening = false;
    this.closeNow();
  }

  /** For a new page in it: the button that was pressed is gone. */
  focus(): void {
    this.element?.querySelector<HTMLElement>(".lx-dialog-page")?.focus({ preventScroll: true });
  }

  private get element(): HTMLDialogElement | null | undefined {
    return this.host.shadowRoot?.querySelector<HTMLDialogElement>(`dialog.${this.name}`);
  }

  /** A sheet slides, a dialog fades and grows a little, as Home Assistant's own. */
  private animate(dialog: HTMLElement, out: boolean): Animation | undefined {
    if (!dialog.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const sheet = window.matchMedia(SHEET).matches;
    const options: KeyframeAnimationOptions = {
      duration: sheet ? 300 : 200,
      easing: "ease",
      direction: out ? "reverse" : "normal",
      fill: out ? "forwards" : "none",
    };
    const shown = dialog.style.transform || "none";
    const frames = sheet
      ? [{ transform: "translateY(100%)" }, { transform: shown }]
      : [{ transform: "scale(0.8)", opacity: 0 }, { transform: "none", opacity: 1 }];
    dialog.animate([{ opacity: 0 }, { opacity: 1 }], { ...options, pseudoElement: "::backdrop" });
    return dialog.animate(frames, options);
  }

  close = (): void => {
    const { element: dialog } = this;
    if (!dialog?.open || this.closing) return;
    this.closing = true;
    const animation = this.animate(dialog, true);
    if (!animation) return this.closeNow();
    animation.finished.then(
      () => this.closeNow(),
      () => this.closeNow(),
    );
  };

  /** At once, also when it is on its way out. */
  closeNow = (): void => {
    this.swipe.stop();
    this.closing = false;
    this.release();
    const { element: dialog } = this;
    if (!dialog) return;
    dialog.close();
    for (const animation of dialog.getAnimations?.({ subtree: true }) ?? []) {
      const { target } = animation.effect as KeyframeEffect;
      if (target === dialog) animation.cancel();
    }
    dialog.style.transform = "";
  };

  private release(): void {
    this.unlockPage?.();
    this.unlockPage = undefined;
  }

  private closed(): void {
    this.release();
    this.onClosed();
  }

  /** Beside the `ha-card`, whose taps and pages are not the dialog's. */
  template({ title, back, cancel, actions, body }: DialogContent): TemplateResult {
    const { hass } = this.host;
    return html`<dialog
      class="lx-dialog ${this.name}"
      aria-label=${title}
      @close=${(ev: Event) => {
        // Not a dialog inside this one.
        if (ev.target === ev.currentTarget) this.closed();
      }}
      @cancel=${(ev: Event) => {
        if (ev.target !== ev.currentTarget) return;
        ev.preventDefault();
        this.close();
      }}
      @hass-more-info=${this.closeNow}
      @touchstart=${{ handleEvent: this.swipe.start, passive: true }}
      @touchmove=${{ handleEvent: this.swipe.move, passive: false }}
      @touchend=${this.swipe.end}
      @touchcancel=${this.swipe.cancel}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        // The content covers the dialog, so this is the backdrop.
        if (ev.target === ev.currentTarget) this.close();
      }}
    >
      <div class="lx-dialog-page" tabindex="-1" autofocus>
        <div class="lx-dialog-handle" aria-hidden="true"></div>
        <div class="lx-dialog-head">
          ${back
            ? dialogButton(cancel ? "mdi:close" : "mdi:chevron-left", localize(hass, cancel ? "le_cancel" : "lc_back"), back)
            : dialogButton("mdi:close", localize(hass, "al_close"), this.close)}
          <div class="lx-dialog-title">${title}</div>
          ${actions ?? nothing}
        </div>
        ${body}
      </div>
    </dialog>`;
  }
}

/** A round button of the header. With `on` it switches something, such as deleting. */
export function dialogButton(icon: string, label: string, press: () => void, on?: boolean): TemplateResult {
  return html`<button class="lx-dialog-button" aria-pressed=${on === undefined ? nothing : on ? "true" : "false"} aria-label=${label} title=${label} @click=${press}>
    <ha-icon icon=${icon}></ha-icon>
  </button>`;
}

/** Sizes and colours are those of Home Assistant's `ha-dialog` and `ha-bottom-sheet`. */
export const dialogStyles = css`
  dialog.lx-dialog {
    box-sizing: border-box;
    width: min(580px, 95vw);
    max-width: none;
    max-height: calc(100dvh - 80px);
    padding: 0;
    overflow: hidden;
    border: none;
    border-radius: var(--ha-dialog-border-radius, var(--ha-border-radius-3xl, 28px));
    --lx-dialog-surface: var(--ha-dialog-surface-background, var(--card-background-color, #fff));
    background: var(--lx-dialog-surface);
    color: var(--primary-text-color);
    text-align: left;
    cursor: default;
  }
  dialog.lx-dialog[open] {
    display: flex;
  }
  dialog.lx-dialog::backdrop {
    background: var(--mdc-dialog-scrim-color, rgba(0, 0, 0, 0.5));
  }
  .lx-dialog-page {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    outline: none;
  }
  .lx-dialog-handle {
    display: none;
  }
  .lx-dialog-head {
    flex: none;
    display: flex;
    align-items: center;
    height: 68px;
    padding: 0 8px;
    box-sizing: border-box;
  }
  .lx-dialog-title {
    flex: 1;
    min-width: 0;
    padding: 0 4px;
    font-size: var(--ha-font-size-xl, 20px);
    font-weight: var(--ha-font-weight-medium, 500);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .lx-dialog-button {
    all: unset;
    touch-action: manipulation;
    box-sizing: border-box;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    cursor: pointer;
    --mdc-icon-size: 24px;
    -webkit-tap-highlight-color: transparent;
  }
  .lx-dialog-button[aria-pressed="true"] {
    color: var(--error-color, #db4437);
    background: color-mix(in srgb, currentColor 14%, transparent);
  }
  .lx-dialog-button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }
  .lx-dialog-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* What a page shows, as its first line. */
  .lx-dialog-heading {
    margin-bottom: 8px;
    font-size: var(--ha-font-size-xl, 20px);
    font-weight: var(--ha-font-weight-medium, 500);
  }
  .lx-dialog-body[hidden] {
    display: none;
  }
  /* A page that takes all there is, such as a calendar. */
  .lx-dialog-body > [fills-dialog] {
    display: block;
    height: min(960px, calc(100dvh - 148px));
  }
  dialog.lx-dialog:has(> .lx-dialog-page > .lx-dialog-body > [fills-dialog]) {
    width: min(1000px, 95vw);
  }
  @media (max-width: 870px), (max-height: 500px) {
    .lx-dialog-body > [fills-dialog] {
      height: 100%;
    }
    dialog.lx-dialog,
    dialog.lx-dialog:has(> .lx-dialog-page > .lx-dialog-body > [fills-dialog]) {
      width: 100vw;
      height: calc(100dvh - max(env(safe-area-inset-top), 48px));
      max-height: none;
      margin: auto 0 0;
      border-radius: var(--ha-dialog-border-radius, var(--ha-border-radius-2xl, 24px))
        var(--ha-dialog-border-radius, var(--ha-border-radius-2xl, 24px)) 0 0;
    }
    .lx-dialog-handle {
      display: block;
      position: absolute;
      top: 6px;
      left: calc(50% - 20px);
      width: 40px;
      height: 4px;
      border-radius: 4px;
      background: var(--ha-bottom-sheet-handle-color, var(--divider-color));
    }
    .lx-dialog-body {
      padding-bottom: env(safe-area-inset-bottom);
    }
  }
  @media (max-width: 449px) {
    .lx-dialog-head {
      padding: 0 4px;
    }
  }
`;
