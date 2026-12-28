/**
 * The activity log for any card: a button for its header, and the dialog it
 * opens. Without a log to show, neither is there.
 */

import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";

import { formatDay, formatTime, localize } from "../localize";
import type { HomeAssistant } from "../types";
import { groupByDay, hasActivityLog, parseLog, type LogEntry } from "./model";

export const LOG_ICON = "mdi:history";

type LogHost = ReactiveControllerHost & HTMLElement & { hass?: HomeAssistant };

export class ActivityLog implements ReactiveController {
  private entries: LogEntry[] | "loading" | "error" = "loading";
  /** Whose log is open, and under what name. */
  private shown?: { entity: string; name: string };
  /** Only the answer to the last question counts. */
  private request = 0;
  /** The dialog opens once the card has rendered it. */
  private opening = false;

  constructor(
    private readonly host: LogHost,
    /** The control of the card; undefined when its log is turned off. */
    private readonly entity: () => string | undefined,
  ) {
    host.addController(this);
  }

  hostUpdated(): void {
    // The card was given another entity.
    if (this.shown && this.shown.entity !== this.entity()) this.close();
    const { dialog } = this;
    if (!this.opening || !dialog) return;
    this.opening = false;
    if (!dialog.open) dialog.showModal();
  }

  hostDisconnected(): void {
    this.close();
  }

  get available(): boolean {
    return hasActivityLog(this.host.hass, this.entity());
  }

  open(name: string): void {
    const entity = this.entity();
    if (!hasActivityLog(this.host.hass, entity)) return;
    this.shown = { entity, name };
    this.opening = true;
    void this.load();
  }

  private get dialog(): HTMLDialogElement | null | undefined {
    return this.host.shadowRoot?.querySelector<HTMLDialogElement>("dialog.log");
  }

  private close(): void {
    this.dialog?.close();
    this.closed();
  }

  private closed = (): void => {
    this.request++;
    this.opening = false;
    this.shown = undefined;
    // The names in it are not kept.
    this.entries = "loading";
    this.host.requestUpdate();
  };

  /** Fetched every time it is opened. */
  private async load(): Promise<void> {
    const request = ++this.request;
    this.entries = "loading";
    this.host.requestUpdate();
    let entries: LogEntry[] | "error";
    try {
      // The dialog tells about an error itself, and the action has an answer.
      const data = { device: this.shown!.entity };
      const result = await this.host.hass!.callService!("loxone", "get_control_history", data, undefined, false, true);
      entries = parseLog(result);
    } catch {
      entries = "error";
    }
    if (request !== this.request) return;
    this.entries = entries;
    this.host.requestUpdate();
  }

  /** For the card's header. */
  button(name: string) {
    if (!this.available) return nothing;
    const label = localize(this.host.hass, "al_title");
    return html`<button
      class="log-button"
      aria-label=${label}
      title=${label}
      aria-haspopup="dialog"
      @click=${(ev: Event) => {
        ev.stopPropagation();
        this.open(name);
      }}
    >
      <ha-icon icon=${LOG_ICON}></ha-icon>
    </button>`;
  }

  /** Beside the `ha-card`, whose taps and pages are not the dialog's. */
  template() {
    if (!this.available) return nothing;
    const { hass } = this.host;
    return html`<dialog
      class="log"
      aria-label=${localize(hass, "al_title")}
      @close=${this.closed}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        // The content covers the dialog, so this is the backdrop.
        if (ev.target === ev.currentTarget) this.close();
      }}
    >
      <div class="log-page">
        <div class="log-head">
          <div class="log-titles">
            <span class="log-title">${localize(hass, "al_title")}</span>
            <span class="log-name">${this.shown?.name}</span>
          </div>
          <button class="log-button" aria-label=${localize(hass, "al_close")} @click=${() => this.close()}>
            <ha-icon icon="mdi:close"></ha-icon>
          </button>
        </div>
        <div class="log-list" tabindex="0">${this.shown ? this.content() : nothing}</div>
      </div>
    </dialog>`;
  }

  private content() {
    const { hass } = this.host;
    if (this.entries === "loading") return html`<div class="log-note" role="status">${localize(hass, "mp_loading")}</div>`;
    if (this.entries === "error") {
      return html`<div class="log-note" role="alert">
        ${localize(hass, "al_error")}
        <button class="log-retry" @click=${() => void this.load()}>${localize(hass, "mp_retry")}</button>
      </div>`;
    }
    if (!this.entries.length) return html`<div class="log-note" role="status">${localize(hass, "al_empty")}</div>`;
    return groupByDay(this.entries).map(
      (day) => html`<div class="log-day">${formatDay(hass, day.date)}</div>
        ${day.entries.map(
          (entry) => html`<div class="log-entry">
            <time datetime=${entry.time.toISOString()}>${formatTime(hass, entry.time)}</time>
            <div class="log-text">
              ${entry.what ? html`<span class="log-what">${entry.what}</span>` : nothing}
              ${entry.trigger ? html`<span class="log-more">${entry.trigger}</span>` : nothing}
              ${entry.impacts.map((impact) => html`<span class="log-more log-impact">${impact}</span>`)}
            </div>
          </div>`,
        )}`,
    );
  }
}

export const activityLogStyles = css`
  .log-button {
    all: unset;
    box-sizing: border-box;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    /* The icon ends at the edge, and the header keeps its height. */
    margin: -6px -7px -6px auto;
    border-radius: 50%;
    color: var(--secondary-text-color);
    cursor: pointer;
    --mdc-icon-size: 22px;
    -webkit-tap-highlight-color: transparent;
  }
  .log-button:hover {
    color: var(--primary-text-color);
  }
  .log-button:focus-visible,
  .log-retry:focus-visible,
  .log-list:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }
  dialog.log {
    box-sizing: border-box;
    width: min(440px, calc(100vw - 32px));
    max-height: min(640px, calc(100dvh - 48px));
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--divider-color);
    border-radius: 16px;
    background: var(--card-background-color, #fff);
    color: var(--primary-text-color);
    font-size: 14px;
    text-align: left;
    cursor: default;
  }
  dialog.log[open] {
    display: flex;
  }
  dialog.log::backdrop {
    background: rgba(0, 0, 0, 0.5);
  }
  .log-page {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .log-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 14px 12px 10px 20px;
  }
  .log-titles {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .log-head .log-button {
    margin: 0 0 0 auto;
  }
  .log-title {
    font-size: 1.25em;
    font-weight: 700;
  }
  .log-name {
    color: var(--secondary-text-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .log-list {
    min-height: 96px;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 20px 16px;
  }
  .log-day {
    position: sticky;
    top: 0;
    padding: 8px 0 6px;
    background: var(--card-background-color, #fff);
    font-size: 0.9em;
    font-weight: 700;
    color: var(--secondary-text-color);
  }
  .log-entry {
    display: flex;
    gap: 14px;
    padding: 8px 0;
    border-top: 1px solid var(--divider-color);
  }
  .log-entry time {
    flex: none;
    min-width: 40px;
    color: var(--secondary-text-color);
    font-variant-numeric: tabular-nums;
  }
  .log-text {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow-wrap: anywhere;
  }
  .log-what {
    font-weight: 600;
  }
  .log-more {
    font-size: 0.9em;
    color: var(--secondary-text-color);
  }
  .log-impact::before {
    content: "→ ";
  }
  .log-note {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 28px 0;
    text-align: center;
    color: var(--secondary-text-color);
  }
  .log-retry {
    all: unset;
    padding: 8px 16px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
    color: var(--primary-text-color);
    cursor: pointer;
  }
`;
