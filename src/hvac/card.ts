import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { ActivityLog, activityLogStyles } from "../activity-log/log";
import { domainOf, type ServiceCall } from "../control/model";
import { dialogPageChanged, type DialogPage, type PagedCard } from "../dialog/dialog";
import { fitDetail } from "../fit-detail";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { GridSnapper } from "../grid";
import { iconStyles } from "../icon-size";
import { narrowTileStyles, tileTextStyles } from "../tile-text";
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
  type HvacZone,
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

/** The pages behind the first one, as in the Loxone app. */
type Page = "limits" | "rooms" | "modes";
const PAGES: Record<Page, StringKey> = { limits: "hv_limits_title", rooms: "hv_rooms", modes: "hv_mode" };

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
    _page: { state: true },
    _about: { state: true },
    _draft: { state: true },
    _detail: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view). */
  layout?: string;
  private _config?: HvacCardConfig;
  private _page: Page | null = null;
  /** What the demand of the rooms means is shown. */
  private _about = false;
  /** The rows of the rooms, by room controller. */
  private _rows = new Map<string, RoomCard>();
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
    items: ".gauges, .actions, .mode-line, .note, .zone, .modes, .heading, .room, .room-row, .control-note",
    pinned: [".top", ".hint"],
    heading: ".heading",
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
    this._page = null;
    this._rows.clear();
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
    if (changed.has("_page")) this._pager.show(this._page ?? "");
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || this._detail || this._page === "rooms" || !changed.has("hass") || changed.size > 1) return true;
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
    if (!this._detail) {
      return this._page ? { title: this._t(PAGES[this._page]), back: () => this._go(null) } : undefined;
    }
    const { card, room } = this._detail;
    return (
      card.dialogPage?.() ?? { title: room.name, entity: room.entityId, log: card.log, back: () => this._show(null) }
    );
  }

  private _go(page: Page | null): void {
    this._page = page;
    this._draft = null;
    if (page !== "rooms") this._rows.clear();
    dialogPageChanged(this);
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
          ${this._detail
            ? html`${this._renderBar(name, () => this._show(null))}${this._detail.card}`
            : this._page
              ? html`${this._renderBar(this._t(PAGES[this._page]), () => this._go(null))}${this._renderPage(this._page, stateObj, view)}`
              : this._renderMain(view, name)}
        </div>
        ${this._pager.template()}
      </ha-card>
      ${this.log.template()}`;
  }

  /** The way back from a page; in a dialog its header has it. */
  private _renderBar(title: string, back: () => void) {
    return this.hasAttribute("in-dialog")
      ? nothing
      : html`<div class="detail-bar">
          <button class="back" aria-label=${this._t("lc_back")} @click=${back}>
            <ha-icon icon="mdi:chevron-left"></ha-icon>
          </button>
          <span>${title}</span>
        </div>`;
  }

  private get _controls(): boolean {
    return this._config!.controls !== false;
  }

  private _renderMain(view: HvacView, name: string) {
    const hint = view.available ? this._hint(view) : this._t("lo_unavailable");
    const demand = view.heating.shown || view.cooling.shown;
    const limits = this._controls && view.zones.length > 0;
    const rooms = this._config!.rooms !== false && view.rooms > 0;
    return html`
      <div class="top">
        <button class="header" @click=${this._moreInfo}>${name}</button>
        ${this.log.button(name)}
      </div>
      ${hint
        ? html`<div class="hint" role="status">
            <ha-icon icon="mdi:information-outline"></ha-icon>
            <span class="stack"
              ><span>${hint}</span>${view.available && view.hint?.why ? html`<span>${this._t(view.hint.why)}</span>` : nothing}</span
            >
          </div>`
        : nothing}
      ${view.outdoorMode || view.outdoor !== null || demand
        ? html`<div class="gauges">${this._renderOutdoor(view)}${demand ? this._renderDemands(view) : nothing}</div>`
        : nothing}
      ${this._about && demand ? html`<div class="note">${this._t("hv_demand_about")}</div>` : nothing}
      ${limits || rooms
        ? html`<div class="actions">
            ${limits ? html`<button class="action" @click=${() => this._go("limits")}>${this._t("hv_edit_limits")}</button>` : nothing}
            ${rooms ? html`<button class="action" @click=${() => this._go("rooms")}>${this._t("hv_all_rooms")}</button>` : nothing}
          </div>`
        : nothing}
      ${this._renderRunning("hv_emergency", view.emergency)} ${this._renderRunning("hv_fan", view.fan)}
      ${view.mode ? this._renderModeLine(view) : nothing} ${this._notes.template()}
    `;
  }

  private _renderPage(page: Page, stateObj: HassEntityState, view: HvacView) {
    if (page === "limits") return this._renderLimits(stateObj, view);
    if (page === "modes") return this._renderModes(stateObj.entity_id, view);
    return this._renderRooms(hvacRooms(this.hass!, stateObj), view);
  }

  /** What is allowed in a zone; struck out what is not. */
  private _allowed(zone: HvacZone) {
    return html`<span class="allowed">
      ${zone.cool === undefined
        ? nothing
        : html`<ha-icon class=${zone.cool ? "cool" : ""} .icon=${zone.cool ? "mdi:snowflake" : "mdi:snowflake-off"}></ha-icon>`}
      ${zone.heat === undefined
        ? nothing
        : html`<ha-icon class=${zone.heat ? "heat" : ""} .icon=${zone.heat ? "mdi:fire" : "mdi:fire-off"}></ha-icon>`}
    </span>`;
  }

  /** The outdoor temperature beside its zone; the zones are equally high, as in the app. */
  private _renderOutdoor(view: HvacView) {
    if (!view.outdoorMode && view.outdoor === null) return nothing;
    const active = view.zones.find((zone) => zone.active);
    return html`<div class="gauge">
      <div class="gauge-title">${this._t("hv_outdoor")}</div>
      <div class="gauge-sub">${view.outdoorMode ? this._t(OUTDOOR[view.outdoorMode]) : nothing}</div>
      ${active
        ? html`<div class="scale">
            ${view.zones.map(
              (zone) => html`<div class="segment ${this._zoneClass(zone)} ${zone.active ? "active" : ""}">
                <div class="now">${zone.active ? html`${this._allowed(zone)}<b>${this._degrees(view.outdoor)}</b>` : nothing}</div>
                <div class="strip"></div>
                <div class="mark">${zone.below ? html`<span>${this._degrees(view.limits[zone.below])}</span>` : nothing}</div>
              </div>`,
            )}
          </div>`
        : html`<div class="scale only"><b>${this._degrees(view.outdoor)}</b></div>`}
    </div>`;
  }

  private _zoneClass(zone: HvacZone): string {
    return zone.heat && zone.cool ? "both" : zone.heat ? "warm" : zone.cool ? "cold" : "none";
  }

  /** What the rooms ask for, per square metre as Loxone counts it, with the mark from where the controller acts. */
  private _renderDemands(view: HvacView) {
    return html`<div class="gauge">
      <div class="gauge-title">${this._t("hv_rooms")}</div>
      <button class="gauge-sub" aria-expanded=${this._about ? "true" : "false"} @click=${() => (this._about = !this._about)}>
        <span>${this._t("hv_demand_per")}</span><ha-icon icon="mdi:information-outline"></ha-icon>
      </button>
      <div class="columns">
        ${this._renderDemand(view.cooling, "cool", view.threshold)} ${this._renderDemand(view.heating, "heat", view.threshold)}
      </div>
    </div>`;
  }

  private _renderDemand(demand: HvacDemand, kind: "heat" | "cool", threshold: number | null) {
    if (!demand.shown) return nothing;
    const value = demand.percent === null ? null : percent(demand.percent);
    const icon = kind === "heat" ? (demand.blocked ? "mdi:fire-off" : "mdi:fire") : demand.blocked ? "mdi:snowflake-off" : "mdi:snowflake";
    const mark = threshold !== null && threshold > 0 && threshold < 100;
    return html`<div
      class="column ${kind} ${demand.active ? "active" : ""}"
      role="meter"
      aria-label=${this._t(kind === "heat" ? "hv_heat_demand" : "hv_cool_demand")}
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow=${value ?? nothing}
    >
      <div class="fill" style="height: ${value ?? 0}%"></div>
      <ha-icon .icon=${icon}></ha-icon>
      <span class="percent">${value === null ? "–" : `${value} %`}</span>
      ${mark
        ? html`<div class="threshold" style="bottom: ${threshold}%" title=${this._t("hv_threshold", { value: formatNumber(this.hass, threshold, 0) })}>
            <span>${formatNumber(this.hass, threshold, 0)} %</span>
          </div>`
        : nothing}
    </div>`;
  }

  /** Why the mode can not be chosen: a timer, or logic. */
  private _modeNote(view: HvacView) {
    const text = view.timer
      ? view.timer === "unlimited"
        ? this._t("hv_timer")
        : this._t("hv_timer_until", { time: formatUntil(this.hass, view.timer) })
      : view.byLogic.mode
        ? this._t("hv_by_logic")
        : "";
    return text ? html`<div class="note">${text}</div>` : nothing;
  }

  /** The fan or the emergency heating while it runs, and until when. */
  private _renderRunning(label: StringKey, running: HvacView["fan"]) {
    if (!running) return nothing;
    const { until } = running;
    const text =
      until === "unlimited" ? this._t("hv_until_off") : until ? this._t("hv_until", { time: formatUntil(this.hass, until) }) : this._t("lc_on");
    return html`<div class="mode-line"><span>${this._t(label)}</span><span class="value">${text}</span></div>`;
  }

  private _renderModeLine(view: HvacView) {
    const row = html`<span>${this._t("hv_mode")}</span><span class="value">${this._mode(view)}</span>`;
    return html`${this._controls && view.canSetMode
      ? html`<button class="mode-line" @click=${() => this._go("modes")}>${row}<ha-icon icon="mdi:chevron-right"></ha-icon></button>`
      : html`<div class="mode-line">${row}</div>`}
    ${this._modeNote(view)}`;
  }

  private _renderModes(id: string, view: HvacView) {
    return html`<div class="modes" role="radiogroup" aria-label=${this._t("hv_mode")}>
        ${view.modes.map((mode) => {
          const current = mode === view.mode;
          return html`<button
            class="mode ${current ? "current" : ""}"
            role="radio"
            aria-checked=${current ? "true" : "false"}
            ?disabled=${!view.canSetMode}
            @click=${() => {
              if (!current) this._call(modeCall(id, mode));
            }}
          >
            <ha-icon .icon=${current ? "mdi:check-circle-outline" : "mdi:circle-outline"}></ha-icon>
            <span>${this._t(MODE_NAMES[mode])}</span>
          </button>`;
        })}
      </div>
      ${this._modeNote(view)}`;
  }

  /** The zones from the warmest to the coldest, with the limits between them. */
  private _renderLimits(stateObj: HassEntityState, view: HvacView) {
    return html`<div class="zones">
      ${view.zones.map((zone, index) => {
        const field = this._limitIn(view, index);
        return html`<div class="zone ${this._zoneClass(zone)} ${zone.active ? "active" : ""} ${zone.below ? "" : "last"}">
          <div class="zone-text">
            ${this._allowed(zone)} ${field ? this._renderLimit(stateObj, view, field) : zone.heat === zone.cool
              ? html`<span>${this._t(zone.heat ? "hv_both_allowed" : "hv_none_allowed")}</span>`
              : nothing}
          </div>
          <div class="strip"></div>
          <div class="zone-now">
            ${zone.active
              ? html`<span class="small wrap">${view.outdoorMode ? this._t(OUTDOOR[view.outdoorMode]) : this._t("hv_outdoor")}</span
                  ><b>${this._degrees(view.outdoor)}</b>`
              : nothing}
          </div>
        </div>`;
      })}
    </div>`;
  }

  private _limitIn({ zones }: HvacView, index: number): HvacLimit | undefined {
    const [{ below: first }] = zones;
    // A limit alone stands in the zone that it closes.
    if (zones.length === 2) return index === (first === "maximum_heating" ? 0 : 1) ? first : undefined;
    return [first, undefined, zones[1].below][index];
  }

  private _renderLimit(stateObj: HassEntityState, view: HvacView, field: HvacLimit) {
    const value = view.limits[field]!;
    const label = this._t(field === "maximum_heating" ? "hv_no_heating_above" : "hv_no_cooling_below");
    const text = html`<span>${label}</span>`;
    if (!this._controls || !view.canSetLimit[field]) {
      return html`${text}<b>${this._degrees(value)}</b>${view.byLogic.limits[field]
          ? html`<span class="small wrap">${this._t("hv_by_logic")}</span>`
          : nothing}`;
    }
    const draft = this._draft?.field === field ? this._draft : null;
    if (!draft) {
      return html`${text}<button class="limit" aria-label="${label} ${this._degrees(value)}" @click=${() => (this._draft = { field, value })}>
          <b>${this._degrees(value)}</b><ha-icon icon="mdi:square-edit-outline"></ha-icon>
        </button>`;
    }
    const { min, max } = limitRange(stateObj, field);
    const step = (by: number) => () =>
      (this._draft = { field, value: Math.min(max, Math.max(min, draft.value + by * LIMIT_STEP)) });
    return html`${text}
      <div class="edit" role="group" aria-label=${label}>
        <button class="step" aria-label=${this._t("hv_lower")} ?disabled=${draft.value <= min} @click=${step(-1)}>
          <ha-icon icon="mdi:minus"></ha-icon>
        </button>
        <b class="draft" role="status">${this._degrees(draft.value)}</b>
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
    return html`<div class="list">
      ${[...wanted, [0, "hv_no_demand"] as [number, StringKey]].map(([demand, title]) => {
        const members = rooms.filter((room) => room.demand === demand);
        if (!members.length) return nothing;
        return html`<div class="heading" role="heading" aria-level="3">${this._t(title)}</div>
          ${members.map((room) => this._renderRoom(room))}`;
      })}
    </div>`;
  }

  /** A room as its room controller's row, with − and +; a tap beside the buttons opens it here. */
  private _renderRoom(room: HvacRoom) {
    if (this._controls && room.entityId && room.available) {
      return html`<div
        class="room-row"
        @click=${{
          capture: true,
          handleEvent: (ev: Event) => {
            const path = ev.composedPath();
            const inside = path.slice(0, path.indexOf(ev.currentTarget as EventTarget));
            if (inside.some((item) => item instanceof HTMLElement && item.matches("button, dialog, [popover]"))) return;
            ev.stopPropagation();
            this._show(room);
          },
        }}
      >
        ${this._row(room)}
      </div>`;
    }
    const content = html`<span class="stack">
        <span class="room-name">${room.name}</span>
        ${room.target === null
          ? nothing
          : html`<span class="small">${this._t("hv_target", { value: this._degrees(room.target) })}</span>`}
      </span>
      ${room.temperature === null ? nothing : html`<span class="value">${this._degrees(room.temperature)}</span>`}`;
    if (!room.entityId) return html`<div class="room">${content}</div>`;
    return html`<button class="room ${room.available ? "" : "unavailable"}" @click=${() => this._show(room)}>
      ${content}<ha-icon icon="mdi:chevron-right"></ha-icon>
    </button>`;
  }

  private _row(room: HvacRoom): RoomCard {
    let row = this._rows.get(room.entityId!);
    if (!row) {
      row = document.createElement(RC_CARD_TAG) as RoomCard;
      row.setConfig({ type: `custom:${RC_CARD_TAG}`, entity: room.entityId, layout: "row", name: room.name });
      this._rows.set(room.entityId!, row);
    }
    row.hass = this.hass;
    return row;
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
          ? html`<div class="head">${this._icon(view)}</div>
              <div class="tile-text"><span class="small">${name}</span><div class="foot"><span class="status">${status}</span>${outdoor}</div></div>`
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
      .unavailable .gauges,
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
      .hint {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-top: 6px;
        padding: 10px 14px;
        border-radius: 10px;
        background: var(--lx-surface-2);
        --mdc-icon-size: 22px;
      }
      .stack {
        flex: 1;
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      b {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      ha-icon.heat {
        color: var(--lx-heat);
      }
      ha-icon.cool {
        color: var(--lx-cool);
      }

      .gauges {
        --hv-gauge: 200px;
        display: flex;
        gap: 12px;
        margin-top: 14px;
      }
      /* Lower on a card with pages, so that the first one can hold it. */
      :host([paged]) .gauges {
        --hv-gauge: clamp(80px, calc(var(--pager-room, 400px) - 165px), 200px);
        margin-top: 10px;
      }
      :host([paged]) .gauge-sub {
        display: none;
      }
      .gauge {
        flex: 1 1 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
      }
      .gauge-title {
        font-weight: 600;
        font-size: 1.1em;
      }
      .gauge-sub {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 40px;
        margin-bottom: 8px;
        font-size: 0.85em;
        line-height: 1.25;
        text-wrap: balance;
        color: var(--secondary-text-color);
        --mdc-icon-size: 16px;
      }
      .scale {
        width: 100%;
        height: var(--hv-gauge);
        display: flex;
        flex-direction: column;
      }
      .scale.only {
        align-items: center;
        justify-content: center;
        font-size: 1.6em;
      }
      .segment {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: 1fr 16px 1fr;
      }
      .strip {
        --top: var(--lx-heat);
        --end: var(--lx-heat);
        background: linear-gradient(var(--top), var(--end));
        opacity: 0.35;
      }
      .active > .strip {
        opacity: 1;
      }
      .cold > .strip {
        --top: var(--lx-cool);
        --end: var(--lx-cool);
      }
      .both > .strip {
        --top: var(--lx-cool);
      }
      .none > .strip {
        --top: var(--secondary-text-color);
        --end: var(--secondary-text-color);
      }
      .segment:first-child > .strip,
      .zone:first-child > .strip {
        border-start-start-radius: 8px;
        border-start-end-radius: 8px;
      }
      .segment:last-child > .strip,
      .zone:last-child > .strip {
        border-end-start-radius: 8px;
        border-end-end-radius: 8px;
      }
      .now {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        min-width: 0;
        font-size: 1.05em;
      }
      .active > .now,
      .active > .zone-now {
        background: linear-gradient(to left, transparent, var(--lx-surface-2) 60%);
        border-start-start-radius: 10px;
        border-end-start-radius: 10px;
      }
      .active > .zone-now {
        background: linear-gradient(to right, transparent, var(--lx-surface-2) 60%);
        border-radius: 0 10px 10px 0;
      }
      .allowed {
        display: inline-flex;
        gap: 4px;
        color: var(--secondary-text-color);
        --mdc-icon-size: 20px;
      }
      .mark {
        position: relative;
        font-size: 0.85em;
        color: var(--secondary-text-color);
        font-variant-numeric: tabular-nums;
      }
      .mark span {
        position: absolute;
        bottom: 0;
        inset-inline-start: 6px;
        transform: translateY(50%);
        white-space: nowrap;
      }
      .mark span::before {
        content: "";
        display: inline-block;
        width: 7px;
        height: 2px;
        margin-inline-end: 6px;
        vertical-align: middle;
        background: currentColor;
      }

      .columns {
        display: flex;
        justify-content: center;
        gap: 6px;
        height: var(--hv-gauge);
      }
      .column {
        position: relative;
        width: 46px;
        height: 100%;
        border-radius: 8px;
        background: var(--lx-surface-2);
        --mdc-icon-size: 22px;
        --bar: var(--secondary-text-color);
      }
      .column.active {
        --bar: var(--lx-heat);
      }
      .column.cool.active {
        --bar: var(--lx-cool);
      }
      .column .fill {
        position: absolute;
        inset: auto 0 0;
        border-radius: 8px;
        background: color-mix(in srgb, var(--bar) 55%, transparent);
      }
      .column ha-icon {
        position: absolute;
        top: 8px;
        left: 12px;
        color: var(--secondary-text-color);
      }
      .column.active ha-icon {
        color: var(--primary-text-color);
      }
      .percent {
        position: absolute;
        inset: auto 0 6px;
        font-size: 0.95em;
        font-variant-numeric: tabular-nums;
      }
      :host([paged]) .percent {
        bottom: 28px;
      }
      .threshold {
        position: absolute;
        inset-inline: 4px;
        height: 2px;
        margin-bottom: -1px;
        border-radius: 1px;
        background: var(--primary-text-color);
      }
      .threshold span {
        position: absolute;
        inset-inline-start: calc(100% + 10px);
        top: 50%;
        transform: translateY(-50%);
        font-size: 0.8em;
        white-space: nowrap;
      }
      .column:first-child:not(:last-child) .threshold span {
        inset-inline: auto calc(100% + 10px);
      }
      @container (max-width: 330px) {
        .threshold span {
          display: none;
        }
      }

      .actions {
        display: flex;
        gap: 12px;
        margin-top: 14px;
      }
      .action {
        flex: 1 1 0;
        min-width: 0;
        min-height: 44px;
        padding: 6px 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 10px;
        background: var(--lx-surface-2);
        text-align: center;
        font-weight: 600;
      }
      .mode-line {
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        min-height: 48px;
        margin-top: 12px;
        padding: 0 14px;
        border-radius: 10px;
        background: var(--lx-surface-2);
        --mdc-icon-size: 22px;
      }
      .value {
        flex: none;
        margin-inline-start: auto;
        color: var(--secondary-text-color);
        font-variant-numeric: tabular-nums;
      }
      .note {
        margin-top: 8px;
        text-align: center;
        font-size: 0.9em;
        color: var(--secondary-text-color);
        white-space: pre-line;
      }

      .modes {
        display: flex;
        flex-direction: column;
        padding: 4px 0;
        border-radius: 10px;
        background: var(--lx-surface-2);
      }
      .mode {
        display: flex;
        align-items: center;
        gap: 14px;
        min-height: 48px;
        padding: 0 14px;
        --mdc-icon-size: 26px;
      }
      .mode.current ha-icon {
        color: var(--lx-green);
      }
      .mode:disabled {
        cursor: default;
      }
      .mode:disabled:not(.current) {
        opacity: 0.4;
      }

      .zones {
        display: flow-root;
      }
      .zone {
        display: grid;
        grid-template-columns: 1fr 32px 1fr;
        min-height: 120px;
      }
      .zone > .strip {
        opacity: 1;
      }
      .zone:first-child > .strip {
        border-start-start-radius: 16px;
        border-start-end-radius: 16px;
      }
      .zone:last-child > .strip {
        border-end-start-radius: 16px;
        border-end-end-radius: 16px;
      }
      .zone-text,
      .zone-now {
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 4px;
        min-width: 0;
        padding: 10px 12px 10px 4px;
      }
      .zone:not(.last) .zone-text {
        border-bottom: 1px solid var(--divider-color);
      }
      .zone-now {
        align-items: flex-end;
        padding: 10px 10px 10px 4px;
        text-align: end;
      }
      .zone-now b {
        font-size: 1.6em;
      }
      .zone-text > b,
      .limit b {
        font-size: 1.2em;
      }
      .small.wrap {
        white-space: normal;
        overflow: visible;
        overflow-wrap: anywhere;
      }
      .limit {
        display: flex;
        align-items: center;
        align-self: flex-start;
        gap: 10px;
        min-height: 36px;
        --mdc-icon-size: 22px;
      }
      .edit {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .step {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 40px;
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
      }
      .confirm {
        flex: 1 1 100%;
        padding: 9px 12px;
        border-radius: 10px;
        background: var(--lx-green);
        color: #000;
        font-weight: 600;
        text-align: center;
      }

      .list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .heading {
        margin-top: 4px;
        font-size: 0.9em;
        font-weight: 600;
        color: var(--secondary-text-color);
      }
      .room,
      .room-row {
        height: 60px;
        border-radius: 10px;
        background: var(--lx-surface-2);
      }
      .room {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        padding: 0 8px 0 14px;
        --mdc-icon-size: 20px;
      }
      .room-row {
        --ha-card-border-width: 0px;
        --ha-card-box-shadow: none;
        --ha-card-background: transparent;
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
    tileTextStyles,
    css`
      :host([row-size="xs"]) .row .status {
        display: none;
      }
    `,
    pagerStyles,
    notesStyles,
    activityLogStyles,
    fullCardStyles,
    narrowTileStyles,
    css`
      :host([tile-size]) .tile .outside {
        display: none;
      }
    `,
    noTapZoom,
  ];
}
