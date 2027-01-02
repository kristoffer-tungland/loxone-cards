import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { ActivityLog, activityLogStyles } from "../activity-log/log";
import { ControlNotes, notesStyles } from "../notes/notes";
import { Dialog, dialogButton, dialogPageChanged, type DialogPage } from "../dialog/dialog";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import {
  decimalSign,
  formatKw,
  formatMinutes,
  formatNumber,
  formatTime,
  formatUntil,
  formatWeekdayTime,
  hourUnit,
  localize,
  type StringKey,
} from "../localize";
import { GridSnapper } from "../grid";
import { Pager, pagerStyles } from "../pager";
import { closedByButton, showFrom } from "../popover";
import { RowSize } from "../row-size";
import { composeName, type NameConfig } from "../name";
import type { HomeAssistant, LovelaceCardConfig } from "../types";
import {
  OVERRIDE_REASON,
  ROOM_CONTROLLER_MODEL,
  buildRoomView,
  heatingShare,
  humidityLevel,
  minutesToTarget,
  modeSegments,
  samplesFromHistory,
  staysApart,
  stepLimit,
  splitTemperature,
  stepTarget,
  automaticMode,
  supportsEndTime,
  supportsOperatingMode,
  temperatureTrend,
  type LimitSide,
  type RoomView,
  type RunningMode,
  type Sample,
} from "./model";
// Registers the element, which the types alone do not.
import "./modes";
import { OPERATING, type ModesPage, type RoomAction, type TemperatureChange } from "./modes";
import { DAY_MINUTES, restOfDay } from "./schedule";
import { editableDays, supportsScheduleEdit, supportsScheduleModes, type DayData, type EntryEdit } from "./schedule-edit";
import "./schedule-form";
import { SCHEDULE_LIST_TAG, type LoxoneRoomScheduleList } from "./schedule-list";
import "./schedule-modes";
import { SCHEDULE_TAG, clock, periodColor, periodLabel, type CalendarPosition, type LoxoneRoomSchedule } from "./schedule-view";
import { TemperatureChanges, storedValues, supportsTemperatures, temperatureRows, type StoredValues, type TemperatureKey } from "./temperatures";

export const RC_CARD_TAG = "loxone-room-controller-card";
export const RC_EDITOR_TAG = "loxone-room-controller-card-editor";

export interface RoomControllerCardConfig extends LovelaceCardConfig {
  entity?: string;
  /** A string or composed parts, like the built-in cards (default: the area). */
  name?: NameConfig;
  heating_power?: string;
  heating_energy?: string;
  show_insights?: boolean;
  /** `full` (default), `tile` (like the Loxone favourites) or `row` (like a Loxone room list). */
  layout?: "full" | "tile" | "row";
  /** Older spelling of `layout: tile`. */
  compact?: boolean;
  hours?: number;
  /** Full layout: the button for the control's activity log (default; needs PyLoxone 0.15.0). */
  activity_log?: boolean;
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
}

const REFRESH_MS = 5 * 60 * 1000;
const SEND_DELAY_MS = 1200;
/** How long a mode waits for the controller to leave "off" before it is dropped. */
const WAIT_FOR_AUTO_MS = 10_000;
/** How long − / + stay on the same limit after a tap. */
const KEEP_SIDE_MS = 60_000;
const DAY_MS = 24 * 3_600_000;

const LIMIT_LABELS: Record<LimitSide, StringKey> = { min: "lx_label_min", max: "lx_label_max" };

const REASON_KEYS: Record<string, StringKey> = {
  [OVERRIDE_REASON.presence]: "reason_presence",
  [OVERRIDE_REASON.comfort]: "reason_comfort",
  [OVERRIDE_REASON.eco]: "reason_eco",
  [OVERRIDE_REASON.ecoPlus]: "reason_ecoplus",
  [OVERRIDE_REASON.heatUp]: "reason_heatup",
  [OVERRIDE_REASON.coolDown]: "reason_cooldown",
  [OVERRIDE_REASON.source]: "reason_source",
  [OVERRIDE_REASON.manual]: "reason_manual",
  [OVERRIDE_REASON.pause]: "reason_pause",
  [OVERRIDE_REASON.coolingForbidden]: "reason_cooling_forbidden",
  [OVERRIDE_REASON.heatingForbidden]: "reason_heating_forbidden",
  [OVERRIDE_REASON.noCooling]: "reason_no_cooling",
  [OVERRIDE_REASON.noHeating]: "reason_no_heating",
  [OVERRIDE_REASON.locked]: "bl_locked",
  [OVERRIDE_REASON.lowRequest]: "hv_little_demand",
  [OVERRIDE_REASON.otherMode]: "reason_other_mode",
  [OVERRIDE_REASON.offline]: "reason_offline",
  [OVERRIDE_REASON.otherThanCentral]: "reason_other_than_central",
  [OVERRIDE_REASON.airInactive]: "reason_air_inactive",
  [OVERRIDE_REASON.acCentral]: "reason_ac_central",
  [OVERRIDE_REASON.acUnit]: "reason_ac_unit",
  [OVERRIDE_REASON.tooWarm]: "hv_too_warm",
  [OVERRIDE_REASON.tooCold]: "hv_too_cold",
  [OVERRIDE_REASON.heatingDisabled]: "hv_heating_disabled",
  [OVERRIDE_REASON.coolingDisabled]: "hv_cooling_disabled",
  [OVERRIDE_REASON.acSilent]: "reason_ac_silent",
};

/** Colour of a timer mode on the day bar, by its position in the controller's list. */
const MODE_COLORS = ["var(--lx-green)", "var(--lx-eco)", "var(--lx-protect)", "var(--lx-other)"];
// Loxone shows a fixed setpoint (a temperature set by hand) in yellow.
const FIXED_COLOR = "var(--lx-fixed)";

const HVAC_ICONS: Record<string, string> = {
  auto: "mdi:thermostat-auto",
  heat: "mdi:fire",
  cool: "mdi:snowflake",
  heat_cool: "mdi:sun-snowflake-variant",
  off: "mdi:power",
};

const HVAC_KEYS: Record<string, StringKey> = {
  auto: "lx_hvac_auto",
  heat: "lx_hvac_heat",
  cool: "lx_hvac_cool",
  heat_cool: "lx_hvac_heat_cool",
  off: "rc_off",
};

const MODES_TITLES: Record<ModesPage, StringKey> = {
  modes: "lx_modes",
  temperatures: "rm_temperatures",
  schedule: "rc_schedule",
  operating: "ro_title",
};

/** Auto first and off last, like Home Assistant's own mode menu. */
const HVAC_ORDER = ["auto", "heat", "cool", "heat_cool", "off"];
const hvacOrder = (mode: string) => {
  const index = HVAC_ORDER.indexOf(mode);
  return index < 0 ? HVAC_ORDER.length - 1 : index;
};

const startOfDay = (now: number) => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export class LoxoneRoomControllerCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
    _pending: { state: true },
    _samples: { state: true },
    _energyToday: { state: true },
    _menuOpen: { state: true },
    _modesOpen: { state: true },
    _modesPage: { state: true },
    _edit: { state: true },
    _asList: { state: true },
    _day: { state: true },
    _removing: { state: true },
    // Set by Home Assistant: "grid" when the card sits in a sections view.
    layout: { attribute: false },
  };

  layout?: string;
  private _grid = new GridSnapper(this);
  private _full = new FullCard(this);

  readonly log = new ActivityLog(this, () => (this._config?.activity_log === false ? undefined : this._config?.entity));
  private _notes = new ControlNotes(this, () => (this._config?.layout === "full" ? this._config.entity : undefined));
  private _pager = new Pager(this, {
    card: "ha-card.full",
    body: ".full-body",
    items: ".hero, .pills, .alert, .reason, .control, .section-title, .tile, .control-note",
    pinned: [".room"],
    heading: ".section-title",
  });

  constructor() {
    super();
    new RowSize(this);
  }

  hass?: HomeAssistant;
  private _config?: RoomControllerCardConfig;
  private _pending?: number;
  /** The limit changed last, kept in view for a while in a room with two. */
  private _side?: { entity: string; side: LimitSide; expires: number };
  private _samples: Sample[] = [];
  private _energyToday: number | null = null;
  private _menuOpen: "hvac" | "preset" | null = null;
  private _modesOpen = false;
  private _modesPage: ModesPage = "modes";
  /** The schedule was opened from the day bar, not from the mode menu. */
  private _firstPage: ModesPage = "modes";
  /** A page of the calendar: the period in the form, or the operating modes. */
  private _edit: EntryEdit | "modes" | null = null;
  /** Where the calendar was before the form. */
  private _calendarAt: CalendarPosition | null = null;
  /** The schedule as a list instead, and its operating mode; null for today. */
  private _asList = false;
  private _day: number | null = null;
  /** The bin of the list is on. */
  private _removing = false;
  /** The mode menu, unless the card is in a dialog itself. */
  private _modesDialog = new Dialog(this, "modes", () => this._modesClosed());
  /** Sent as soon as the controller is in automatic mode. */
  private _waiting?: { action: RoomAction; entity: string; expires: number };
  private _temperatures = new TemperatureChanges(
    // Home Assistant shows a refused action itself.
    (entity_id, setting, value) => this.hass?.callService?.("loxone", "set_temperature_setting", { entity_id, setting, value }),
    () => this.requestUpdate(),
  );
  private _sendTimer?: number;
  private _refreshTimer?: number;
  private _loadedFor?: string;

  static getConfigElement(): HTMLElement {
    return document.createElement(RC_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): RoomControllerCardConfig {
    const entity = Object.values(hass.entities).find(
      (entry) =>
        entry.entity_id.startsWith("climate.") &&
        entry.device_id &&
        hass.devices[entry.device_id]?.model === ROOM_CONTROLLER_MODEL,
    )?.entity_id;
    return { type: `custom:${RC_CARD_TAG}`, ...(entity ? { entity } : {}) };
  }

  setConfig(config: RoomControllerCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && !String(config.entity).startsWith("climate.")) {
      throw new Error("'entity' must be a climate entity");
    }
    const changed = config.entity !== this._config?.entity || config.hours !== this._config?.hours;
    this._config = { show_insights: true, hours: 24, ...config };
    if (changed) {
      this._loadedFor = undefined;
      this._samples = [];
    }
  }

  getCardSize(): number {
    if (this._layout() === "tile") return 2;
    if (this._layout() === "row") return 1;
    return 7 + (this._config?.show_insights ? 3 : 0);
  }

  getGridOptions() {
    const layout = this._layout();
    // Same cells as the built-in cards: a tile card is 6 columns and one row
    // (56 px), two rows (120 px) with a feature; a thermostat card is 12 wide.
    if (layout === "row") return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
    if (layout === "tile") return { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
    return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
  }

  connectedCallback(): void {
    super.connectedCallback();
    this._refreshTimer = window.setInterval(() => this._loadHistory(true), REFRESH_MS);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._refreshTimer);
    window.clearTimeout(this._sendTimer);
    this._temperatures.flush();
    this._grid.disconnect();
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || !changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || !this._config?.entity) return true;
    const view = this._view();
    const ids = [
      this._config.entity,
      this._config.heating_power,
      ...Object.values(view?.siblings ?? {}),
    ].filter(Boolean) as string[];
    return old.locale !== this.hass.locale || old.services !== this.hass.services || ids.some((id) => old.states[id] !== this.hass!.states[id]);
  }

  protected willUpdate(): void {
    const entity = this._config?.entity;
    const state = entity ? this.hass?.states[entity] : undefined;
    if (state) this._temperatures.confirm(state.entity_id, storedValues(state.attributes));
  }

  protected updated(): void {
    this.toggleAttribute("fills-dialog", this.hasAttribute("in-dialog") && this._scheduleShown() && !this._asList);
    this._sendWaiting();
    // The full card follows its content; in a sections view it ends on a grid line.
    this._grid.update(
      this.shadowRoot?.querySelector<HTMLElement>("ha-card.full"),
      this.shadowRoot?.querySelector<HTMLElement>(".full-body"),
    );
    if (this.hass && this._config?.entity && this._loadedFor !== this._config.entity) {
      this._loadedFor = this._config.entity;
      this._loadHistory(false);
    }
  }

  private async _loadHistory(refresh: boolean): Promise<void> {
    const hass = this.hass;
    const config = this._config;
    if (!hass?.callWS || !config?.entity || this._layout() !== "full") return;
    if (refresh && !this.isConnected) return;
    const now = Date.now();
    // Enough for the history window and for today's mode bar.
    const from = Math.min(now - (config.hours ?? 24) * 3_600_000, startOfDay(now));
    try {
      const result = await hass.callWS<Record<string, Array<Record<string, never>>>>({
        type: "history/history_during_period",
        start_time: new Date(from).toISOString(),
        entity_ids: [config.entity],
        minimal_response: false,
        no_attributes: false,
        significant_changes_only: false,
      });
      this._samples = samplesFromHistory(result[config.entity] ?? []);
      if (config.heating_energy && config.show_insights) {
        const stats = await hass.callWS<{ change?: number | null }>({
          type: "recorder/statistic_during_period",
          statistic_id: config.heating_energy,
          calendar: { period: "day" },
          types: ["change"],
          units: { energy: "kWh" },
        });
        this._energyToday = typeof stats.change === "number" ? stats.change : null;
      }
    } catch (err) {
      // History is a nice-to-have; the controls keep working without it.
      console.debug("loxone-room-controller-card: no history", err);
    }
  }

  private _view(): RoomView | undefined {
    if (!this.hass || !this._config?.entity) return undefined;
    const entity = this._config.entity;
    const reported = storedValues(this.hass.states[entity]?.attributes ?? {});
    const side = this._side?.entity === entity && Date.now() < this._side.expires ? this._side.side : undefined;
    return buildRoomView(this.hass, entity, { stored: this._temperatures.values(entity, reported), side });
  }

  /** The stored temperatures as they are shown: with the changes under way. */
  private _stored(view: RoomView): StoredValues {
    return this._temperatures.values(view.entityId, storedValues(this.hass!.states[view.entityId].attributes));
  }

  /** Samples with the live state appended, so trends follow without a reload. */
  private _liveSamples(view: RoomView): Sample[] {
    const now = Date.now();
    const live: Sample = {
      t: now,
      current: view.current,
      target: view.target,
      heating: view.activity === "heating",
      mode: view.hvacMode === "off" ? "off" : view.presetMode,
      hvac: view.hvacMode,
    };
    return [...this._samples.filter((s) => s.t < now), live];
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _temp(value: number | null, decimals = 1): string {
    return value === null ? "–" : `${formatNumber(this.hass, value, decimals)}°`;
  }

  /** 26°.7 the way Loxone writes it: big whole degrees, small decimal. */
  private _bigTemp(value: number | null, cls: string) {
    if (value === null) return html`<span class=${cls}><span class="whole">–</span></span>`;
    const { whole, decimal } = splitTemperature(value);
    return html`<span class=${cls}
      ><span class="whole">${whole}</span><span class="deg">°</span><span class="decimal"
        >${decimalSign(this.hass)}${decimal}</span
      ></span
    >`;
  }

  private _moreInfo(entityId: string | undefined, view?: "history" | "logbook"): void {
    if (!entityId) return;
    this.dispatchEvent(
      new CustomEvent("hass-more-info", {
        detail: { entityId, ...(view ? { view } : {}) },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** Another entity than the room's own, of which the card shows all but the history. */
  private _openEntity(entityId: string | undefined): void {
    if (entityId === this._config!.entity) this._moreInfo(entityId);
    else this._full.openEntity(entityId);
  }

  /** A tap on a small layout: the full card, or Home Assistant's dialog. */
  private _openFull(entityId: string | undefined, name: string): void {
    if (this._config!.opens === "more-info") this._moreInfo(entityId);
    else this._full.open(this._config!, entityId, name);
  }

  private _call(service: string, data: Record<string, unknown>): void {
    this.hass?.callService?.("climate", service, { entity_id: this._config!.entity, ...data });
  }

  /** What − or + does now: a new stored temperature, a new target, or nothing. */
  private _step(view: RoomView, direction: 1 | -1): { key: TemperatureKey; value: number } | { target: number } | null {
    const target = this._pending ?? view.target;
    if (view.hvacMode === "off" || target === null) return null;
    // As in the app: the limit of the running mode is stored.
    if (view.limits && supportsTemperatures(this.hass!, view.entityId)) return stepLimit(view, this._stored(view), direction);
    const next = stepTarget(view, target + direction * view.step);
    // Home Assistant takes both limits or none.
    if (view.limits && (view.limits.min === null || view.limits.max === null || !staysApart(view.limits, next))) return null;
    return { target: next };
  }

  private _nudge(view: RoomView, direction: 1 | -1): void {
    const step = this._step(view, direction);
    if (!step) return;
    if (view.limits) this._side = { entity: view.entityId, side: view.limits.side, expires: Date.now() + KEEP_SIDE_MS };
    if ("key" in step) {
      this._temperatures.set(view.entityId, step.key, step.value);
      return;
    }
    this._pending = step.target;
    window.clearTimeout(this._sendTimer);
    this._sendTimer = window.setTimeout(() => {
      const temperature = this._pending;
      this._pending = undefined;
      if (temperature === undefined) return;
      const live = this._view();
      // A fixed setpoint with an end keeps its end; Home Assistant's own service would not change it.
      if (live?.runningMode === "fixed" && live.automatic && live.until && supportsEndTime(this.hass!, live.entityId)) {
        this._loxone({ service: "set_fixed_setpoint", data: { temperature, until: new Date(live.until).toISOString() } });
        return;
      }
      if (live?.limits) {
        const { min, max, side } = live.limits;
        this._call("set_temperature", { target_temp_low: side === "min" ? temperature : min, target_temp_high: side === "max" ? temperature : max });
        return;
      }
      this._call("set_temperature", { temperature });
    }, SEND_DELAY_MS);
  }

  private _loxone(action: RoomAction): void {
    // Home Assistant shows a refused action itself.
    this.hass?.callService?.("loxone", action.service, { entity_id: this._config!.entity, ...action.data })?.catch(() => undefined);
  }

  /** A choice from the mode menu. A mode with an end needs an automatic operating mode to return to. */
  private _startAction(ev: CustomEvent<RoomAction>): void {
    ev.stopPropagation();
    this._closeModes();
    this._waiting = undefined;
    const action = ev.detail;
    const view = this._view();
    if (!view) return;
    if (action.service === "off") {
      this._call("set_hvac_mode", { hvac_mode: "off" });
    } else if (action.service === "return_to_schedule" && (view.hvacMode === "off" || view.manual)) {
      this._makeAutomatic(view);
    } else if (action.service === "return_to_schedule" || action.service === "set_operating_mode" || view.automatic || (view.manual && !action.data.until)) {
      this._loxone(action);
    } else {
      this._waiting = { action, entity: view.entityId, expires: Date.now() + WAIT_FOR_AUTO_MS };
      this._makeAutomatic(view);
    }
  }

  /** On the schedule, and still heating or cooling only where the room does. */
  private _makeAutomatic(view: RoomView): void {
    if (supportsOperatingMode(this.hass!, view.entityId)) {
      this._loxone({ service: "set_operating_mode", data: { mode: automaticMode(view) } });
    } else if (view.manual) this._loxone({ service: "return_to_schedule", data: {} });
    else this._call("set_hvac_mode", { hvac_mode: "auto" });
  }

  private _sendWaiting(): void {
    const waiting = this._waiting;
    if (!waiting) return;
    if (waiting.entity !== this._config?.entity || Date.now() > waiting.expires) this._waiting = undefined;
    else if (this._view()?.automatic) {
      this._waiting = undefined;
      this._loxone(waiting.action);
    }
  }

  /** "until 22:00" for a running override with an end. */
  private _untilText(view: RoomView): string | null {
    return view.until === null ? null : this._t("rm_until", { time: formatUntil(this.hass, new Date(view.until)) });
  }

  private _withUntil(view: RoomView, text: string): string {
    const until = this._untilText(view);
    return until ? `${text} ${until}` : text;
  }

  private _modeLabel(mode: string | null): string {
    if (mode === "off") return this._t("rc_off");
    if (mode === "schedule") return this._t("rc_schedule");
    // No timer mode while a temperature is set by hand.
    return mode ?? this._t("lx_fixed");
  }

  private _modeColor(view: RoomView, mode: string | null, running?: RunningMode): string {
    if (mode === "off") return "var(--lx-off)";
    if (mode === null) return FIXED_COLOR;
    let index = view.presetModes.indexOf(mode);
    // PyLoxone leaves the list out while the room is off.
    if (index < 0 && running) index = ["comfort", "eco", "building_protection"].indexOf(running);
    return MODE_COLORS[index >= 0 ? Math.min(index, MODE_COLORS.length - 1) : MODE_COLORS.length - 1];
  }

  private _toggleMenu(menu: "hvac" | "preset"): void {
    this._menuOpen = this._menuOpen === menu ? null : menu;
  }

  private _hvacLabel(mode: string): string {
    const key = HVAC_KEYS[mode];
    return key ? this._t(key) : mode;
  }

  private _selectHvac(mode: string): void {
    this._menuOpen = null;
    this._call("set_hvac_mode", { hvac_mode: mode });
  }

  /** Timer modes, then off: the choices of the small layouts' mode menu. */
  private _modeChoices(view: RoomView): string[] {
    if (!view.available) return [];
    const modes = view.presetModes.filter((m) => m !== "paused_door_window");
    if (view.hvacModes.includes("off")) modes.push("off");
    return modes;
  }

  /** The mode line of the tile and row; it opens the mode menu. */
  private _modeButton(view: RoomView, status: { icon: string; tone: string; text: string }) {
    const choices = this._modeChoices(view);
    const timed = supportsEndTime(this.hass!, view.entityId);
    return html`<button
      class="compact-status mode-button ${status.tone}"
      aria-haspopup=${timed ? "dialog" : "listbox"}
      ?disabled=${!choices.length}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        if (timed) this._openModes();
        else this._openModePopover(ev);
      }}
    >
      <ha-icon icon=${status.icon}></ha-icon>
      <span>${status.text}</span>
      ${choices.length ? html`<ha-icon class="mode-chevron" icon="mdi:chevron-down"></ha-icon>` : nothing}
    </button>`;
  }

  /**
   * The mode menu of the small layouts, without end times. It is a popover in the browser's top
   * layer, so the card's clipping and the grid around it cannot cut it off.
   */
  private _modePopover(view: RoomView) {
    if (supportsEndTime(this.hass!, view.entityId)) return nothing;
    const current = view.hvacMode === "off" ? "off" : view.presetMode;
    return html`<div class="mode-popover menu" popover="auto" role="listbox" aria-label=${this._t("lx_modes")}>
      ${this._modeChoices(view).map(
        (m) => html`<button
          class="menu-item ${m === current ? "selected" : ""}"
          role="option"
          aria-selected=${m === current ? "true" : "false"}
          @click=${(ev: Event) => {
            ev.stopPropagation();
            this.shadowRoot?.querySelector<HTMLElement>(".mode-popover")?.hidePopover?.();
            this._selectMode(view, m);
          }}
        >
          <ha-icon icon=${this._modeIcon(view, m)} class=${`menu-mode ${this._modeTone(view, m)}`}></ha-icon>
          ${this._shortMode(m)}
        </button>`,
      )}
    </div>`;
  }

  /** The modes with an end time (PyLoxone 0.15.0 and newer), for every layout. */
  private _renderModes(view: RoomView) {
    const small = this._layout() !== "full";
    const operating = supportsOperatingMode(this.hass!, view.entityId);
    const temperatures = supportsTemperatures(this.hass!, view.entityId)
      ? this._stored(view)
      : undefined;
    return html`<loxone-room-modes
      ?dark=${this.hass?.themes?.darkMode ?? false}
      .hass=${this.hass}
      .view=${view}
      .page=${this._modesPage}
      .offerOff=${small && !operating}
      .offerOperating=${small && operating}
      .temperatures=${temperatures}
      .hasSchedule=${view.schedule !== null}
      .temperaturesFailed=${this._temperatures.failed(view.entityId)}
      @room-action=${this._startAction}
      @modes-page=${(ev: CustomEvent<ModesPage>) => this._goModes(ev.detail)}
      @temperature-change=${(ev: CustomEvent<TemperatureChange>) =>
        this._temperatures.set(view.entityId, ev.detail.key, ev.detail.value)}
    ></loxone-room-modes>`;
  }

  /** Newer PyLoxone versions can change the schedule. */
  private _canEdit(view: RoomView): boolean {
    return this._scheduleShown() && supportsScheduleEdit(this.hass!, view.entityId) && editableDays(view.schedule!).length > 0;
  }

  /** The form for a period, the operating modes, or back to the calendar or the list with null. */
  private _editEntry(edit: EntryEdit | "modes" | null): void {
    this._edit = edit;
    this._goModes("schedule");
  }

  private _calendar = () => this.shadowRoot?.querySelector<LoxoneRoomSchedule>(SCHEDULE_TAG);
  private _list = () => this.shadowRoot?.querySelector<LoxoneRoomScheduleList>(SCHEDULE_LIST_TAG);

  private _showList(asList: boolean): void {
    this._calendarAt = this._calendar()?.position() ?? this._calendarAt;
    this._asList = asList;
    this._goModes("schedule");
  }

  private _toggleRemoving = (): void => {
    this._removing = !this._removing;
    if (this.hasAttribute("in-dialog")) dialogPageChanged(this);
  };

  /** The buttons in the header of the calendar and the list. */
  private _scheduleActions(view: RoomView): unknown {
    const editable = this._canEdit(view);
    if (this._asList) {
      return html`${editable ? dialogButton("mdi:plus", this._t("rs_new"), () => this._list()?.startEdit()) : nothing}
      ${dialogButton("mdi:calendar-week", this._t("sc_calendar"), () => this._showList(false))}
      ${editable ? dialogButton("mdi:delete-outline", this._t("sc_delete"), this._toggleRemoving, this._removing) : nothing}`;
    }
    return html`${editable && supportsScheduleModes(this.hass!, view.entityId)
      ? dialogButton("mdi:cog-outline", this._t("rs_modes"), () => {
          this._calendarAt = this._calendar()?.position() ?? null;
          this._editEntry("modes");
        })
      : nothing}
    ${editable ? dialogButton("mdi:plus", this._t("rs_new"), () => this._calendar()?.startEdit()) : nothing}
    ${dialogButton("mdi:menu", this._t("sc_list"), () => this._showList(true))}`;
  }

  private _saveModes = async (modes: number[]): Promise<void> => {
    await this.hass!.callService!("loxone", "set_schedule_modes", { entity_id: this._config!.entity, modes }, undefined, false);
    if (this._edit === "modes") this._editEntry(null);
  };

  /** Resolves once the Miniserver has it, and goes back to the calendar or the list unless the form was left. */
  private _saveSchedule = async (days: DayData[]): Promise<void> => {
    const edit = this._edit;
    await this.hass!.callService!("loxone", "set_schedule", { entity_id: this._config!.entity, days }, undefined, false);
    if (edit && this._edit === edit) this._editEntry(null);
  };

  /** A page of the dialog around the card, or a dialog of its own. */
  private _openModes(page: ModesPage = "modes"): void {
    this._menuOpen = null;
    this._modesOpen = true;
    this._firstPage = page;
    this._calendarAt = null;
    this._day = null;
    this._goModes(page);
    if (!this.hasAttribute("in-dialog")) this._modesDialog.open();
  }

  private _goModes(page: ModesPage): void {
    this._modesPage = page;
    this._removing = false;
    // It opens as the calendar again.
    if (page !== "schedule") this._asList = false;
    if (this.hasAttribute("in-dialog")) dialogPageChanged(this);
    else this._modesDialog.focus();
  }

  /** In the dialog around the card. */
  dialogPage(): DialogPage | undefined {
    if (!this._modesOpen) return undefined;
    if (this._formShown()) return { back: this._modesBack, title: this._formTitle() };
    const view = this._scheduleShown() ? this._view() : undefined;
    return { back: this._modesBack, ...(view ? { title: this._scheduleTitle(view), actions: this._scheduleActions(view) } : {}) };
  }

  private _modesBack = (): void => {
    if (this._edit) this._editEntry(null);
    else if (this._hasModesBack()) this._goModes("modes");
    else this._closeModes();
  };

  /** A page that was opened from the mode menu. */
  private _hasModesBack(): boolean {
    return this._modesPage !== this._firstPage;
  }

  /** A mode was chosen, or back to the card. */
  private _closeModes(): void {
    if (this.hasAttribute("in-dialog")) {
      this._modesClosed();
      dialogPageChanged(this);
    } else this._modesDialog.close();
  }

  private _modesClosed(): void {
    this._modesOpen = false;
    this._modesPage = "modes";
    this._edit = null;
    this._asList = false;
    this._removing = false;
    this._temperatures.clearFailed();
  }

  /** The calendar, which fills the dialog, or the list. */
  private _scheduleShown(): boolean {
    return this._modesOpen && !this._edit && this._modesPage === "schedule" && !!this._view()?.schedule;
  }

  private _formShown(): boolean {
    return this._modesOpen && !!this._edit && !!this._view()?.schedule;
  }

  private _formTitle(): string {
    if (this._edit === "modes") return this._t("rs_modes");
    return this._t(this._edit!.original ? "rs_edit" : "rs_new");
  }

  private _renderForm(view: RoomView) {
    if (this._edit === "modes") {
      return html`<loxone-room-schedule-modes .hass=${this.hass} .schedule=${view.schedule} .save=${this._saveModes}></loxone-room-schedule-modes>`;
    }
    return html`<loxone-room-schedule-form
      ?dark=${this.hass?.themes?.darkMode ?? false}
      .hass=${this.hass}
      .view=${view}
      .rows=${temperatureRows(this._stored(view), view.hvacModes)}
      .edit=${this._edit}
      .save=${this._saveSchedule}
    ></loxone-room-schedule-form>`;
  }

  private _scheduleTitle(view: RoomView): string {
    return `${composeName(this.hass!, view.entityId, this._config!.name, () => view.name)} · ${this._t("rc_schedule")}`;
  }

  private _renderSchedule(view: RoomView) {
    const rows = temperatureRows(this._stored(view), view.hvacModes);
    const editable = this._canEdit(view);
    if (this._asList) {
      return html`<loxone-room-schedule-list
        .hass=${this.hass}
        .schedule=${view.schedule}
        .rows=${rows}
        .editable=${editable}
        .day=${this._day}
        .removing=${this._removing}
        .save=${this._saveSchedule}
        @choose-day=${(ev: CustomEvent<number>) => (this._day = ev.detail)}
        @edit-entry=${(ev: CustomEvent<{ edit: EntryEdit }>) => this._editEntry(ev.detail.edit)}
      ></loxone-room-schedule-list>`;
    }
    return html`<loxone-room-schedule
      fills-dialog
      .hass=${this.hass}
      .schedule=${view.schedule}
      .rows=${rows}
      .editable=${editable}
      .at=${this._calendarAt}
      .save=${editable ? this._saveSchedule : undefined}
      @edit-entry=${(ev: CustomEvent<{ edit: EntryEdit; at: CalendarPosition }>) => {
        this._calendarAt = ev.detail.at;
        this._editEntry(ev.detail.edit);
      }}
    ></loxone-room-schedule>`;
  }

  private _renderModesDialog(view: RoomView, name: string) {
    if (!this._modesOpen) return nothing;
    if (this._formShown()) {
      return this._modesDialog.template({
        title: this._formTitle(),
        back: this._modesBack,
        body: html`<div class="lx-dialog-body modes-page">${this._renderForm(view)}</div>`,
      });
    }
    if (this._scheduleShown()) {
      return this._modesDialog.template({
        title: this._scheduleTitle(view),
        actions: this._scheduleActions(view),
        back: this._hasModesBack() ? this._modesBack : undefined,
        body: html`<div class="lx-dialog-body ${this._asList ? "modes-page" : ""}">${this._renderSchedule(view)}</div>`,
      });
    }
    return this._modesDialog.template({
      title: name,
      back: this._hasModesBack() ? this._modesBack : undefined,
      body: html`<div class="lx-dialog-body modes-page">${this._renderModesPage(view)}</div>`,
    });
  }

  private _renderModesPage(view: RoomView) {
    return html`<div class="lx-dialog-heading" role="heading" aria-level="2">
        ${this._t(MODES_TITLES[this._modesPage])}
      </div>
      ${this._renderModes(view)}`;
  }

  private _modePopoverElement(): HTMLElement | null {
    return this.shadowRoot?.querySelector<HTMLElement>(".mode-popover") ?? null;
  }

  private _keepOnScreen(): void {
    const popover = this._modePopoverElement();
    if (!popover) return;
    const menu = popover.getBoundingClientRect();
    if (menu.bottom > window.innerHeight - 8) {
      popover.style.top = `${Math.max(8, Math.round(window.innerHeight - 8 - menu.height))}px`;
    }
    if (menu.right > window.innerWidth - 8) {
      popover.style.left = `${Math.max(8, Math.round(window.innerWidth - 8 - menu.width))}px`;
    }
  }

  private _openModePopover(ev: Event): void {
    const button = ev.currentTarget as HTMLElement;
    const popover = this._modePopoverElement();
    if (!popover?.showPopover || closedByButton(button, popover)) return;
    const rect = button.getBoundingClientRect();
    popover.style.left = `${Math.round(rect.left)}px`;
    popover.style.top = `${Math.round(rect.bottom + 4)}px`;
    showFrom(button, popover);
    // Open upwards when there is no room below.
    const menu = popover.getBoundingClientRect();
    if (menu.bottom > window.innerHeight - 8) {
      popover.style.top = `${Math.max(8, Math.round(rect.top - menu.height - 4))}px`;
    }
    this._keepOnScreen();
  }

  private _selectMode(view: RoomView, mode: string): void {
    this._menuOpen = null;
    const auto = view.hvacModes.includes("auto") ? "auto" : view.hvacModes.find((m) => m !== "off");
    if (mode === "off") {
      this._call("set_hvac_mode", { hvac_mode: "off" });
      return;
    }
    if (view.hvacMode === "off" && auto) this._call("set_hvac_mode", { hvac_mode: auto });
    this._call("set_preset_mode", { preset_mode: mode });
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const view = this._view();
    if (!view) {
      return html`<ha-card><div class="missing">${this._t("rc_missing")}</div></ha-card>`;
    }
    const name = composeName(this.hass, view.entityId, this._config.name, () => view.name);
    const layout = this._layout();
    if (layout === "tile") return this._renderCompact(view, name);
    if (layout === "row") return this._renderRow(view, name);
    return this._renderFull(view, name);
  }

  // --- Compact tile -------------------------------------------------------------

  private _layout(): "full" | "tile" | "row" {
    const layout = this._config?.layout;
    if (layout === "tile" || layout === "row" || layout === "full") return layout;
    return this._config?.compact ? "tile" : "full";
  }

  /** Mode line of the small layouts: icon, tone and text. */
  private _smallStatus(view: RoomView): { icon: string; tone: string; text: string } {
    // Nothing is known of the mode then; without a name it would pass for a fixed setpoint.
    if (!view.available) return { icon: "mdi:cloud-off-outline", tone: "unavailable", text: this._t("lo_unavailable") };
    const mode = view.hvacMode === "off" ? "off" : view.presetMode;
    const target = this._pending ?? view.target;
    return view.loadShedding
      ? { icon: "mdi:power-plug-off", tone: "critical", text: this._t("rc_load_shedding") }
      : view.windowOpen
        ? { icon: "mdi:window-open-variant", tone: "warning", text: this._t("rc_window") }
        : this._changing(view)
          ? { icon: "mdi:target", tone: "", text: `${view.limits ? `${this._t(LIMIT_LABELS[view.limits.side])} ` : ""}→ ${this._temp(target)}` }
          : { icon: this._modeIcon(view, mode), tone: this._modeTone(view, mode), text: this._withUntil(view, mode === null && view.until ? this._t("rm_fixed_short") : this._shortMode(mode)) };
  }

  /** A new target or limit is shown that the controller has yet to report. */
  private _changing(view: RoomView): boolean {
    if (this._pending !== undefined) return true;
    if (!view.limits) return false;
    const reported = buildRoomView(this.hass!, view.entityId, { side: view.limits.side });
    return reported?.target !== view.target;
  }

  private _steps(view: RoomView, cls: string) {
    const stop = (fn: () => void) => (ev: Event) => {
      ev.stopPropagation();
      fn();
    };
    return html`
      <button class="step ${cls}" ?disabled=${!this._step(view, -1)} @click=${stop(() => this._nudge(view, -1))} aria-label="−">
        <ha-icon icon="mdi:minus"></ha-icon>
      </button>
      <button class="step ${cls}" ?disabled=${!this._step(view, 1)} @click=${stop(() => this._nudge(view, 1))} aria-label="+">
        <ha-icon icon="mdi:plus"></ha-icon>
      </button>
    `;
  }

  /** One line, like a room controller in a Loxone room list. */
  private _renderRow(view: RoomView, name: string) {
    const status = this._smallStatus(view);
    return html`
      <ha-card class="row-card" @click=${() => this._openFull(view.entityId, name)}>
        ${this._bigTemp(view.current, "temp-row")}
        <div class="row-text">
          <span class="row-name">${name}</span>
          ${this._modeButton(view, status)}
        </div>
        <div class="row-steps">${this._steps(view, "square")}</div>
        ${this._modePopover(view)}
      </ha-card>
      ${this._renderModesDialog(view, name)} ${this._full.template()}
    `;
  }

  private _renderCompact(view: RoomView, name: string) {
    const status = this._smallStatus(view);
    return html`
      <ha-card class="compact" @click=${() => this._openFull(view.entityId, name)}>
        <div class="compact-head">
          ${this._bigTemp(view.current, "temp-medium")}
          <span class="compact-name">${name}</span>
        </div>
        ${this._modeButton(view, status)}
        <div class="compact-steps">${this._steps(view, "small")}</div>
        ${this._modePopover(view)}
      </ha-card>
      ${this._renderModesDialog(view, name)} ${this._full.template()}
    `;
  }

  /** "Comfort temperature" → "Comfort", "Eco temperature" → "Eco", as the Loxone tiles name them. */
  private _shortMode(mode: string | null): string {
    const label = this._modeLabel(mode);
    const short = label.replace(/[-\s]?(temperature?|teplota)$/i, "");
    return short || label;
  }

  private _modeIcon(view: RoomView, mode: string | null): string {
    if (mode === "off") return "mdi:power";
    const index = mode === null ? 0 : view.presetModes.indexOf(mode);
    if (index === 1) return "mdi:fire"; // eco
    if (index === 2) return "mdi:shield-home"; // building protection
    return "mdi:check-circle"; // comfort or a fixed setpoint
  }

  private _modeTone(view: RoomView, mode: string | null): string {
    if (mode === "off") return "";
    const index = mode === null ? 0 : view.presetModes.indexOf(mode);
    return index === 1 ? "" : index === 2 ? "protect" : "ok";
  }

  // --- Full card ----------------------------------------------------------------

  private _renderFull(view: RoomView, name: string) {
    if (this._scheduleShown() && this.hasAttribute("in-dialog")) return html`<ha-card class=${this._asList ? "modes-page" : "schedule-page"}>${this._renderSchedule(view)}</ha-card>`;
    if (this._formShown() && this.hasAttribute("in-dialog")) return html`<ha-card class="modes-page">${this._renderForm(view)}</ha-card>`;
    if (this._modesOpen && this.hasAttribute("in-dialog")) return html`<ha-card class="modes-page">${this._renderModesPage(view)}</ha-card>`;
    return html`
      <ha-card class="full ${view.activity}" @pointerdown=${this._pager.pointerdown} @pointerup=${this._pager.pointerup} @click=${this._pager.click}>
        <div class="full-body">
          <div class="room" @click=${() => this._moreInfo(view.entityId)}>${name}${this.log.button(name)}</div>
          <div class="hero ${view.activity}" @click=${() => this._moreInfo(view.entityId)}>${this._bigTemp(view.current, "temp-hero")}</div>
          ${view.available
            ? html`${this._renderPills(view)} ${this._renderControl(view)} ${this._config!.show_insights ? this._renderConditions(view) : nothing}`
            : html`<div class="reason" role="status" @click=${() => this._moreInfo(view.entityId)}>${this._t("lo_unavailable")}</div>`}
          ${this._notes.template()}
        </div>
        ${this._pager.template()}
      </ha-card>
      ${this.log.template()}
      ${this._renderModesDialog(view, name)} ${this._full.template()}
    `;
  }

  private _renderPills(view: RoomView) {
    const off = view.hvacMode === "off";
    const operating = supportsOperatingMode(this.hass!, view.entityId) ? view.operatingMode : null;
    // PyLoxone reports heat_cool for an automatic room as soon as there is an override reason.
    const hvac = view.hvacMode === "heat_cool" && view.automatic ? "auto" : (view.hvacMode ?? "off");
    // The pill names the selected operating mode; flame and colour show heating.
    const icon =
      view.activity === "heating"
        ? "mdi:fire"
        : view.activity === "cooling"
          ? "mdi:snowflake"
          : operating
            ? OPERATING[operating].icon
            : (HVAC_ICONS[hvac] ?? "mdi:thermostat");
    const tone = view.activity === "heating" ? "heat" : view.activity === "cooling" ? "cool" : "";
    const mode = off ? "off" : view.presetMode;
    const presets = view.presetModes.filter((m) => m !== "paused_door_window");
    const timed = supportsEndTime(this.hass!, view.entityId);
    const presetOpen = timed ? this._modesOpen && this._firstPage !== "operating" : this._menuOpen === "preset";
    const hvacOpen = operating ? this._modesOpen && this._firstPage === "operating" : this._menuOpen === "hvac";

    return html`
      <div class="pills">
        <div class="menu-anchor">
          <button
            class="pill status ${tone}"
            aria-haspopup=${operating ? "dialog" : "listbox"}
            aria-expanded=${hvacOpen ? "true" : "false"}
            @click=${() => (operating ? this._openModes("operating") : this._toggleMenu("hvac"))}
          >
            <ha-icon icon=${icon}></ha-icon>
            <span>${operating ? this._t(OPERATING[operating].label) : this._hvacLabel(hvac)}</span>
            <ha-icon class="chevron" icon=${hvacOpen && !operating ? "mdi:chevron-down" : "mdi:chevron-right"}></ha-icon>
          </button>
          ${this._menuOpen === "hvac" && !operating
            ? html`<div class="menu" role="listbox" aria-label=${this._t("lx_hvac_mode")}>
                ${[...view.hvacModes].sort((x, y) => hvacOrder(x) - hvacOrder(y)).map(
                  (m) => html`<button
                    class="menu-item ${m === hvac ? "selected" : ""}"
                    role="option"
                    aria-selected=${m === hvac ? "true" : "false"}
                    @click=${() => this._selectHvac(m)}
                  >
                    <ha-icon icon=${HVAC_ICONS[m] ?? "mdi:thermostat"}></ha-icon>
                    ${this._hvacLabel(m)}
                  </button>`,
                )}
              </div>`
            : nothing}
        </div>
        ${presets.length || timed
          ? html`<div class="menu-anchor">
              <button
                class="pill"
                aria-haspopup=${timed ? "dialog" : "listbox"}
                aria-expanded=${presetOpen ? "true" : "false"}
                @click=${() => (timed ? this._openModes() : this._toggleMenu("preset"))}
              >
                <ha-icon icon="mdi:calendar-blank-outline"></ha-icon>
                <span>${timed && (off || view.onSchedule) ? this._t("rc_schedule") : this._withUntil(view, this._shortMode(mode))}</span>
                <ha-icon class="chevron" icon=${presetOpen ? "mdi:chevron-down" : "mdi:chevron-right"}></ha-icon>
              </button>
              ${this._menuOpen === "preset" && !timed
                ? html`<div class="menu" role="listbox" aria-label=${this._t("lx_modes")}>
                    ${presets.map(
                      (m) => html`<button
                        class="menu-item ${m === mode ? "selected" : ""}"
                        role="option"
                        aria-selected=${m === mode ? "true" : "false"}
                        @click=${() => this._selectMode(view, m)}
                      >
                        <span class="dot" style=${`background: ${this._modeColor(view, m)}`}></span>
                        ${this._modeLabel(m)}
                      </button>`,
                    )}
                  </div>`
                : nothing}
            </div>`
          : nothing}
      </div>
      ${view.loadShedding
        ? html`<div class="alert critical" @click=${() => this._openEntity(view.siblings.overrideReason)}>
            <ha-icon icon="mdi:power-plug-off"></ha-icon>${this._t("rc_load_shedding")}
          </div>`
        : view.windowOpen
          ? html`<div class="alert warning" @click=${() => this._openEntity(view.siblings.overrideReason)}>
              <ha-icon icon="mdi:window-open-variant"></ha-icon>${this._t("rc_window")}
            </div>`
          : view.overrideReason
            ? html`<div class="reason" @click=${() => this._openEntity(view.siblings.overrideReason)}>
                ${REASON_KEYS[view.overrideReason] ? this._t(REASON_KEYS[view.overrideReason]) : view.overrideReason}
              </div>`
            : nothing}
    `;
  }

  private _renderControl(view: RoomView) {
    const off = view.hvacMode === "off";
    const target = this._pending ?? view.target;
    const other: LimitSide = view.limits?.side === "min" ? "max" : "min";
    const label: StringKey = view.limits
      ? LIMIT_LABELS[view.limits.side]
      : view.hvacAction === "cooling" || view.hvacMode === "cool" || view.operatingMode === "cooling"
        ? "lx_label_max"
        : view.hvacMode === "heat" || view.hvacMode === "auto"
          ? "lx_label_min"
          : "lx_label_target";
    return html`
      <div class="control">
        <div class="setpoint">
          <button class="step minus" ?disabled=${!this._step(view, -1)} @click=${() => this._nudge(view, -1)} aria-label="−">
            <ha-icon icon="mdi:minus"></ha-icon>
          </button>
          <div class="target ${this._changing(view) ? "pending" : ""}">
            ${this._bigTemp(off ? null : target, "temp-target")}
            <span class="target-label">${this._t(label)}</span>
            ${view.limits && view.limits[other] !== null
              ? html`<span class="other-limit">${this._t(LIMIT_LABELS[other])} ${this._temp(view.limits[other])}</span>`
              : nothing}
          </div>
          <button class="step plus" ?disabled=${!this._step(view, 1)} @click=${() => this._nudge(view, 1)} aria-label="+">
            <ha-icon icon="mdi:plus"></ha-icon>
          </button>
        </div>
        ${this._renderDay(view)}
      </div>
    `;
  }

  /** Today's modes from 00 to 24, with a marker for now, and then the schedule. */
  private _renderDay(view: RoomView) {
    const now = Date.now();
    const day = startOfDay(now);
    const pos = (t: number) => ((t - day) / DAY_MS) * 100;
    const segments = modeSegments(this._liveSamples(view), day, now);
    const current = segments[segments.length - 1];
    const mode = view.hvacMode === "off" ? "off" : view.presetMode;
    // The history is loaded now and then: a mode just chosen has no start in it yet.
    const since = current && current.mode === mode && current.from > day ? formatTime(this.hass, new Date(current.from)) : null;
    const nowPos = pos(now);
    const until = this._untilText(view);
    // The schedule takes over when the running mode ends; a manual mode or off has no end.
    const minute = (t: number) => (new Date(t).getHours() * 60 + new Date(t).getMinutes());
    const resumes = view.until ?? now;
    const planned = view.schedule && view.automatic && view.hvacMode !== "off" && resumes < startOfDay(day + 1.5 * DAY_MS) ? restOfDay(view.schedule, minute(resumes)) : [];
    // One that waits for presence may never start.
    const next = view.onSchedule && !planned[1]?.presence ? planned[1] : undefined;
    const nextText = next ? this._t("rs_next", { mode: periodLabel(this.hass, next), time: clock(next.from) }) : null;
    const more = until ?? nextText;
    // Short beside what comes next, so both fit on a line.
    const name = nextText ? this._shortMode(mode) : this._modeLabel(mode);
    const label = since ? this._t("lx_since", { mode: name, time: since }) : name;
    const open = () => this._openModes("schedule");
    return html`
      <div
        class="day ${view.schedule ? "clickable" : ""}"
        role=${view.schedule ? "button" : nothing}
        tabindex=${view.schedule ? "0" : nothing}
        aria-label=${view.schedule ? `${this._t("rs_show")}. ${more ? `${label}, ${more}` : label}` : nothing}
        @click=${view.schedule ? open : nothing}
        @keydown=${(ev: KeyboardEvent) => {
          if (!view.schedule || (ev.key !== "Enter" && ev.key !== " ")) return;
          ev.preventDefault();
          open();
        }}
      >
        <div
          class="now-label"
          style=${`left: ${Math.min(Math.max(nowPos, 8), 92)}%`}
        >${formatWeekdayTime(this.hass, new Date(now))}</div>
        <div class="day-bar">
          ${segments.map(
            (seg) => html`<span
              class="seg"
              style=${`left: ${pos(seg.from)}%; width: ${Math.max(pos(seg.to) - pos(seg.from), 0.3)}%; background: ${this._modeColor(view, seg.mode, seg.running)}`}
              title=${this._modeLabel(seg.mode)}
            ></span>`,
          )}
          ${view.until !== null
            ? html`<span
                class="seg planned"
                style=${`left: ${nowPos}%; width: ${Math.min(pos(view.until), 100) - nowPos}%; background: ${this._modeColor(view, mode)}`}
              ></span>`
            : nothing}
          ${planned.map(
            (span) => html`<span
              class="seg planned"
              style=${`left: ${(span.from / DAY_MINUTES) * 100}%; width: ${((span.to - span.from) / DAY_MINUTES) * 100}%; background: ${periodColor(span)}`}
              title=${`${clock(span.from)}–${clock(span.to)} ${periodLabel(this.hass, span)}`}
            ></span>`,
          )}
          <span class="now" style=${`left: ${nowPos}%`}></span>
        </div>
        <div class="day-axis"><span>00</span><span>24</span></div>
        <div class="legend">
          <span class="dot" style=${`background: ${this._modeColor(view, mode)}`}></span>
          <span>${more ? `${label} • ${more}` : label}</span>
          ${view.schedule ? html`<ha-icon icon="mdi:chevron-right"></ha-icon>` : nothing}
        </div>
      </div>
    `;
  }

  private _renderConditions(view: RoomView) {
    const now = Date.now();
    const samples = this._liveSamples(view);
    const hours = this._config!.hours ?? 24;
    const windowStart = now - hours * 3_600_000;
    const trend = temperatureTrend(samples, now);
    const target = this._pending ?? view.target;
    // Between two limits there is nothing to reach.
    const between = view.limits && view.activity !== "heating" && view.activity !== "cooling";
    const eta = between ? null : minutesToTarget(view.current, target, trend);
    const share = heatingShare(samples, windowStart, now);
    const covered = samples.length ? Math.round((now - Math.max(samples[0].t, windowStart)) / 60_000) : 0;
    const humidity = humidityLevel(view.humidity);
    const power = this._config!.heating_power ? this.hass!.states[this._config!.heating_power] : undefined;
    const powerValue = power ? Number.parseFloat(power.state) : NaN;
    const powerKw =
      power && Number.isFinite(powerValue)
        ? power.attributes.unit_of_measurement === "W" ? powerValue / 1000 : powerValue
        : null;

    const tiles = [];
    const tile = (label: string, value: string, opts: { hint?: string; tone?: string; entity?: string } = {}) =>
      html`<div class="tile ${opts.entity ? "clickable" : ""}" @click=${() => this._openEntity(opts.entity)}>
        <span class="tile-label">${label}</span>
        <span class="tile-value">${value}</span>
        <span class="tile-hint ${opts.tone ?? ""}">${opts.hint ?? ""}</span>
      </div>`;

    if (view.humidity !== null) {
      tiles.push(
        tile(this._t("lx_humidity"), `${formatNumber(this.hass, view.humidity, 0)} %`, {
          hint:
            humidity === "dry"
              ? this._t("rc_humidity_dry")
              : humidity === "humid"
                ? this._t("rc_humidity_humid")
                : undefined,
          tone: "warning",
          entity: view.entityId,
        }),
      );
    }
    if (view.co2 !== null) tiles.push(tile(this._t("lx_co2"), `${Math.round(view.co2)} ppm`, { entity: view.entityId }));
    if (view.comfortTemperature !== null) {
      const heatingTarget = view.limits ? view.limits.min : target;
      const delta = heatingTarget !== null ? heatingTarget - view.comfortTemperature : 0;
      tiles.push(
        tile(this._t("lx_comfort"), this._temp(view.comfortTemperature), {
          hint:
            Math.abs(delta) >= 0.25
              ? this._t("rc_comfort_delta", {
                  delta: `${delta > 0 ? "+" : "−"}${formatNumber(this.hass, Math.abs(delta), 1)}°`,
                })
              : undefined,
          entity: view.siblings.comfortTemperature,
        }),
      );
    }
    if (eta !== null) {
      tiles.push(tile(this._t("lx_time_to_target"), formatMinutes(this.hass, eta), { hint: this._temp(target), entity: view.entityId }));
    }
    if (trend !== null && Math.abs(trend) >= 0.05) {
      tiles.push(
        tile(this._t("lx_trend"), `${trend > 0 ? "+" : "−"}${formatNumber(this.hass, Math.abs(trend), 1)} °C/${hourUnit(this.hass)}`, {
          entity: view.entityId,
        }),
      );
    }
    if (share !== null && covered >= 10) {
      tiles.push(
        tile(
          this._t("lx_heating_share", {
            span: formatMinutes(this.hass, covered >= 120 ? Math.round(covered / 60) * 60 : covered),
          }),
          `${Math.round(share * 100)} %`,
          { entity: view.entityId },
        ),
      );
    }
    if (powerKw !== null) {
      tiles.push(tile(this._t("lx_heating_power"), formatKw(this.hass, powerKw), { entity: this._config!.heating_power }));
    }
    if (this._energyToday !== null) {
      tiles.push(
        tile(this._t("lx_energy_today"), `${formatNumber(this.hass, this._energyToday, 1)} kWh`, {
          entity: this._config!.heating_energy,
        }),
      );
    }
    if (!tiles.length) return nothing;
    return html`
      <div class="section-title">${this._t("lx_room_conditions")}</div>
      <div class="tiles">${tiles}</div>
    `;
  }

  static styles = [
    pagerStyles,
    notesStyles,
    activityLogStyles,
    fullCardStyles,
    css`
    :host {
      display: block;
      height: 100%;
      --lx-green: #69c350;
      --lx-eco: #8fa3b8;
      --lx-protect: #b8a98c;
      --lx-other: #9b6ad6;
      --lx-fixed: #f2c500;
      --lx-off: var(--disabled-color, #8a8a8a);
      --lx-heat: var(--state-climate-heat-color, #ff8100);
      --lx-cool: var(--state-climate-cool-color, #2b9af9);
      --lx-critical: var(--error-color, #db4437);
      --lx-warning: var(--warning-color, #f4b400);
      --lx-surface: var(--secondary-background-color, rgba(127, 127, 127, 0.18));
      --lx-surface-2: color-mix(in srgb, var(--primary-text-color) 7%, transparent);
    }
    ha-card {
      padding: 16px;
      box-sizing: border-box;
      height: 100%;
    }
    button {
      font: inherit;
      color: inherit;
    }
    .room {
      position: relative;
      text-align: center;
      font-size: 0.9em;
      color: var(--secondary-text-color);
      cursor: pointer;
    }
    /* In a dialog, which has the name and the log button. */
    :host([in-dialog]) .room {
      display: none;
    }
    /* In the corner, so the name stays in the middle. */
    .room .log-button {
      position: absolute;
      top: -2px;
      right: 0;
    }
    .room:has(.log-button) {
      padding: 0 28px;
    }
    .hero {
      display: flex;
      margin: 2px 0 10px;
      cursor: pointer;
    }
    .temp-hero,
    .temp-target,
    .temp-medium {
      display: inline-flex;
      align-items: flex-start;
      line-height: 1;
      color: var(--primary-text-color);
      font-weight: 300;
      font-variant-numeric: tabular-nums;
    }
    .temp-hero .whole {
      font-size: 88px;
      letter-spacing: -2px;
    }
    :host([paged]) .full-body .room {
      margin-bottom: 6px;
    }
    /* On pages: the mode beside the temperature, and room for the setpoint under them. */
    :host([paged]) .full-body > .hero {
      float: left;
      margin: 0 14px 0 0;
    }
    :host([paged]) .full-body > .pills {
      min-height: 62px;
      align-content: center;
      gap: 6px;
    }
    :host([paged]) .full-body > .control {
      margin-top: 4px;
      padding: 6px 10px;
    }
    :host([paged]) .full-body > .pills .pill {
      padding-block: 4px;
    }
    :host([paged]) .full-body > :not(.room, .hero, .pills) {
      clear: both;
    }
    :host([paged]) .temp-hero .whole {
      font-size: 60px;
    }
    :host([paged]) .temp-hero .deg {
      font-size: 36px;
    }
    :host([paged]) .temp-hero .decimal {
      font-size: 25px;
      margin: 0 0 6px -16px;
    }
    .temp-hero .deg {
      font-size: 52px;
      margin-top: 4px;
    }
    .temp-hero .decimal {
      font-size: 36px;
      color: var(--secondary-text-color);
      align-self: flex-end;
      margin: 0 0 8px -24px;
    }
    .temp-target .whole {
      font-size: 32px;
    }
    .temp-target .deg {
      font-size: 22px;
    }
    .temp-target .decimal {
      font-size: 16px;
      color: var(--secondary-text-color);
      align-self: flex-end;
      margin: 0 0 3px -8px;
    }
    .temp-medium .whole {
      font-size: 28px;
    }
    .temp-medium .deg {
      font-size: 18px;
    }
    .temp-medium .decimal {
      font-size: 14px;
      color: var(--secondary-text-color);
      align-self: flex-end;
      margin: 0 0 2px -7px;
    }
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .pill {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 10px 8px 12px;
      border-radius: 8px;
      background: var(--lx-surface);
      color: var(--primary-text-color);
      font-size: 0.9em;
      cursor: pointer;
      --mdc-icon-size: 18px;
    }
    .pill.status span {
      text-transform: none;
      font-weight: 700;
      letter-spacing: 0.02em;
      font-size: 0.85em;
    }
    .pill .chevron {
      --mdc-icon-size: 18px;
      color: var(--secondary-text-color);
    }
    .pill.heat {
      background: color-mix(in srgb, var(--lx-heat) 24%, transparent);
      color: var(--lx-heat);
    }
    .pill.cool {
      background: color-mix(in srgb, var(--lx-cool) 24%, transparent);
      color: var(--lx-cool);
    }
    .pill.heat .chevron,
    .pill.cool .chevron {
      color: inherit;
    }
    .hero.heating .temp-hero {
      color: var(--lx-heat);
    }
    .hero.cooling .temp-hero {
      color: var(--lx-cool);
    }
    .hero.heating .decimal,
    .hero.cooling .decimal {
      color: inherit;
      opacity: 0.6;
    }
    /* Under the header of a dialog it must have faded out. */
    :host([in-dialog]) ha-card.full {
      --glow: ellipse 90% 45% at 0% 45%;
      --glow-end: 100%;
    }
    /* The warm (or cold) glow behind the card, as in the Loxone app. */
    ha-card.full.heating {
      background:
        radial-gradient(var(--glow, circle at 0% 18%), color-mix(in srgb, var(--lx-heat) 22%, transparent), transparent var(--glow-end, 55%)),
        var(--ha-card-background, var(--card-background-color));
    }
    ha-card.full.cooling {
      background:
        radial-gradient(var(--glow, circle at 0% 18%), color-mix(in srgb, var(--lx-cool) 22%, transparent), transparent var(--glow-end, 55%)),
        var(--ha-card-background, var(--card-background-color));
    }
    .pill.cool ha-icon:first-child {
      color: var(--lx-cool);
    }
    .alert {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-top: 8px;
      padding: 6px 12px;
      border-radius: 8px;
      font-size: 0.85em;
      font-weight: 600;
      cursor: pointer;
      --mdc-icon-size: 18px;
    }
    .alert.critical {
      background: var(--lx-critical);
      color: #fff;
    }
    .alert.warning {
      background: var(--lx-warning);
      color: #000;
    }
    .pill.critical {
      background: var(--lx-critical);
      color: #fff;
    }
    .pill.warning {
      background: var(--lx-warning);
      color: #000;
    }
    .pill.critical .chevron,
    .pill.warning .chevron {
      color: inherit;
    }
    .menu-anchor {
      position: relative;
    }
    .menu {
      position: absolute;
      z-index: 2;
      top: calc(100% + 4px);
      left: 0;
      min-width: 200px;
      padding: 4px;
      border-radius: 10px;
      background: var(--card-background-color, #fff);
      box-shadow: var(--ha-card-box-shadow, 0 4px 16px rgba(0, 0, 0, 0.3));
      border: 1px solid var(--divider-color);
      display: flex;
      flex-direction: column;
    }
    .menu-item {
      all: unset;
      touch-action: manipulation;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border-radius: 6px;
      cursor: pointer;
      color: var(--primary-text-color);
    }
    .menu-item ha-icon {
      --mdc-icon-size: 20px;
      color: var(--secondary-text-color);
    }
    .menu-item.selected ha-icon {
      color: var(--primary-color);
    }
    .menu-item:hover,
    .menu-item.selected {
      background: var(--lx-surface);
    }
    .menu-item.selected {
      font-weight: 600;
    }
    .reason {
      margin-top: 6px;
      font-size: 0.85em;
      color: var(--secondary-text-color);
      cursor: pointer;
    }
    .control {
      margin-top: 8px;
      padding: 10px;
      border-radius: 12px;
      background: var(--lx-surface-2);
    }
    .setpoint {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 10px;
    }
    .step {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      height: 56px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      --step-color: var(--primary-text-color);
      background: color-mix(in srgb, var(--step-color) 12%, transparent);
      border: 1px solid color-mix(in srgb, var(--step-color) 28%, transparent);
      color: var(--step-color);
      cursor: pointer;
      --mdc-icon-size: 30px;
      transition:
        background 0.15s ease,
        transform 0.1s ease;
    }
    .step:hover:not(:disabled) {
      background: color-mix(in srgb, var(--step-color) 20%, transparent);
    }
    .step:active:not(:disabled) {
      background: color-mix(in srgb, var(--step-color) 28%, transparent);
      transform: scale(0.96);
    }
    .step:disabled {
      --step-color: var(--secondary-text-color);
      opacity: 0.4;
      cursor: default;
    }
    .step:focus-visible,
    .pill:focus-visible,
    .row:focus-visible,
    .menu-item:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .target {
      display: flex;
      flex-direction: column;
      align-items: center;
      min-width: 72px;
    }
    .target.pending {
      opacity: 0.7;
    }
    .target-label {
      font-size: 0.7em;
      font-weight: 600;
      text-transform: uppercase;
      color: var(--secondary-text-color);
    }
    .other-limit {
      margin-top: 2px;
      font-size: 0.75em;
      color: var(--secondary-text-color);
      white-space: nowrap;
    }
    .day {
      position: relative;
      margin: 26px 2px 2px;
    }
    .day.clickable {
      cursor: pointer;
    }
    .day.clickable:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 4px;
      border-radius: 3px;
    }
    .legend ha-icon {
      margin-left: auto;
      color: var(--secondary-text-color);
      --mdc-icon-size: 18px;
    }
    .now-label {
      position: absolute;
      top: -20px;
      transform: translateX(-50%);
      font-size: 0.75em;
      font-weight: 600;
      color: var(--primary-text-color);
      white-space: nowrap;
    }
    .day-bar {
      position: relative;
      height: 6px;
      border-radius: 3px;
      background: var(--lx-surface);
    }
    .seg {
      position: absolute;
      top: 0;
      bottom: 0;
      border-radius: 3px;
    }
    /* From now to the end of the running mode. */
    .seg.planned {
      opacity: 0.4;
    }
    .now {
      position: absolute;
      top: -4px;
      bottom: -4px;
      width: 2px;
      margin-left: -1px;
      background: var(--primary-text-color);
    }
    .day-axis {
      display: flex;
      justify-content: space-between;
      font-size: 0.7em;
      color: var(--secondary-text-color);
      margin-top: 4px;
    }
    .legend {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 8px;
      font-size: 0.85em;
      color: var(--primary-text-color);
    }
    .dot {
      flex: none;
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 50%;
    }
    .dot.small {
      width: 8px;
      height: 8px;
      margin-right: 5px;
    }
    .section-title {
      margin: 16px 0 6px;
      font-size: 0.85em;
      font-weight: 600;
      color: var(--secondary-text-color);
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 130px), 1fr));
      gap: 8px;
    }
    .tile {
      /* Label at the top, then the value and a hint line that every tile
         reserves, so the values of a row line up. */
      display: grid;
      grid-template-rows: auto 1fr auto auto;
      row-gap: 4px;
      padding: 10px 12px;
      border-radius: 10px;
      background: var(--lx-surface-2);
      min-height: 64px;
      box-sizing: border-box;
    }
    .tile.clickable {
      cursor: pointer;
    }
    .tile-label {
      font-size: 0.75em;
      color: var(--secondary-text-color);
    }
    .tile-label {
      grid-row: 1;
    }
    .tile-value {
      grid-row: 3;
      font-size: 1.25em;
      color: var(--primary-text-color);
    }
    .tile-hint {
      grid-row: 4;
      min-height: 1.35em;
      font-size: 0.75em;
      line-height: 1.35em;
      color: var(--secondary-text-color);
    }
    .tile-hint.warning {
      color: var(--lx-warning);
    }
    .compact {
      padding: 10px 12px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 6px;
      overflow: hidden;
    }
    .compact-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .compact-name {
      font-size: 0.9em;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
      padding-top: 2px;
    }
    .mode-button {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      cursor: pointer;
      max-width: 100%;
      border-radius: 6px;
    }
    .mode-button:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .mode-button:disabled {
      cursor: default;
    }
    .compact-status .mode-chevron {
      --mdc-icon-size: 16px;
      color: var(--secondary-text-color);
    }
    ha-card.schedule-page {
      padding: 0;
      overflow: hidden;
    }
    .modes-page {
      box-sizing: border-box;
      padding: 4px 16px 24px;
    }
    .modes-page .lx-dialog-heading {
      margin: 0 8px 12px;
    }
    .mode-popover {
      position: fixed;
      inset: auto;
      margin: 0;
      min-width: 180px;
      color: var(--primary-text-color);
    }
    .mode-popover:not(:popover-open) {
      display: none;
    }
    .menu-item .menu-mode.ok {
      color: var(--lx-green);
    }
    .menu-item .menu-mode.protect {
      color: var(--lx-protect);
    }
    .compact-status {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      color: var(--primary-text-color);
      min-width: 0;
      --mdc-icon-size: 18px;
    }
    .compact-status span {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .compact-status ha-icon {
      flex: none;
      color: var(--secondary-text-color);
    }
    .compact-status.ok ha-icon {
      color: var(--lx-green);
    }
    .compact-status.protect ha-icon {
      color: var(--lx-protect);
    }
    .compact-status.unavailable span {
      opacity: 0.5;
    }
    .compact-status.critical,
    .compact-status.critical ha-icon {
      color: var(--lx-critical);
    }
    .compact-status.warning ha-icon {
      color: var(--lx-warning);
    }
    .compact-steps {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-top: auto;
    }
    .step.small {
      height: 32px;
      border-radius: 8px;
      --mdc-icon-size: 20px;
    }
    .row-card {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 0 8px 0 12px;
      cursor: pointer;
      overflow: hidden;
    }
    .temp-row {
      display: inline-flex;
      align-items: flex-start;
      line-height: 1;
      font-weight: 300;
      color: var(--primary-text-color);
      font-variant-numeric: tabular-nums;
      flex: none;
    }
    .temp-row .whole {
      font-size: 28px;
    }
    .temp-row .deg {
      font-size: 20px;
    }
    .temp-row .decimal {
      font-size: 14px;
      color: var(--secondary-text-color);
      align-self: flex-end;
      margin: 0 0 2px -7px;
    }
    .row-text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .row-name {
      font-size: 0.9em;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .row-steps {
      display: flex;
      gap: 6px;
      flex: none;
    }
    .step.square {
      width: 40px;
      height: 40px;
      border-radius: 8px;
      --mdc-icon-size: 20px;
    }
    /* Narrow rows: tighter, then without − / +, then the temperature over the room. */
    :host([row-size]) .row-card {
      gap: 8px;
      padding: 0 8px 0 10px;
    }
    :host([row-size]) .row-steps {
      gap: 4px;
    }
    :host([row-size]) .row-card .step.square {
      width: 34px;
      height: 34px;
    }
    :host([row-size="m"]) .row-card .mode-button {
      gap: 3px;
    }
    :host([row-size="m"]) .row-card .mode-chevron,
    :host([row-size="s"]) .row-steps,
    :host([row-size="xs"]) .row-steps,
    :host([row-size="xs"]) .row-card .mode-button {
      display: none;
    }
    /* A tile made narrower: the temperature, the room and the mode; the steps are in the full card. */
    :host([tile-size]) .compact {
      padding: 8px 10px;
    }
    :host([tile-size]) .compact-head {
      flex-direction: column;
      gap: 4px;
    }
    :host([tile-size]) .compact-name {
      max-width: 100%;
    }
    :host([tile-size]) .compact-steps,
    :host([tile-size]) .compact .mode-button ha-icon {
      display: none;
    }
    :host([tile-size]) .compact-status span {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      white-space: normal;
      font-size: 0.95em;
      line-height: 1.2;
    }
    :host([tile-size="xs"]) .compact-status span {
      font-size: 0.8em;
    }
    :host([row-size="xs"]) .row-card {
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      padding: 4px 6px;
      text-align: center;
    }
    :host([row-size="xs"]) .row-text {
      flex: none;
      max-width: 100%;
      font-size: 0.9em;
    }
    :host([row-size="xs"]) .temp-row .whole {
      font-size: 24px;
    }
    .critical-text {
      color: var(--lx-critical);
    }
    .missing {
      color: var(--secondary-text-color);
    }
  `,
    noTapZoom,
  ];
}
