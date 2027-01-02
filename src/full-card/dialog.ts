/**
 * The full card in a dialog: what a tap on a small card (tile, row …) opens in
 * place of Home Assistant's own dialog, which is one button further. The
 * card's activity log is a second page in it, as Home Assistant's history is.
 */

import { css, html, nothing, type CSSResultGroup, type LitElement, type ReactiveController } from "lit";

import { ActivityLog, LOG_ICON, activityLogStyles, type ShowLogEvent } from "../activity-log/log";
import { Dialog, dialogButton, type DialogHost, type PagedCard } from "../dialog/dialog";
import { localize } from "../localize";
import { dialogCardFor } from "./model";
import type { HomeAssistant, LovelaceCardConfig } from "../types";

/** What a tap on a small card opens: the full card (default) or Home Assistant's dialog. */
export type Opens = "full" | "more-info";

/** `in-dialog` on the card: the dialog has its name and its log button. */
type FullCardElement = LitElement & PagedCard & {
  hass?: HomeAssistant;
  log?: ActivityLog;
  setConfig(config: LovelaceCardConfig): void;
};

/** A closed card stays this long out of sight, so that a change it is about to send is sent. */
const LINGER_MS = 2500;

export class FullCard implements ReactiveController {
  private card?: FullCardElement;
  private title = "";
  /** The entity behind Home Assistant's own dialog. */
  private entity?: string;
  private lingering?: number;
  private dialog: Dialog;
  private log: ActivityLog;
  /** The card's own, or that of a room opened in an overview. */
  private logEntity?: string;
  /** The card shows a page of its own; its first page was scrolled to there. */
  private onPage = false;
  private scrolled = 0;

  constructor(private readonly host: DialogHost) {
    host.addController(this);
    this.dialog = new Dialog(host, "full-card", () => this.closed());
    this.log = new ActivityLog(host, () => this.logEntity);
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
    this.onPage = false;
    this.title = title;
    this.entity = entity;
    this.dialog.open();
  }

  /** Another entity than the card's own, such as a value it shows; over the dialog the card is in, if any. */
  openEntity(entityId: string | undefined, title?: string): void {
    const { hass } = this.host;
    if (!hass || !entityId) return;
    const config = dialogCardFor(hass, entityId);
    if (!config) return this.moreInfo(entityId);
    this.open(config, entityId, title ?? String(hass.states[entityId].attributes.friendly_name ?? entityId));
  }

  hostUpdate(): void {
    if (this.card) this.card.hass = this.host.hass;
  }

  hostDisconnected(): void {
    window.clearTimeout(this.lingering);
    this.drop();
  }

  private closed(): void {
    this.log.hide();
    window.clearTimeout(this.lingering);
    this.lingering = window.setTimeout(() => this.drop(), LINGER_MS);
  }

  private drop(): void {
    this.card = undefined;
    this.host.requestUpdate();
  }

  private moreInfo(entityId: string): void {
    this.dialog.closeNow();
    this.host.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }),
    );
  }

  private showLog = (ev: ShowLogEvent): void => {
    ev.preventDefault();
    this.logEntity = ev.detail.entity;
    if (this.log.show(ev.detail.name)) this.dialog.focus();
  };

  private hideLog = (): void => {
    this.log.hide();
    this.dialog.focus();
  };

  /** A page starts at its top; back is where the card was. */
  private showPage = async (ev: Event): Promise<void> => {
    const body = ev.currentTarget as HTMLElement;
    const onPage = !!this.card?.dialogPage?.();
    if (onPage && !this.onPage) this.scrolled = body.scrollTop;
    this.onPage = onPage;
    this.host.requestUpdate();
    this.dialog.focus();
    await this.card?.updateComplete;
    body.scrollTop = onPage ? 0 : this.scrolled;
  };

  template() {
    const { card, title, log } = this;
    if (!card) return nothing;
    const page = card.dialogPage?.();
    const name = page?.title ?? title;
    const about = page ?? { log: card.log, entity: this.entity };
    const { hass } = this.host;
    return this.dialog.template({
      title: log.shown?.name ?? name,
      back: log.shown ? this.hideLog : page?.back,
      cancel: !log.shown && page?.cancel,
      actions: log.shown
        ? nothing
        : html`${page?.actions ?? nothing}
          ${about.log?.available
            ? dialogButton(LOG_ICON, localize(hass, "al_title"), () => about.log!.open(name))
            : nothing}
          ${about.entity
            ? dialogButton("mdi:information-outline", localize(hass, "fc_more_info"), () => this.moreInfo(about.entity!))
            : nothing}`,
      // The card stays, with its page and what it is about to send.
      body: html`<div
          class="lx-dialog-body full-card-body"
          ?hidden=${!!log.shown}
          @loxone-show-log=${this.showLog}
          @loxone-dialog-page=${this.showPage}
        >
          ${card}
        </div>
        ${log.shown ? log.body() : nothing}`,
    });
  }
}

export const fullCardStyles: CSSResultGroup = [
  activityLogStyles,
  css`
    .full-card-body {
      /* The dialog is the card's frame. */
      --ha-card-border-width: 0px;
      --ha-card-border-radius: 0px;
      --ha-card-box-shadow: none;
      --ha-card-background: transparent;
      --lx-full-height: 100%;
    }
    .full-card-body > :not([fills-dialog]) {
      height: auto;
    }
    /* The library scrolls inside its card, which therefore needs a height. */
    .full-card-body > loxone-media-player-card {
      height: min(620px, calc(100dvh - 148px));
    }
    @media (max-width: 870px), (max-height: 500px) {
      .full-card-body > loxone-media-player-card {
        height: 100%;
      }
    }
  `,
];
