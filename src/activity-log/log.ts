/**
 * The activity log for any card: a button for its header, and the dialog it
 * opens. Without a log to show, neither is there.
 */

import { css, html, nothing, type CSSResultGroup, type ReactiveController } from "lit";

import { Dialog, dialogStyles, type DialogHost } from "../dialog/dialog";
import { formatDay, formatTime, localize } from "../localize";
import { groupByDay, hasActivityLog, parseLog, type LogEntry } from "./model";

export const LOG_ICON = "mdi:history";

/** Asks the dialog around the card to show the log as a page of its own. */
const SHOW_LOG = "loxone-show-log";
export type ShowLogEvent = CustomEvent<{ entity: string; name: string }>;

export class ActivityLog implements ReactiveController {
  private entries: LogEntry[] | "loading" | "error" = "loading";
  /** Whose log is open, and under what name. */
  shown?: { entity: string; name: string };
  /** Only the answer to the last question counts. */
  private request = 0;
  private dialog?: Dialog;

  constructor(
    private readonly host: DialogHost,
    /** The control of the card; undefined when its log is turned off. */
    readonly entity: () => string | undefined,
  ) {
    host.addController(this);
  }

  hostUpdated(): void {
    // The card was given another entity.
    if (!this.shown || this.shown.entity === this.entity()) return;
    this.dialog?.closeNow();
    this.hide();
  }

  hostDisconnected(): void {
    this.hide();
  }

  get available(): boolean {
    return hasActivityLog(this.host.hass, this.entity());
  }

  /** In the dialog around the card, else in one of its own. */
  open(name: string): void {
    const detail = { entity: this.entity(), name };
    const event = new CustomEvent(SHOW_LOG, { detail, bubbles: true, composed: true, cancelable: true });
    if (!this.host.dispatchEvent(event)) return;
    if (!this.show(name)) return;
    this.dialog ??= new Dialog(this.host, "log", () => this.hide());
    this.dialog.open();
  }

  /** For a page in a dialog that is already open, which renders `body()`. */
  show(name: string): boolean {
    const entity = this.entity();
    if (!hasActivityLog(this.host.hass, entity)) return false;
    this.shown = { entity, name };
    void this.load();
    return true;
  }

  hide(): void {
    if (!this.shown) return;
    this.request++;
    this.shown = undefined;
    // The names in it are not kept.
    this.entries = "loading";
    this.host.requestUpdate();
  }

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

  /** Beside the `ha-card`; empty unless `open()` was called. */
  template() {
    if (!this.dialog || !this.shown) return nothing;
    return this.dialog.template({ title: this.shown.name, body: this.body() });
  }

  body() {
    return html`<div class="lx-dialog-body log-list" tabindex="0">
      <div class="log-title" role="heading" aria-level="2">${localize(this.host.hass, "al_title")}</div>
      ${this.content()}
    </div>`;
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

export const activityLogStyles: CSSResultGroup = [
  dialogStyles,
  css`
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
    .log-list {
      min-height: 160px;
      padding: 4px 24px 24px;
      font-size: 14px;
    }
    .log-title {
      margin-bottom: 8px;
      font-size: var(--ha-font-size-xl, 20px);
      font-weight: var(--ha-font-weight-medium, 500);
    }
    .log-day {
      position: sticky;
      top: 0;
      padding: 8px 0 6px;
      background: var(--lx-dialog-surface);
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
  `,
];
