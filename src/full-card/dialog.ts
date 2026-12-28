/**
 * The full card in a dialog: what a tap on a small card (tile, row …) opens in
 * place of Home Assistant's own dialog, which is one button further.
 */

import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";

import { localize } from "../localize";
import type { HomeAssistant, LovelaceCardConfig } from "../types";

/** What a tap on a small card opens: the full card (default) or Home Assistant's dialog. */
export type Opens = "full" | "more-info";

type DialogHost = ReactiveControllerHost & HTMLElement & { hass?: HomeAssistant };
type FullCardElement = HTMLElement & { hass?: HomeAssistant; setConfig(config: LovelaceCardConfig): void };

/** A closed card stays this long out of sight, so that a change it is about to send is sent. */
const LINGER_MS = 2500;

export class FullCard implements ReactiveController {
  private card?: FullCardElement;
  /** The entity behind Home Assistant's own dialog. */
  private entity?: string;
  private opening = false;
  private lingering?: number;

  constructor(private readonly host: DialogHost) {
    host.addController(this);
  }

  /** The host must then update with every `hass`: the full card shows more entities than the small one. */
  get active(): boolean {
    return this.card !== undefined;
  }

  open(config: LovelaceCardConfig, entity: string | undefined): void {
    window.clearTimeout(this.lingering);
    const card = document.createElement(config.type.replace(/^custom:/, "")) as FullCardElement;
    card.setConfig({ ...config, layout: "full" });
    card.hass = this.host.hass;
    this.card = card;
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
    if (!dialog.open) dialog.showModal();
  }

  hostDisconnected(): void {
    window.clearTimeout(this.lingering);
    this.dialog?.close();
    this.drop();
  }

  private get dialog(): HTMLDialogElement | null | undefined {
    return this.host.shadowRoot?.querySelector<HTMLDialogElement>("dialog.full-card");
  }

  private close = (): void => this.dialog?.close();

  private closed = (): void => {
    window.clearTimeout(this.lingering);
    this.lingering = window.setTimeout(() => this.drop(), LINGER_MS);
  };

  private drop(): void {
    this.card = undefined;
    this.opening = false;
    this.host.requestUpdate();
  }

  private moreInfo = (): void => {
    this.host.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId: this.entity }, bubbles: true, composed: true }),
    );
  };

  /** Beside the `ha-card`, whose taps are not the dialog's. */
  template() {
    if (!this.card) return nothing;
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
      aria-label=${localize(hass, "fc_dialog")}
      @close=${(ev: Event) => {
        // Not a dialog inside the card, such as the activity log.
        if (ev.target === ev.currentTarget) this.closed();
      }}
      @hass-more-info=${this.close}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        // The content covers the dialog, so this is the backdrop.
        if (ev.target === ev.currentTarget) this.close();
      }}
    >
      <div class="full-card-page">
        <div class="full-card-head">
          ${button("mdi:close", localize(hass, "al_close"), this.close)}
          ${this.entity
            ? button("mdi:information-outline", localize(hass, "fc_more_info"), () => {
                this.close();
                this.moreInfo();
              })
            : nothing}
        </div>
        <div class="full-card-body">${this.card}</div>
      </div>
    </dialog>`;
  }
}

export const fullCardStyles = css`
  dialog.full-card {
    box-sizing: border-box;
    width: min(500px, calc(100vw - 32px));
    max-width: none;
    max-height: calc(100dvh - 48px);
    padding: 0;
    overflow: hidden;
    border: none;
    border-radius: 24px;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    color: var(--primary-text-color);
    text-align: left;
    cursor: default;
  }
  dialog.full-card[open] {
    display: flex;
  }
  dialog.full-card::backdrop {
    background: rgba(0, 0, 0, 0.5);
  }
  .full-card-page {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .full-card-head {
    flex: none;
    display: flex;
    justify-content: space-between;
    padding: 8px 8px 0;
  }
  .full-card-button {
    all: unset;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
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
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    /* The dialog is the card's frame. */
    --ha-card-border-width: 0px;
    --ha-card-box-shadow: none;
    --ha-card-background: transparent;
    --lx-full-height: 100%;
  }
  .full-card-body > * {
    height: auto;
  }
  /* The library scrolls inside its card, which therefore needs a height. */
  .full-card-body > loxone-media-player-card {
    height: min(620px, calc(100dvh - 110px));
  }
  /* On a phone it comes up from the bottom, as Home Assistant's own dialogs do. */
  @media (max-width: 600px) {
    dialog.full-card {
      width: 100vw;
      max-height: calc(100dvh - 56px);
      margin: auto 0 0;
      border-radius: 24px 24px 0 0;
    }
    .full-card-body {
      padding-bottom: env(safe-area-inset-bottom);
    }
    .full-card-body > loxone-media-player-card {
      height: calc(100dvh - 120px);
    }
  }
`;
