import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { ActivityLog, activityLogStyles } from "../activity-log/log";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { domainOf, formatState, type ServiceCall } from "../control/model";
import { GridSnapper } from "../grid";
import { formatMinutes, formatTime, formatUntil, localize, type StringKey } from "../localize";
import { composeName, type NameConfig } from "../name";
import { Pager, pagerStyles } from "../pager";
import { defaultEnd, toLocalInput, tomorrowAt } from "../room-controller/model";
import { RowSize, rowSizeStyles } from "../row-size";
import type { HassEntityState, HomeAssistant, LovelaceCardConfig } from "../types";
import { presenceIconStyles, renderPresenceIcon } from "./icon";
import { endCall, holdCall, isPresence, isPresenceBlock, overrunCall, presenceView, type Hold, type PresenceView } from "./model";

export const PR_CARD_TAG = "loxone-presence-card";
export const PR_EDITOR_TAG = "loxone-presence-card-editor";

/** The choices for the overrun time, in minutes. */
const OVERRUN = [1, 5, 10, 15, 30, 60];

export interface PresenceCardConfig extends LovelaceCardConfig {
  entity?: string;
  /** A string or composed parts, like the built-in cards (default: the entity's name). */
  name?: NameConfig;
  layout?: "full" | "tile" | "row";
  /** Full layout: the buttons that activate, deactivate and end presence (default). */
  controls?: boolean;
  /** Full layout: the button for the control's activity log (default; needs PyLoxone 0.15.0). */
  activity_log?: boolean;
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
}

export class LoxonePresenceCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _draft: { state: true },
    _overrun: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view). */
  layout?: string;
  private _config?: PresenceCardConfig;
  /** The open "until": for on or off, with the value of the date and time field. */
  private _draft: { hold: Hold; end: string; invalid: boolean } | null = null;
  /** The choices for the overrun time are open. */
  private _overrun = false;
  readonly log = new ActivityLog(this, () => (this._config?.activity_log === false ? undefined : this._config?.entity));
  private _grid = new GridSnapper(this);
  private _full = new FullCard(this);
  private _pager = new Pager(this, { card: "ha-card.full", body: ".full-body", items: ".banner, .button, .panel, .since" });

  constructor() {
    super();
    new RowSize(this);
  }

  static getConfigElement(): HTMLElement {
    return document.createElement(PR_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): PresenceCardConfig {
    const sensors = Object.values(hass.states).filter(isPresence);
    const entity = sensors.find((item) => isPresenceBlock(hass, item)) ?? sensors[0];
    return { type: `custom:${PR_CARD_TAG}`, ...(entity ? { entity: entity.entity_id } : {}) };
  }

  setConfig(config: PresenceCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && domainOf(String(config.entity)) !== "binary_sensor") {
      throw new Error("'entity' must be a binary_sensor entity");
    }
    this._draft = null;
    this._overrun = false;
    this._config = { layout: "full", ...config };
  }

  getCardSize(): number {
    return { full: 5, tile: 2, row: 1 }[this._config?.layout ?? "full"] ?? 5;
  }

  getGridOptions() {
    switch (this._config?.layout) {
      case "row":
        return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
      case "tile":
        return { columns: 6, rows: 2, min_columns: 3, min_rows: 1 };
      default:
        return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
    }
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || !changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    if (old.formatEntityState !== this.hass.formatEntityState || old.services !== this.hass.services) return true;
    const id = this._config?.entity;
    return !!id && old.states[id] !== this.hass.states[id];
  }

  protected updated(): void {
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    this._grid.update(
      this.renderRoot.querySelector<HTMLElement>("ha-card.full"),
      this.renderRoot.querySelector<HTMLElement>(".full-body"),
    );
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _call(call: ServiceCall): void {
    void this.hass?.callService?.(call.domain, call.service, call.data);
  }

  private _moreInfo = (): void => {
    this.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId: this._config!.entity }, bubbles: true, composed: true }),
    );
  };

  /** A tap on a small layout: the full card, or Home Assistant's dialog. */
  private _openFull(name: string): void {
    if (this._config!.opens === "more-info") this._moreInfo();
    else this._full.open(this._config!, this._config!.entity, name);
  }

  private _setDraft(hold: Hold, end: string): void {
    this._draft = { hold, end, invalid: false };
  }

  private _send(id: string): void {
    const draft = this._draft!;
    // An emptied field has no valid date.
    const call = holdCall(this.hass!, id, draft.hold, new Date(draft.end));
    this._draft = call ? null : { ...draft, invalid: true };
    if (call) this._call(call);
  }

  private _status(stateObj: HassEntityState, view: PresenceView): string {
    return view.status ? this._t(view.status) : formatState(this.hass!, stateObj);
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const { entity, layout } = this._config;
    const stateObj = entity ? this.hass.states[entity] : undefined;
    if (!entity || !stateObj) {
      return html`<ha-card
        ><div class="missing">${entity ? `${this._t("cc_missing")}: ${entity}` : this._t("pr_missing")}</div></ha-card
      >`;
    }
    const view = presenceView(this.hass, stateObj);
    const name = composeName(this.hass, entity, this._config.name, () =>
      String(stateObj.attributes.friendly_name ?? entity),
    );
    return layout === "tile" || layout === "row"
      ? this._renderSmall(stateObj, view, name, layout)
      : this._renderFull(stateObj, view, name);
  }

  private _renderFull(stateObj: HassEntityState, view: PresenceView, name: string) {
    const id = stateObj.entity_id;
    const controls = view.canCommand && this._config!.controls !== false;
    return html`
      <ha-card
        class="full ${view.available ? "" : "unavailable"}"
        @pointerdown=${this._pager.pointerdown}
        @pointerup=${this._pager.pointerup}
        @click=${this._pager.click}
      >
        <div class="full-body">
          <div class="top">
            <button class="header" @click=${this._moreInfo}>${name}</button>
            ${this.log.button(name)}
          </div>
          <button class="picture" aria-label=${name} @click=${this._moreInfo}>
            ${renderPresenceIcon(view.active, stateObj, this.hass)}
          </button>
          <div class="main" role="status">${this._status(stateObj, view)}</div>
          <div class="list">
            ${view.locked !== null || view.lockedUntil
              ? html`<div class="banner">
                  <ha-icon icon="mdi:lock"></ha-icon>
                  <span>${this._lock(view)}</span>
                </div>`
              : nothing}
            ${controls ? this._renderControls(id, view) : nothing}
            ${view.since
              ? html`<button class="since" @click=${this._moreInfo}>
                  <span>${this._t(view.active ? "pr_active_since" : "pr_inactive_since")}</span>
                  <span class="time">${formatUntil(this.hass, view.since)}</span>
                </button>`
              : nothing}
            ${view.activeUntil
              ? html`<div class="since plain">
                  <span>${this._t("pr_active_until")}</span>
                  <span class="time">${formatUntil(this.hass, view.activeUntil)}</span>
                </div>`
              : nothing}
            ${view.overrun !== null ? this._renderOverrun(id, view.overrun, controls && view.canSetOverrun) : nothing}
          </div>
        </div>
        ${this._pager.template()}
      </ha-card>
      ${this.log.template()}
    `;
  }

  private _lock(view: PresenceView): string {
    if (view.lockedUntil) return this._t("pr_deactivated_until", { time: formatUntil(this.hass, view.lockedUntil) });
    return view.locked ? this._t("bl_locked_by", { reason: view.locked }) : this._t("bl_locked");
  }

  /** How long presence lasts after the last movement; a tap offers other times. */
  private _renderOverrun(id: string, seconds: number, canSet: boolean) {
    const time = seconds < 60 ? `${Math.round(seconds)} s` : formatMinutes(this.hass, Math.round(seconds / 60));
    const row = html`<span>${this._t("pr_overrun")}</span><span class="time">${time}</span>`;
    if (!canSet) return html`<div class="since plain">${row}</div>`;
    return html`<button class="since" aria-expanded=${this._overrun ? "true" : "false"} @click=${() => (this._overrun = !this._overrun)}>
        ${row}
      </button>
      ${this._overrun
        ? html`<div class="panel">
            <div class="chips">
              ${OVERRUN.map(
                (minutes) => html`<button
                  class="chip ${minutes * 60 === seconds ? "current" : ""}"
                  aria-pressed=${minutes * 60 === seconds ? "true" : "false"}
                  @click=${() => {
                    this._overrun = false;
                    if (minutes * 60 !== seconds) this._call(overrunCall(id, minutes * 60));
                  }}
                >
                  ${formatMinutes(this.hass, minutes)}
                </button>`,
              )}
            </div>
          </div>`
        : nothing}`;
  }

  private _renderControls(id: string, view: PresenceView) {
    return html`
      ${view.active ? nothing : this._renderUntil(id, "on")} ${this._renderUntil(id, "off")}
      ${view.active
        ? html`<button class="button" @click=${() => this._call(endCall(this.hass!, id))}>
            <span class="caption">${this._t("pr_end")}</span>
          </button>`
        : nothing}
    `;
  }

  private _renderUntil(id: string, hold: Hold) {
    const open = this._draft?.hold === hold;
    return html`<button
        class="button"
        aria-expanded=${open ? "true" : "false"}
        @click=${() => (open ? (this._draft = null) : this._setDraft(hold, toLocalInput(defaultEnd(new Date()))))}
      >
        <span class="caption">${this._t(hold === "on" ? "pr_activate_until" : "pr_deactivate_until")}</span>
      </button>
      ${open ? this._renderPanel(id) : nothing}`;
  }

  private _renderPanel(id: string) {
    const { hold, end, invalid } = this._draft!;
    const now = new Date();
    const tomorrow = tomorrowAt(now, 6);
    const quick = (label: string, at: () => Date) =>
      html`<button class="chip" @click=${() => this._setDraft(hold, toLocalInput(at()))}>${label}</button>`;
    const inHours = (hours: number) => () => new Date(Date.now() + hours * 3_600_000);
    return html`<div class="panel">
      <div class="chips">
        ${quick(this._t("rm_hours", { hours: 1 }), inHours(1))} ${quick(this._t("rm_hours", { hours: 3 }), inHours(3))}
        ${quick(this._t("rm_tomorrow", { time: formatTime(this.hass, tomorrow) }), () => tomorrow)}
      </div>
      <label class="line">
        <span>${this._t("rm_end")}</span>
        <input
          type="datetime-local"
          aria-invalid=${invalid ? "true" : "false"}
          min=${toLocalInput(now)}
          .value=${end}
          @change=${(ev: Event) => this._setDraft(hold, (ev.target as HTMLInputElement).value)}
        />
      </label>
      ${invalid ? html`<div class="error" role="alert">${this._t("rm_past")}</div>` : nothing}
      <button class="confirm" @click=${() => this._send(id)}>
        ${this._t(hold === "on" ? "pr_activate" : "pr_deactivate")}
      </button>
    </div>`;
  }

  private _renderSmall(stateObj: HassEntityState, view: PresenceView, name: string, layout: "tile" | "row") {
    const status = this._status(stateObj, view);
    const icon = renderPresenceIcon(view.active, stateObj, this.hass);
    // The reason is on the full card.
    const mark =
      view.locked !== null || view.lockedUntil
        ? html`<ha-icon class="mark" icon="mdi:lock" title=${this._lock(view)}></ha-icon>`
        : nothing;
    return html`
      <ha-card
        class="${layout} ${view.available ? "" : "unavailable"}"
        tabindex="0"
        @click=${() => this._openFull(name)}
        @keydown=${(ev: KeyboardEvent) => {
          if (ev.target !== ev.currentTarget || (ev.key !== "Enter" && ev.key !== " ")) return;
          ev.preventDefault();
          this._openFull(name);
        }}
      >
        ${layout === "tile"
          ? html`<div class="head">${icon}<span class="corner">${mark}<span class="small">${name}</span></span></div>
              <span class="main">${status}</span>`
          : html`${icon}
              <div class="text">
                <span class="small">${name}</span>
                <span class="main">${status}</span>
              </div>
              ${mark}`}
      </ha-card>
      ${this._full.template()}
    `;
  }

  static styles = [
    presenceIconStyles,
    css`
      :host {
        display: block;
        height: 100%;
        --lx-green: #69c350;
        --lx-presence: #ec68d6;
        --lx-critical: var(--error-color);
        --lx-control-bg: rgba(0, 0, 0, 0.3);
      }
      :host([light-theme]) {
        --lx-presence: #c93fb2;
        --lx-control-bg: rgba(0, 0, 0, 0.08);
      }
      ha-card {
        box-sizing: border-box;
        height: 100%;
        overflow: hidden;
      }
      ha-card:focus-visible,
      button:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .unavailable .icon,
      .unavailable .main {
        opacity: 0.5;
      }
      .small,
      .main,
      .header,
      .caption {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
        max-width: 100%;
      }
      .small {
        font-size: 0.85em;
        color: var(--secondary-text-color);
      }
      .main {
        font-weight: 700;
        color: var(--primary-text-color);
      }
      .icon {
        flex: none;
        --mdc-icon-size: 26px;
        color: var(--secondary-text-color);
      }
      .icon.on {
        color: var(--lx-presence);
      }

      /* Full: as in the app, all under each other. */
      .full {
        container-type: inline-size;
        padding: 12px 16px 14px;
      }
      .full-body {
        display: flow-root;
      }
      .header,
      .picture,
      .button,
      .since,
      .chip,
      .confirm {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .top {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .header {
        flex: 1;
        min-width: 0;
        min-height: 36px;
        line-height: 36px;
        font-size: 1.15em;
      }
      .picture {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 104px;
        height: 104px;
        margin: 8px auto 0;
        border-radius: 50%;
        background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
        --mdc-icon-size: 52px;
      }
      .picture .presence-icon {
        width: 60px;
        height: 60px;
        stroke-width: 1;
      }
      .full .main {
        margin: 12px 0 14px;
        text-align: center;
        white-space: normal;
        font-size: 1.15em;
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .button {
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 0;
        min-height: 48px;
        padding: 0 10px;
        border-radius: 10px;
        background: var(--lx-control-bg);
        color: var(--primary-text-color);
      }
      .button:active {
        background: color-mix(in srgb, var(--lx-presence) 30%, transparent);
      }
      /* Long words on two lines rather than cut off. */
      .caption {
        padding: 6px 0;
        font-weight: 600;
        line-height: 1.2;
        text-align: center;
        white-space: normal;
        hyphens: auto;
        overflow-wrap: anywhere;
      }
      .since {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        min-height: 44px;
        padding: 0 14px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
      }
      .since.plain {
        cursor: default;
      }
      .chip.current {
        background: color-mix(in srgb, var(--lx-presence) 30%, transparent);
      }
      .banner {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--lx-critical) 18%, transparent);
        font-size: 0.9em;
        --mdc-icon-size: 18px;
      }
      .banner ha-icon {
        color: var(--lx-critical);
      }
      .mark {
        flex: none;
        --mdc-icon-size: 16px;
        color: var(--lx-critical);
      }
      .corner {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
      }
      .since .time {
        color: var(--secondary-text-color);
        font-variant-numeric: tabular-nums;
      }
      .panel {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .chip {
        flex: 1 1 auto;
        padding: 7px 8px;
        border-radius: 8px;
        background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
        text-align: center;
        white-space: nowrap;
        font-size: 0.9em;
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 10px;
      }
      input {
        min-width: 0;
        max-width: 100%;
        box-sizing: border-box;
        padding: 7px 8px;
        border-radius: 8px;
        border: 1px solid var(--divider-color);
        background: var(--lx-control-bg);
        color: inherit;
        font: inherit;
        color-scheme: dark;
      }
      :host([light-theme]) input {
        color-scheme: light;
      }
      input[aria-invalid="true"] {
        border-color: var(--lx-critical);
      }
      .error {
        font-size: 0.85em;
        color: var(--lx-critical);
      }
      .confirm {
        padding: 10px;
        border-radius: 8px;
        background: var(--lx-green);
        color: #000;
        font-weight: 600;
        text-align: center;
      }
      /* The dialog has the name and the log button. */
      :host([in-dialog]) .top {
        display: none;
      }
      :host([in-dialog]) .picture {
        width: 136px;
        height: 136px;
        --mdc-icon-size: 68px;
      }
      :host([in-dialog]) .picture .presence-icon {
        width: 78px;
        height: 78px;
      }
      :host([in-dialog]) .full .main {
        margin: 20px 0 24px;
      }
      :host([in-dialog]) .button {
        min-height: 56px;
      }
      :host([paged]) .full {
        padding: 8px 16px;
      }
      :host([paged]) .picture {
        display: none;
      }
      :host([paged]) .full .main {
        margin: 4px 0 8px;
      }

      .tile,
      .row {
        display: flex;
        cursor: pointer;
      }
      .tile {
        flex-direction: column;
        justify-content: space-between;
        gap: 2px;
        padding: 10px 12px;
      }
      .tile .main {
        flex: none;
      }
      .head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        min-height: 26px;
        flex: none;
      }
      .row {
        align-items: center;
        gap: 12px;
        padding: 0 8px 0 14px;
      }
      .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .missing {
        padding: 16px;
        color: var(--secondary-text-color);
      }
    `,
    rowSizeStyles,
    css`
      /* The smallest row shows the name; the icon's colour tells the state. */
      :host([row-size="xs"]) .row .mark,
      :host([row-size="xs"]) .row .main {
        display: none;
      }
      :host([row-size="xs"]) .row .presence-icon {
        width: 26px;
        height: 26px;
      }
    `,
    pagerStyles,
    activityLogStyles,
    fullCardStyles,
    noTapZoom,
  ];
}
