/**
 * The full card in a dialog: what a tap on a small card (tile, row …) opens in
 * place of Home Assistant's own dialog, which is one button further.
 */

import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";

import { LOG_ICON, type ActivityLog } from "../activity-log/log";
import { localize } from "../localize";
import type { HomeAssistant, LovelaceCardConfig } from "../types";
import { SwipeDown } from "./swipe";

/** What a tap on a small card opens: the full card (default) or Home Assistant's dialog. */
export type Opens = "full" | "more-info";

type DialogHost = ReactiveControllerHost & HTMLElement & { hass?: HomeAssistant };
/** `in-dialog` on the card: the dialog has its name and its log button. */
type FullCardElement = HTMLElement & {
  hass?: HomeAssistant;
  log?: ActivityLog;
  setConfig(config: LovelaceCardConfig): void;
};

/** A closed card stays this long out of sight, so that a change it is about to send is sent. */
const LINGER_MS = 2500;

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

export class FullCard implements ReactiveController {
  private card?: FullCardElement;
  private title = "";
  /** The entity behind Home Assistant's own dialog. */
  private entity?: string;
  private opening = false;
  private closing = false;
  private lingering?: number;
  private unlockPage?: () => void;
  private swipe = new SwipeDown(
    () => (window.matchMedia(SHEET).matches && !this.closing ? this.dialog : null),
    () => this.close(),
  );

  constructor(private readonly host: DialogHost) {
    host.addController(this);
  }

  /** The host must then update with every `hass`: the full card shows more entities than the small one. */
  get active(): boolean {
    return this.card !== undefined;
  }

  open(config: LovelaceCardConfig, entity: string | undefined, title: string): void {
    window.clearTimeout(this.lingering);
    const card = document.createElement(config.type.replace(/^custom:/, "")) as FullCardElement;
    card.setAttribute("in-dialog", "");
    card.setConfig({ ...config, layout: "full" });
    card.hass = this.host.hass;
    this.card = card;
    this.title = title;
    this.entity = entity;
    this.opening = true;
    this.host.requestUpdate();
  }

  hostUpdate(): void {
    if (this.card) this.card.hass = this.host.hass;
  }

  hostUpdated(): void {
    const { dialog } = this;
    if (!this.opening || !dialog) return;
    this.opening = false;
    if (dialog.open) return;
    dialog.style.transform = "";
    dialog.showModal();
    this.unlockPage ??= lockPage();
    this.animate(dialog, false);
  }

  hostDisconnected(): void {
    window.clearTimeout(this.lingering);
    this.closeNow();
    this.drop();
  }

  private get dialog(): HTMLDialogElement | null | undefined {
    return this.host.shadowRoot?.querySelector<HTMLDialogElement>("dialog.full-card");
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

  private close = (): void => {
    const { dialog } = this;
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
  private closeNow = (): void => {
    this.swipe.stop();
    this.closing = false;
    this.release();
    const { dialog } = this;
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

  private closed = (): void => {
    this.release();
    window.clearTimeout(this.lingering);
    this.lingering = window.setTimeout(() => this.drop(), LINGER_MS);
  };

  private drop(): void {
    this.card = undefined;
    this.opening = false;
    this.host.requestUpdate();
  }

  private moreInfo = (): void => {
    this.closeNow();
    this.host.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId: this.entity }, bubbles: true, composed: true }),
    );
  };

  /** Beside the `ha-card`, whose taps are not the dialog's. */
  template() {
    const { card, title } = this;
    if (!card) return nothing;
    const { hass } = this.host;
    const button = (icon: string, label: string, press: () => void) => html`<button
      class="full-card-button"
      aria-label=${label}
      title=${label}
      @click=${press}
    >
      <ha-icon icon=${icon}></ha-icon>
    </button>`;
    return html`<dialog
      class="full-card"
      aria-label=${title}
      @close=${(ev: Event) => {
        // Not a dialog inside the card, such as the activity log.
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
      <div class="full-card-page" tabindex="-1" autofocus>
        <div class="full-card-handle" aria-hidden="true"></div>
        <div class="full-card-head">
          ${button("mdi:close", localize(hass, "al_close"), this.close)}
          <div class="full-card-title">${title}</div>
          ${card.log?.available
            ? button(LOG_ICON, localize(hass, "al_title"), () => card.log!.open(title))
            : nothing}
          ${this.entity
            ? button("mdi:information-outline", localize(hass, "fc_more_info"), this.moreInfo)
            : nothing}
        </div>
        <div class="full-card-body">${card}</div>
      </div>
    </dialog>`;
  }
}

/** Sizes and colours are those of Home Assistant's `ha-dialog` and `ha-bottom-sheet`. */
export const fullCardStyles = css`
  dialog.full-card {
    box-sizing: border-box;
    width: min(580px, 95vw);
    max-width: none;
    max-height: calc(100dvh - 80px);
    padding: 0;
    overflow: hidden;
    border: none;
    border-radius: var(--ha-dialog-border-radius, var(--ha-border-radius-3xl, 28px));
    background: var(--ha-dialog-surface-background, var(--card-background-color, #fff));
    color: var(--primary-text-color);
    text-align: left;
    cursor: default;
  }
  dialog.full-card[open] {
    display: flex;
  }
  dialog.full-card::backdrop {
    background: var(--mdc-dialog-scrim-color, rgba(0, 0, 0, 0.5));
  }
  .full-card-page {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    outline: none;
  }
  .full-card-handle {
    display: none;
  }
  .full-card-head {
    flex: none;
    display: flex;
    align-items: center;
    height: 68px;
    padding: 0 8px;
    box-sizing: border-box;
  }
  .full-card-title {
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
  .full-card-button {
    all: unset;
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
  .full-card-button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }
  .full-card-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    /* The dialog is the card's frame. */
    --ha-card-border-width: 0px;
    --ha-card-border-radius: 0px;
    --ha-card-box-shadow: none;
    --ha-card-background: transparent;
    --lx-full-height: 100%;
  }
  .full-card-body > * {
    height: auto;
  }
  /* The library scrolls inside its card, which therefore needs a height. */
  .full-card-body > loxone-media-player-card {
    height: min(620px, calc(100dvh - 148px));
  }
  @media (max-width: 870px), (max-height: 500px) {
    dialog.full-card {
      width: 100vw;
      height: calc(100dvh - max(env(safe-area-inset-top), 48px));
      max-height: none;
      margin: auto 0 0;
      border-radius: var(--ha-dialog-border-radius, var(--ha-border-radius-2xl, 24px))
        var(--ha-dialog-border-radius, var(--ha-border-radius-2xl, 24px)) 0 0;
    }
    .full-card-handle {
      display: block;
      position: absolute;
      top: 6px;
      left: calc(50% - 20px);
      width: 40px;
      height: 4px;
      border-radius: 4px;
      background: var(--ha-bottom-sheet-handle-color, var(--divider-color));
    }
    .full-card-body {
      padding-bottom: env(safe-area-inset-bottom);
    }
    .full-card-body > loxone-media-player-card {
      height: 100%;
    }
  }
  @media (max-width: 449px) {
    .full-card-head {
      padding: 0 4px;
    }
  }
`;
