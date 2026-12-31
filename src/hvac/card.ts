import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { ActivityLog, activityLogStyles } from "../activity-log/log";
import { domainOf, type ServiceCall } from "../control/model";
import { dialogPageChanged, type DialogPage, type PagedCard } from "../dialog/dialog";
import { fitDetail } from "../fit-detail";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { GridSnapper } from "../grid";
import { iconStyles } from "../icon-size";
import { formatNumber, formatUntil, localize, type StringKey } from "../localize";
import { composeName, type NameConfig } from "../name";
import { noTapZoom } from "../no-tap-zoom";
import { ControlNotes, notesStyles } from "../notes/notes";
import { Pager, pagerStyles } from "../pager";
import { RC_CARD_TAG } from "../room-controller/card";
import { RowSize, rowSizeStyles } from "../row-size";
import type { HassEntityState, HomeAssistant, LovelaceCardConfig } from "../types";
import {
  LIMITS,
  LIMIT_STEP,
  hvacRooms,
  hvacView,
  isHvac,
  limitCall,
  limitRange,
  modeCall,
  percent,
  roomEntities,
  type HvacDemand,
  type HvacLimit,
  type HvacMode,
  type HvacRoom,
  type HvacView,
} from "./model";

export const HV_CARD_TAG = "loxone-hvac-card";
export const HV_EDITOR_TAG = "loxone-hvac-card-editor";

const MODE_ICONS: Record<HvacMode, string> = {
  auto: "mdi:thermostat-auto",
  heating: "mdi:fire",
  cooling: "mdi:snowflake",
  off: "mdi:power",
};
const MODE_NAMES: Record<HvacMode, StringKey> = {
  auto: "lx_hvac_auto",
  heating: "hv_heating",
  cooling: "hv_cooling",
  off: "rc_off",
};
const OUTDOOR: Record<NonNullable<HvacView["outdoorMode"]>, StringKey> = {
  average_past_48h: "hv_past_48",
  expected_average_48h: "hv_next_48",
  current: "hv_now",
};

export interface HvacCardConfig extends LovelaceCardConfig {
  entity?: string;
  /** A string or composed parts, like the built-in cards (default: the entity's name). */
  name?: NameConfig;
  layout?: "full" | "tile" | "row";
  /** Full layout: the buttons for the operating mode and the outdoor limits (default). */
  controls?: boolean;
  /** Full layout: the list of rooms (default). */
  rooms?: boolean;
  /** Full layout: the button for the control's activity log (default; needs PyLoxone 0.15.0). */
  activity_log?: boolean;
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
}

type RoomCard = HTMLElement &
  PagedCard & {
    hass?: HomeAssistant;
    log?: ActivityLog;
    setConfig(config: LovelaceCardConfig): void;
  };

export class LoxoneHvacCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _draft: { state: true },
    _detail: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view). */
  layout?: string;
  private _config?: HvacCardConfig;
  /** The limit being changed: sent with the button, as in Loxone. */
  private _draft: { field: HvacLimit; value: number } | null = null;
  /** The room controller of a room, while its page is open. */
  private _detail: { card: RoomCard; room: HvacRoom } | null = null;
  readonly log = new ActivityLog(this, () => (this._config?.activity_log === false ? undefined : this._config?.entity));
  private _notes = new ControlNotes(this, () => (this._config?.layout === "full" ? this._config.entity : undefined));
  private _grid = new GridSnapper(this);
  private _full = new FullCard(this);
  private _pager = new Pager(this, {
    card: "ha-card.full",
    body: ".full-body:not(.detail)",
    items: ".demand, .panel, .modes, .room, .control-note, .heading",
    pinned: [".top", ".main", ".hint"],
  });
  private _detailSize = new ResizeObserver(() => fitDetail(this, this._detail?.card ?? null));

  constructor() {
    super();
    new RowSize(this);
  }

  static getConfigElement(): HTMLElement {
    return document.createElement(HV_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): HvacCardConfig {
    const found = Object.values(hass.states).find((item) => isHvac(hass, item));
    return { type: `custom:${HV_CARD_TAG}`, ...(found ? { entity: found.entity_id } : {}) };
  }

  setConfig(config: HvacCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && domainOf(String(config.entity)) !== "sensor") {
      throw new Error("'entity' must be the sensor of an HVAC controller");
    }
    this._draft = null;
    this._detail = null;
    this._config = { layout: "full", ...config };
  }

  getCardSize(): number {
    return { full: 8, tile: 2, row: 1 }[this._config?.layout ?? "full"] ?? 8;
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

  connectedCallback(): void {
    super.connectedCallback();
    this._detailSize.observe(this);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._grid.disconnect();
    this._detailSize.disconnect();
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has("hass") && this._detail) this._detail.card.hass = this.hass;
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || this._detail || !changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    if (old.services !== this.hass.services) return true;
    const id = this._config?.entity;
    if (!id) return false;
    const stateObj = this.hass.states[id];
    if (old.states[id] !== stateObj) return true;
    return !!stateObj && roomEntities(this.hass, stateObj).some((room) => old.states[room] !== this.hass!.states[room]);
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has("_detail")) {
      this.removeAttribute("fixed-height");
      fitDetail(this, this._detail?.card ?? null);
    }
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    this._grid.update(
      this.renderRoot.querySelector<HTMLElement>("ha-card.full"),
      this.renderRoot.querySelector<HTMLElement>(".full-body"),
    );
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _degrees(value: number | null): string {
    return value === null ? "–" : `${formatNumber(this.hass, value, 1)}°`;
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

  /** An opened room fills the dialog around the card, which then has its name and buttons. */
  dialogPage(): DialogPage | undefined {
    if (!this._detail) return undefined;
    const { card, room } = this._detail;
    return (
      card.dialogPage?.() ?? { title: room.name, entity: room.entityId, log: card.log, back: () => this._show(null) }
    );
  }

  private _show(room: HvacRoom | null): void {
    if (room?.entityId) {
      const card = document.createElement(RC_CARD_TAG) as RoomCard;
      card.setConfig({
        type: `custom:${RC_CARD_TAG}`,
        entity: room.entityId,
        layout: "full",
        name: room.name,
        ...(this._config!.activity_log === false ? { activity_log: false } : {}),
      });
      card.toggleAttribute("in-dialog", this.hasAttribute("in-dialog"));
      card.hass = this.hass;
      this._detail = { card, room };
    } else this._detail = null;
    dialogPageChanged(this);
  }

  // --- Render ------------------------------------------------------------------------

  private _mode(view: HvacView): string {
    if (!view.available) return this._t("lo_unavailable");
    return view.mode ? this._t(MODE_NAMES[view.mode]) : "–";
  }

  private _hint(view: HvacView): string {
    return view.available ? (view.hint?.what.map((key) => this._t(key)).join(" · ") ?? "") : "";
  }

  private _icon(view: HvacView) {
    const icon = view.isHeating ? MODE_ICONS.heating : view.isCooling ? MODE_ICONS.cooling : "mdi:hvac";
    return html`<ha-icon
      class="icon ${view.isHeating ? "heat" : view.isCooling ? "cool" : ""}"
      .icon=${icon}
    ></ha-icon>`;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const { entity, layout } = this._config;
    const stateObj = entity ? this.hass.states[entity] : undefined;
    if (!entity || !stateObj) {
      return html`<ha-card
        ><div class="missing">${entity ? `${this._t("cc_missing")}: ${entity}` : this._t("hv_missing")}</div></ha-card
      >`;
    }
    const view = hvacView(this.hass, stateObj);
    const name = composeName(this.hass, entity, this._config.name, () =>
      String(stateObj.attributes.friendly_name ?? entity),
    );
    if (layout === "tile" || layout === "row") return this._renderSmall(view, name, layout);
    return html`<ha-card
        class="full ${view.available ? "" : "unavailable"}"
        @pointerdown=${this._pager.pointerdown}
        @pointerup=${this._pager.pointerup}
        @click=${this._pager.click}
      >
        <div class="full-body ${this._detail ? "detail" : ""}">
          ${this._detail ? this._renderDetail(this._detail.card, name) : this._renderMain(stateObj, view, name)}
        </div>
        ${this._pager.template()}
      </ha-card>
      ${this.log.template()}`;
  }

  private _renderDetail(card: RoomCard, name: string) {
    return html`${this.hasAttribute("in-dialog")
      ? nothing
      : html`<div class="detail-bar">
          <button class="back" aria-label=${this._t("lc_back")} @click=${() => this._show(null)}>
            <ha-icon icon="mdi:chevron-left"></ha-icon>
          </button>
          <span>${name}</span>
        </div>`}${card}`;
  }

  private _renderMain(stateObj: HassEntityState, view: HvacView, name: string) {
    const id = stateObj.entity_id;
    const hint = this._hint(view);
    const controls = this._config!.controls !== false;
    return html`
      <div class="top">
        <button class="header" @click=${this._moreInfo}>${name}</button>
        ${this.log.button(name)}
      </div>
      <button class="main" @click=${this._moreInfo}>${this._icon(view)}<span>${this._mode(view)}</span></button>
      ${hint
        ? html`<div class="hint" role="status">
            <span>${hint}</span>${view.hint?.why ? html`<span class="why">${this._t(view.hint.why)}</span>` : nothing}
          </div>`
        : nothing}
      <div class="list">
        ${view.heating.shown || view.cooling.shown
          ? html`<div class="demand">
              ${this._renderDemand(view.heating, "heat", view.threshold)}
              ${this._renderDemand(view.cooling, "cool", view.threshold)}
            </div>`
          : nothing}
        ${controls && view.mode ? this._renderModes(id, view) : nothing} ${this._renderOutdoor(stateObj, view, controls)}
        ${this._config!.rooms === false ? nothing : this._renderRooms(hvacRooms(this.hass!, stateObj), view)}
      </div>
      ${this._notes.template()}
    `;
  }

  /** What the rooms ask for, per square metre as Loxone counts it, with the mark from where the controller acts. */
  private _renderDemand(demand: HvacDemand, kind: "heat" | "cool", threshold: number | null) {
    if (!demand.shown) return nothing;
    const value = demand.percent === null ? null : percent(demand.percent);
    return html`<div class="bar ${kind} ${demand.active ? "active" : ""} ${demand.blocked ? "blocked" : ""}">
      <ha-icon .icon=${MODE_ICONS[kind === "heat" ? "heating" : "cooling"]}></ha-icon>
      <span class="bar-name">${this._t(kind === "heat" ? "hv_heat_demand" : "hv_cool_demand")}</span>
      <span class="time">${value === null ? "–" : `${value} %`}</span>
      <div class="track">
        <div class="fill" style="width: ${value ?? 0}%"></div>
        ${threshold && threshold < 100
          ? html`<div
              class="threshold"
              style="inset-inline-start: ${threshold}%"
              title=${this._t("hv_threshold", { value: formatNumber(this.hass, threshold, 0) })}
            ></div>`
          : nothing}
      </div>
    </div>`;
  }

  private _renderModes(id: string, view: HvacView) {
    const timer = view.timer
      ? view.timer === "unlimited"
        ? this._t("hv_timer")
        : this._t("hv_timer_until", { time: formatUntil(this.hass, view.timer) })
      : view.byLogic.mode
        ? this._t("hv_by_logic")
        : "";
    return html`<div class="modes">
      <div class="chips" role="radiogroup" aria-label=${this._t("lx_hvac_mode")}>
        ${view.modes.map(
          (mode) => html`<button
            class="chip ${mode === view.mode ? "current" : ""}"
            role="radio"
            aria-checked=${mode === view.mode ? "true" : "false"}
            ?disabled=${!view.canSetMode}
            @click=${() => {
              if (mode !== view.mode) this._call(modeCall(id, mode));
            }}
          >
            <ha-icon .icon=${MODE_ICONS[mode]}></ha-icon><span>${this._t(MODE_NAMES[mode])}</span>
          </button>`,
        )}
      </div>
      ${timer ? html`<div class="note">${timer}</div>` : nothing}
    </div>`;
  }

  private _renderOutdoor(stateObj: HassEntityState, view: HvacView, controls: boolean) {
    // Without an outdoor temperature in use the limits do nothing.
    if (!view.outdoorMode && view.outdoor === null) return nothing;
    const { heating, cooling } = { heating: view.mode !== "cooling", cooling: view.mode !== "heating" };
    return html`<div class="panel">
      <div class="line">
        <span class="stack">
          <span>${this._t("hv_outdoor")}</span>
          ${view.outdoorMode ? html`<span class="small">${this._t(OUTDOOR[view.outdoorMode])}</span>` : nothing}
        </span>
        <span class="time strong">${this._degrees(view.outdoor)}</span>
      </div>
      ${heating && view.modes.includes("heating") ? this._renderLimit(stateObj, view, "maximum_heating", controls) : nothing}
      ${cooling && view.modes.includes("cooling") ? this._renderLimit(stateObj, view, "minimum_cooling", controls) : nothing}
    </div>`;
  }

  private _renderLimit(stateObj: HassEntityState, view: HvacView, field: HvacLimit, controls: boolean) {
    const value = view.limits[field];
    if (value === null) return nothing;
    const label = this._t(field === "maximum_heating" ? "hv_no_heating_above" : "hv_no_cooling_below");
    const reached = view.zone === (field === "maximum_heating" ? "top" : "bottom");
    const row = html`<span>${label}</span><span class="time ${reached ? "reached" : ""}">${this._degrees(value)}</span>`;
    if (!controls || !view.canSetLimit[field]) {
      return html`<div class="line" title=${view.byLogic.limits[field] ? this._t("hv_by_logic") : nothing}>${row}</div>`;
    }
    const draft = this._draft?.field === field ? this._draft : null;
    if (!draft) {
      return html`<button class="line" aria-expanded="false" @click=${() => (this._draft = { field, value })}>${row}</button>`;
    }
    const { min, max } = limitRange(stateObj, field);
    const step = (by: number) => () =>
      (this._draft = { field, value: Math.min(max, Math.max(min, draft.value + by * LIMIT_STEP)) });
    return html`<button class="line" aria-expanded="true" @click=${() => (this._draft = null)}>${row}</button>
      <div class="edit" role="group" aria-label=${label}>
        <button class="step" aria-label=${this._t("hv_lower")} ?disabled=${draft.value <= min} @click=${step(-1)}>
          <ha-icon icon="mdi:minus"></ha-icon>
        </button>
        <span class="draft" role="status">${this._degrees(draft.value)}</span>
        <button class="step" aria-label=${this._t("hv_higher")} ?disabled=${draft.value >= max} @click=${step(1)}>
          <ha-icon icon="mdi:plus"></ha-icon>
        </button>
        <button
          class="confirm"
          @click=${() => {
            this._draft = null;
            if (draft.value !== stateObj.attributes[LIMITS[field]]) {
              this._call(limitCall(stateObj.entity_id, field, draft.value));
            }
          }}
        >
          ${this._t("hv_save")}
        </button>
      </div>`;
  }

  /** Those that ask first: cooling while it cools, else heat. */
  private _renderRooms(rooms: HvacRoom[], view: HvacView) {
    const wanted: Array<[number, StringKey]> = [
      [1, "hv_heat_demand"],
      [-1, "hv_cool_demand"],
    ];
    if (view.isCooling && !view.isHeating) wanted.reverse();
    return [...wanted, [0, "hv_no_demand"] as [number, StringKey]].map(([demand, title]) => {
      const members = rooms.filter((room) => room.demand === demand);
      if (!members.length) return nothing;
      return html`<div class="heading" role="heading" aria-level="3">${this._t(title)}</div>
        ${members.map((room) => this._renderRoom(room))}`;
    });
  }

  private _renderRoom(room: HvacRoom) {
    const content = html`<span class="stack">
        <span class="room-name">${room.name}</span>
        ${room.target === null
          ? nothing
          : html`<span class="small">${this._t("hv_target", { value: this._degrees(room.target) })}</span>`}
      </span>
      ${room.temperature === null ? nothing : html`<span class="time strong">${this._degrees(room.temperature)}</span>`}`;
    const kind = room.demand > 0 ? "heat" : room.demand < 0 ? "cool" : "";
    if (!room.entityId) return html`<div class="room ${kind}">${content}</div>`;
    return html`<button class="room ${kind} ${room.available ? "" : "unavailable"}" @click=${() => this._show(room)}>
      ${content}<ha-icon icon="mdi:chevron-right"></ha-icon>
    </button>`;
  }

  private _renderSmall(view: HvacView, name: string, layout: "tile" | "row") {
    const status = this._hint(view) || this._mode(view);
    const outdoor =
      view.outdoor === null ? nothing : html`<span class="outside">${this._degrees(view.outdoor)}</span>`;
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
          ? html`<div class="head">${this._icon(view)}<span class="small">${name}</span></div>
              <div class="foot"><span class="status">${status}</span>${outdoor}</div>`
          : html`${this._icon(view)}
              <div class="text">
                <span class="small">${name}</span>
                <span class="status">${status}</span>
              </div>
              ${outdoor}`}
      </ha-card>
      ${this._full.template()}
    `;
  }

  static styles = [
    css`
      :host {
        display: block;
        height: 100%;
        --lx-green: #69c350;
        --lx-heat: #f0803c;
        --lx-cool: #4aa3e0;
        --lx-control-bg: rgba(0, 0, 0, 0.3);
        --lx-surface-2: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
      }
      :host([light-theme]) {
        --lx-heat: #c75a16;
        --lx-cool: #1f78b4;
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
      .unavailable .status,
      .unavailable .main,
      .room.unavailable {
        opacity: 0.5;
      }
      .small,
      .status,
      .header,
      .room-name {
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
      .status {
        font-weight: 700;
      }
      .icon {
        color: var(--secondary-text-color);
      }
      .icon.heat {
        color: var(--lx-heat);
      }
      .icon.cool {
        color: var(--lx-cool);
      }

      .full {
        container-type: inline-size;
        padding: 12px 16px 14px;
      }
      .full-body {
        display: flow-root;
      }
      button {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .top,
      .detail-bar {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .header {
        flex: 1;
        min-height: 36px;
        line-height: 36px;
        font-size: 1.15em;
      }
      .detail-bar {
        margin-bottom: 8px;
      }
      .back {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: var(--lx-surface-2);
      }
      /* The opened room is a page of this card, not a card in it. */
      .detail {
        --ha-card-border-width: 0px;
        --ha-card-box-shadow: none;
        --ha-card-background: transparent;
      }
      .full:has(.detail) {
        padding-inline: 0;
      }
      .detail .detail-bar {
        padding: 0 16px;
      }
      .main {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        width: 100%;
        margin: 6px 0 2px;
        font-size: 1.15em;
        font-weight: 700;
        --lx-icon: 26px;
      }
      .hint {
        display: flex;
        flex-direction: column;
        text-align: center;
        margin-bottom: 4px;
      }
      .why {
        font-size: 0.9em;
        color: var(--secondary-text-color);
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-top: 10px;
      }
      .demand,
      .panel {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px 14px;
        border-radius: 10px;
        background: var(--lx-surface-2);
      }
      .panel {
        gap: 0;
        padding: 2px 14px;
      }
      .bar {
        display: grid;
        grid-template-columns: auto 1fr auto;
        align-items: center;
        gap: 6px 8px;
        --mdc-icon-size: 20px;
        --lx-bar: var(--lx-heat);
      }
      .bar.cool {
        --lx-bar: var(--lx-cool);
      }
      .bar.active ha-icon {
        color: var(--lx-bar);
      }
      .bar.active .bar-name {
        font-weight: 600;
      }
      .bar.blocked .bar-name,
      .bar.blocked ha-icon {
        color: var(--secondary-text-color);
      }
      .bar-name {
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .track {
        grid-column: 1 / -1;
        position: relative;
        height: 8px;
        border-radius: 4px;
        background: var(--lx-control-bg);
      }
      .fill {
        height: 100%;
        border-radius: 4px;
        background: var(--lx-bar);
      }
      .bar.blocked .fill {
        background: var(--secondary-text-color);
      }
      .threshold {
        position: absolute;
        top: -3px;
        bottom: -3px;
        width: 2px;
        margin-inline-start: -1px;
        border-radius: 1px;
        background: var(--primary-text-color);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .chip {
        flex: 1 1 64px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        min-width: 0;
        padding: 8px 4px;
        border-radius: 10px;
        background: var(--lx-control-bg);
        text-align: center;
        font-size: 0.9em;
        --mdc-icon-size: 22px;
      }
      .chip.current {
        background: color-mix(in srgb, var(--lx-green) 25%, transparent);
        font-weight: 600;
      }
      .chip:disabled {
        cursor: default;
      }
      .chip:disabled:not(.current) {
        opacity: 0.4;
      }
      .note {
        margin-top: 6px;
        text-align: center;
        font-size: 0.9em;
        color: var(--secondary-text-color);
      }
      .line {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        width: 100%;
        min-height: 44px;
      }
      .line + .line,
      .edit + .line {
        border-top: 1px solid var(--divider-color);
      }
      .stack {
        flex: 1;
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .time {
        flex: none;
        color: var(--secondary-text-color);
        font-variant-numeric: tabular-nums;
      }
      .time.strong,
      .time.reached {
        color: var(--primary-text-color);
        font-weight: 600;
      }
      .edit {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-bottom: 10px;
      }
      .step {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 44px;
        height: 40px;
        border-radius: 10px;
        background: var(--lx-control-bg);
      }
      .step:disabled {
        opacity: 0.4;
        cursor: default;
      }
      .draft {
        flex: 1;
        text-align: center;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .confirm {
        padding: 10px 16px;
        border-radius: 10px;
        background: var(--lx-green);
        color: #000;
        font-weight: 600;
      }
      .heading {
        margin-top: 6px;
        font-size: 0.9em;
        font-weight: 600;
        color: var(--secondary-text-color);
      }
      .room {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 48px;
        padding: 4px 8px 4px 14px;
        border-radius: 10px;
        border-inline-start: 3px solid transparent;
        background: var(--lx-surface-2);
        --mdc-icon-size: 20px;
      }
      .room.heat {
        border-inline-start-color: var(--lx-heat);
      }
      .room.cool {
        border-inline-start-color: var(--lx-cool);
      }
      .room ha-icon {
        color: var(--secondary-text-color);
      }
      /* The dialog has the name and the log button. */
      :host([in-dialog]) .top {
        display: none;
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
      .head,
      .foot {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        min-width: 0;
        flex: none;
      }
      .head {
        align-items: flex-start;
        min-height: var(--lx-icon);
      }
      .row {
        align-items: center;
        gap: 12px;
        padding: 0 14px;
      }
      .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .outside {
        flex: none;
        color: var(--secondary-text-color);
        font-variant-numeric: tabular-nums;
      }
      .missing {
        padding: 16px;
        color: var(--secondary-text-color);
      }
    `,
    rowSizeStyles,
    iconStyles,
    css`
      :host([row-size="xs"]) .row .status {
        display: none;
      }
    `,
    pagerStyles,
    notesStyles,
    activityLogStyles,
    fullCardStyles,
    noTapZoom,
  ];
}
