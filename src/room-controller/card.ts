import { LitElement, css, html, nothing, svg, type PropertyValues } from "lit";

import {
  formatKw,
  formatMinutes,
  formatNumber,
  formatDate,
  formatTime,
  formatTimeSeconds,
  formatWeekdayTime,
  language,
  localize,
  type StringKey,
} from "../localize";
import type { HomeAssistant, LovelaceCardConfig } from "../types";
import {
  OVERRIDE_REASON,
  ROOM_CONTROLLER_MODEL,
  activityLog,
  buildRoomView,
  heatingShare,
  humidityLevel,
  minutesToTarget,
  modeSegments,
  samplesFromHistory,
  splitTemperature,
  stepTarget,
  temperatureTrend,
  type RoomView,
  type Sample,
} from "./model";

export const RC_CARD_TAG = "loxone-room-controller-card";
export const RC_EDITOR_TAG = "loxone-room-controller-card-editor";

export interface RoomControllerCardConfig extends LovelaceCardConfig {
  entity?: string;
  name?: string;
  heating_power?: string;
  heating_energy?: string;
  show_graph?: boolean;
  show_insights?: boolean;
  compact?: boolean;
  hours?: number;
}

const REFRESH_MS = 5 * 60 * 1000;
const SEND_DELAY_MS = 1200;
const DAY_MS = 24 * 3_600_000;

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
    _graphOpen: { state: true },
    _logOpen: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: RoomControllerCardConfig;
  private _pending?: number;
  private _samples: Sample[] = [];
  private _energyToday: number | null = null;
  private _menuOpen: "hvac" | "preset" | null = null;
  private _graphOpen = true;
  private _logOpen = false;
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
    this._config = { show_graph: true, show_insights: true, compact: false, hours: 24, ...config };
    this._graphOpen = this._config.show_graph !== false;
    if (changed) {
      this._loadedFor = undefined;
      this._samples = [];
    }
  }

  getCardSize(): number {
    if (this._config?.compact) return 2;
    return 9 + (this._config?.show_insights ? 2 : 0) + (this._config?.show_graph ? 2 : 0);
  }

  getGridOptions() {
    return this._config?.compact
      ? { columns: 6, rows: 2, min_columns: 3 }
      : { columns: 12, min_columns: 6 };
  }

  connectedCallback(): void {
    super.connectedCallback();
    this._refreshTimer = window.setInterval(() => this._loadHistory(true), REFRESH_MS);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._refreshTimer);
    window.clearTimeout(this._sendTimer);
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || !this._config?.entity) return true;
    const view = this._view();
    const ids = [
      this._config.entity,
      this._config.heating_power,
      ...Object.values(view?.siblings ?? {}),
    ].filter(Boolean) as string[];
    return old.locale !== this.hass.locale || ids.some((id) => old.states[id] !== this.hass!.states[id]);
  }

  protected updated(): void {
    if (this.hass && this._config?.entity && this._loadedFor !== this._config.entity) {
      this._loadedFor = this._config.entity;
      this._loadHistory(false);
    }
  }

  private async _loadHistory(refresh: boolean): Promise<void> {
    const hass = this.hass;
    const config = this._config;
    if (!hass?.callWS || !config?.entity || config.compact) return;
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
          fixed_period: { calendar: { period: "day" } },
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
    return buildRoomView(this.hass, this._config.entity);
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
        >${language(this.hass) === "nb" ? "," : "."}${decimal}</span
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

  private _call(service: string, data: Record<string, unknown>): void {
    this.hass?.callService?.("climate", service, { entity_id: this._config!.entity, ...data });
  }

  private _nudge(view: RoomView, direction: 1 | -1): void {
    const base = this._pending ?? view.target ?? view.current ?? 21;
    this._pending = stepTarget(view, base + direction * view.step);
    window.clearTimeout(this._sendTimer);
    this._sendTimer = window.setTimeout(() => {
      const temperature = this._pending;
      this._pending = undefined;
      if (temperature !== undefined) this._call("set_temperature", { temperature });
    }, SEND_DELAY_MS);
  }

  private _modeLabel(mode: string | null): string {
    if (mode === "off") return this._t("rc_off");
    if (mode === "schedule") return this._t("rc_schedule");
    // No timer mode while a temperature is set by hand.
    return mode ?? this._t("lx_fixed");
  }

  private _modeColor(view: RoomView, mode: string | null): string {
    if (mode === "off") return "var(--lx-off)";
    if (mode === null) return FIXED_COLOR;
    const index = view.presetModes.indexOf(mode);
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
    const name = this._config.name ?? view.name;
    return this._config.compact ? this._renderCompact(view, name) : this._renderFull(view, name);
  }

  // --- Compact tile -------------------------------------------------------------

  private _renderCompact(view: RoomView, name: string) {
    const heating = view.activity === "heating";
    return html`
      <ha-card class="compact ${view.activity}" @click=${() => this._moreInfo(view.entityId)}>
        <div class="compact-head">
          <span class="compact-name">${name}</span>
          ${heating ? html`<ha-icon class="flame" icon="mdi:fire"></ha-icon>` : nothing}
        </div>
        <div class="compact-body">
          ${this._bigTemp(view.current, "temp-medium")}
          <span class="compact-sub">
            ${view.loadShedding
              ? html`<span class="critical-text">${this._t("rc_load_shedding")}</span>`
              : view.windowOpen
                ? this._t("rc_window")
                : html`<span
                      class="dot small"
                      style=${`background: ${this._modeColor(view, view.hvacMode === "off" ? "off" : view.presetMode)}`}
                      title=${this._modeLabel(view.hvacMode === "off" ? "off" : view.presetMode)}
                    ></span
                    >${view.hvacMode === "off" ? this._t("rc_off") : this._temp(view.target)}`}
          </span>
        </div>
      </ha-card>
    `;
  }

  // --- Full card ----------------------------------------------------------------

  private _renderFull(view: RoomView, name: string) {
    return html`
      <ha-card class="full ${view.activity}">
        <div class="room" @click=${() => this._moreInfo(view.entityId)}>${name}</div>
        <div class="hero ${view.activity}" @click=${() => this._moreInfo(view.entityId)}>${this._bigTemp(view.current, "temp-hero")}</div>
        ${this._renderPills(view)}
        ${this._renderControl(view)}
        ${this._config!.show_insights ? this._renderConditions(view) : nothing}
        ${this._renderHistory(view)}
      </ha-card>
    `;
  }

  private _renderPills(view: RoomView) {
    const off = view.hvacMode === "off";
    // Loxone shows the heating state as either "Heating" or "Off".
    let icon = "mdi:fire-off";
    let key: StringKey = "lx_status_off";
    let tone = "";
    if (off) {
      icon = "mdi:power";
      key = "lx_status_off";
    } else if (view.loadShedding) {
      icon = "mdi:power-plug-off";
      key = "rc_load_shedding";
      tone = "critical";
    } else if (view.windowOpen) {
      icon = "mdi:window-open-variant";
      key = "rc_window";
      tone = "warning";
    } else if (view.activity === "heating") {
      icon = "mdi:fire";
      key = "lx_status_heating";
      tone = "heat";
    } else if (view.activity === "cooling") {
      icon = "mdi:snowflake";
      key = "lx_status_cooling";
      tone = "cool";
    }
    const mode = off ? "off" : view.presetMode;
    const presets = view.presetModes.filter((m) => m !== "paused_door_window");
    const hvac = view.hvacMode ?? "off";

    return html`
      <div class="pills">
        <div class="menu-anchor">
          <button
            class="pill status ${tone}"
            aria-haspopup="listbox"
            aria-expanded=${this._menuOpen === "hvac" ? "true" : "false"}
            @click=${() => this._toggleMenu("hvac")}
          >
            <ha-icon icon=${icon}></ha-icon>
            <span>${this._t(key)}</span>
            <ha-icon class="chevron" icon=${this._menuOpen === "hvac" ? "mdi:chevron-down" : "mdi:chevron-right"}></ha-icon>
          </button>
          ${this._menuOpen === "hvac"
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
        ${presets.length
          ? html`<div class="menu-anchor">
              <button
                class="pill"
                aria-haspopup="listbox"
                aria-expanded=${this._menuOpen === "preset" ? "true" : "false"}
                @click=${() => this._toggleMenu("preset")}
              >
                <ha-icon icon="mdi:calendar-blank-outline"></ha-icon>
                <span>${this._modeLabel(mode)}</span>
                <ha-icon class="chevron" icon=${this._menuOpen === "preset" ? "mdi:chevron-down" : "mdi:chevron-right"}></ha-icon>
              </button>
              ${this._menuOpen === "preset"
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
      ${view.overrideReason && !view.loadShedding && !view.windowOpen
        ? html`<div class="reason" @click=${() => this._moreInfo(view.siblings.overrideReason)}>
            ${REASON_KEYS[view.overrideReason] ? this._t(REASON_KEYS[view.overrideReason]) : view.overrideReason}
          </div>`
        : nothing}
    `;
  }

  private _renderControl(view: RoomView) {
    const off = view.hvacMode === "off";
    const target = this._pending ?? view.target;
    const label: StringKey =
      view.hvacAction === "cooling" || view.hvacMode === "cool"
        ? "lx_label_max"
        : view.hvacMode === "heat" || view.hvacMode === "auto"
          ? "lx_label_min"
          : "lx_label_target";
    return html`
      <div class="control">
        <div class="setpoint">
          <button class="step minus" ?disabled=${off || target === null} @click=${() => this._nudge(view, -1)} aria-label="−">
            <ha-icon icon="mdi:minus"></ha-icon>
          </button>
          <div class="target ${this._pending !== undefined ? "pending" : ""}">
            ${this._bigTemp(off ? null : target, "temp-target")}
            <span class="target-label">${this._t(label)}</span>
          </div>
          <button class="step plus" ?disabled=${off || target === null} @click=${() => this._nudge(view, 1)} aria-label="+">
            <ha-icon icon="mdi:plus"></ha-icon>
          </button>
        </div>
        ${this._renderDay(view)}
      </div>
    `;
  }

  /** Today's modes from 00 to 24, with a marker for now (Loxone shows the schedule here). */
  private _renderDay(view: RoomView) {
    const now = Date.now();
    const day = startOfDay(now);
    const pos = (t: number) => ((t - day) / DAY_MS) * 100;
    const segments = modeSegments(this._liveSamples(view), day, now);
    const current = segments[segments.length - 1];
    const mode = view.hvacMode === "off" ? "off" : view.presetMode;
    const since = current && current.from > day ? formatTime(this.hass, new Date(current.from)) : null;
    const nowPos = pos(now);
    return html`
      <div class="day">
        <div
          class="now-label"
          style=${`left: ${Math.min(Math.max(nowPos, 8), 92)}%`}
        >${formatWeekdayTime(this.hass, new Date(now))}</div>
        <div class="day-bar">
          ${segments.map(
            (seg) => html`<span
              class="seg"
              style=${`left: ${pos(seg.from)}%; width: ${Math.max(pos(seg.to) - pos(seg.from), 0.3)}%; background: ${this._modeColor(view, seg.mode)}`}
              title=${this._modeLabel(seg.mode)}
            ></span>`,
          )}
          <span class="now" style=${`left: ${nowPos}%`}></span>
        </div>
        <div class="day-axis"><span>00</span><span>24</span></div>
        <div class="legend">
          <span class="dot" style=${`background: ${this._modeColor(view, mode)}`}></span>
          ${since ? this._t("lx_since", { mode: this._modeLabel(mode), time: since }) : this._modeLabel(mode)}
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
    const eta = minutesToTarget(view.current, target, trend);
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
      html`<div class="tile ${opts.entity ? "clickable" : ""}" @click=${() => this._moreInfo(opts.entity)}>
        <span class="tile-label">${label}</span>
        <span class="tile-value">${value}</span>
        ${opts.hint ? html`<span class="tile-hint ${opts.tone ?? ""}">${opts.hint}</span>` : nothing}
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
    if (view.co2 !== null) tiles.push(tile(this._t("lx_co2"), `${Math.round(view.co2)} ppm`));
    if (view.comfortTemperature !== null) {
      const delta = target !== null ? target - view.comfortTemperature : 0;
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
      tiles.push(tile(this._t("lx_time_to_target"), formatMinutes(this.hass, eta), { hint: this._temp(target) }));
    }
    if (trend !== null && Math.abs(trend) >= 0.05) {
      const unit = language(this.hass) === "nb" ? "t" : "h";
      tiles.push(
        tile(this._t("lx_trend"), `${trend > 0 ? "+" : "−"}${formatNumber(this.hass, Math.abs(trend), 1)} °C/${unit}`),
      );
    }
    if (share !== null && covered >= 10) {
      tiles.push(
        tile(
          this._t("lx_heating_share", {
            span: formatMinutes(this.hass, covered >= 120 ? Math.round(covered / 60) * 60 : covered),
          }),
          `${Math.round(share * 100)} %`,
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

  private _renderHistory(view: RoomView) {
    return html`
      <div class="section-title">${this._t("lx_room_history")}</div>
      <div class="rows">
        <button class="row" aria-expanded=${this._graphOpen ? "true" : "false"} @click=${() => (this._graphOpen = !this._graphOpen)}>
          <span>${this._t("lx_temperature_statistics")}</span>
          <ha-icon icon=${this._graphOpen ? "mdi:chevron-down" : "mdi:chevron-right"}></ha-icon>
        </button>
        ${this._graphOpen ? this._renderGraph(view) : nothing}
        <button class="row" aria-expanded=${this._logOpen ? "true" : "false"} @click=${() => (this._logOpen = !this._logOpen)}>
          <span>${this._t("lx_activity_log")}</span>
          <ha-icon icon=${this._logOpen ? "mdi:chevron-down" : "mdi:chevron-right"}></ha-icon>
        </button>
        ${this._logOpen ? this._renderLog(view) : nothing}
      </div>
    `;
  }

  /** The room's changes, laid out like the Loxone activity log. */
  private _renderLog(view: RoomView) {
    const now = Date.now();
    const hours = this._config!.hours ?? 24;
    const windowStart = now - hours * 3_600_000;
    const samples = this._liveSamples(view).filter((s) => s.t >= windowStart);
    const entries = activityLog(samples);
    const span = formatMinutes(this.hass, hours * 60);
    let lastDate = "";
    const items = entries.map((entry) => {
      const date = formatDate(this.hass, new Date(entry.t));
      const heading = date !== lastDate ? html`<div class="log-date">${date}</div>` : nothing;
      lastDate = date;
      const changedMode = entry.hvac !== undefined || entry.mode !== undefined;
      const title = changedMode
        ? this._t("lx_log_mode_changed")
        : entry.target !== undefined
          ? this._t("lx_log_setpoint_changed")
          : entry.heating
            ? this._t("lx_log_heating_on")
            : this._t("lx_log_heating_off");
      const details: string[] = [];
      if (entry.hvac !== undefined && entry.hvac !== null) {
        details.push(this._t("lx_log_hvac", { mode: this._hvacLabel(entry.hvac) }));
      }
      if (entry.mode !== undefined) details.push(this._t("lx_log_new_mode", { mode: this._modeLabel(entry.mode) }));
      if (entry.target !== undefined && entry.target !== null) {
        details.push(this._t("lx_log_new_setpoint", { temp: this._temp(entry.target) }));
      }
      if (entry.heating !== undefined && (changedMode || entry.target !== undefined)) {
        details.push(this._t(entry.heating ? "lx_log_heating_on" : "lx_log_heating_off"));
      }
      return html`${heading}
        <div class="log-entry">
          <span class="log-time">${formatTimeSeconds(this.hass, new Date(entry.t))}</span>
          <span class="log-text">
            <span class="log-title">${title}</span>
            ${details.map((d) => html`<span class="log-detail">${d}</span>`)}
          </span>
        </div>`;
    });
    return html`
      <div class="log">
        ${items.length ? items : html`<div class="log-note">${this._t("lx_log_empty", { span })}</div>`}
        ${items.length
          ? html`<div class="log-note">${this._t("lx_log_footer", { count: items.length, span })}</div>`
          : nothing}
        <button class="log-link" @click=${() => this._moreInfo(view.entityId, "logbook")}>
          ${this._t("lx_log_open_ha")}
        </button>
      </div>
    `;
  }

  private _renderGraph(view: RoomView) {
    const now = Date.now();
    const hours = this._config!.hours ?? 24;
    const windowStart = now - hours * 3_600_000;
    const samples = this._liveSamples(view).filter((s) => s.t >= windowStart - 3_600_000);
    // Draw the span there is data for, so a young recorder still gives a graph.
    const start = Math.max(windowStart, samples[0]?.t ?? windowStart);
    const spanMinutes = Math.round((now - start) / 60_000);
    const temps = samples.flatMap((s) => [s.current, s.target]).filter((v): v is number => v !== null);
    if (samples.length < 2 || !temps.length || spanMinutes < 10) {
      return html`<div class="graph empty">–</div>`;
    }
    const W = 300;
    const H = 80;
    const lo = Math.floor(Math.min(...temps) - 0.5);
    const hi = Math.ceil(Math.max(...temps) + 0.5);
    const x = (t: number) => ((Math.max(t, start) - start) / (now - start)) * W;
    const y = (v: number) => H - ((v - lo) / (hi - lo || 1)) * (H - 8) - 4;
    const line = (key: "current" | "target", step: boolean) => {
      let d = "";
      let prev: number | null = null;
      for (const s of samples) {
        const v = s[key];
        if (v === null) continue;
        if (!d) d = `M ${x(s.t).toFixed(1)} ${y(v).toFixed(1)}`;
        else if (step && prev !== null) d += ` L ${x(s.t).toFixed(1)} ${y(prev).toFixed(1)} L ${x(s.t).toFixed(1)} ${y(v).toFixed(1)}`;
        else d += ` L ${x(s.t).toFixed(1)} ${y(v).toFixed(1)}`;
        prev = v;
      }
      return d;
    };
    const bands = samples
      .map((s, i) => ({ s, next: samples[i + 1]?.t ?? now }))
      .filter(({ s }) => s.heating)
      .map(({ s, next }) => svg`<rect class="heat-band" x=${x(s.t)} y="0" width=${Math.max(x(next) - x(s.t), 0.5)} height=${H}></rect>`);
    return html`
      <div class="graph" @click=${() => this._moreInfo(view.entityId, "history")}>
        <svg viewBox=${`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img">
          ${bands}
          <path class="target-line" d=${line("target", true)}></path>
          <path class="temp-line" d=${line("current", false)}></path>
        </svg>
        <div class="graph-axis">
          <span>−${formatMinutes(this.hass, spanMinutes >= 120 ? Math.round(spanMinutes / 60) * 60 : spanMinutes)}</span>
          <span>${formatNumber(this.hass, lo, 0)}–${formatNumber(this.hass, hi, 0)}°</span>
        </div>
      </div>
    `;
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
      --lx-green: #69c350;
      --lx-eco: #8fa3b8;
      --lx-protect: #4a90e2;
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
      text-align: center;
      font-size: 0.9em;
      color: var(--secondary-text-color);
      cursor: pointer;
    }
    .hero {
      display: flex;
      justify-content: center;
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
      font-size: 34px;
    }
    .temp-medium .deg {
      font-size: 22px;
    }
    .temp-medium .decimal {
      font-size: 16px;
      color: var(--secondary-text-color);
      align-self: flex-end;
      margin: 0 0 3px -8px;
    }
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .pill {
      all: unset;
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
      text-transform: uppercase;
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
    .hero.heating .temp-hero,
    .compact.heating .temp-medium {
      color: var(--lx-heat);
    }
    .hero.cooling .temp-hero,
    .compact.cooling .temp-medium {
      color: var(--lx-cool);
    }
    .hero.heating .decimal,
    .hero.cooling .decimal,
    .compact.heating .decimal,
    .compact.cooling .decimal {
      color: inherit;
      opacity: 0.6;
    }
    /* The warm (or cold) glow behind the card, as in the Loxone app. */
    ha-card.full.heating {
      background:
        radial-gradient(circle at 0% 18%, color-mix(in srgb, var(--lx-heat) 22%, transparent), transparent 55%),
        var(--ha-card-background, var(--card-background-color));
    }
    ha-card.full.cooling {
      background:
        radial-gradient(circle at 0% 18%, color-mix(in srgb, var(--lx-cool) 22%, transparent), transparent 55%),
        var(--ha-card-background, var(--card-background-color));
    }
    .pill.cool ha-icon:first-child {
      color: var(--lx-cool);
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
    .day {
      position: relative;
      margin: 26px 2px 2px;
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
      display: flex;
      flex-direction: column;
      gap: 4px;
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
    .tile-value {
      font-size: 1.25em;
      color: var(--primary-text-color);
      margin-top: auto;
    }
    .tile-hint {
      font-size: 0.75em;
      color: var(--secondary-text-color);
    }
    .tile-hint.warning {
      color: var(--lx-warning);
    }
    .rows {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .row {
      all: unset;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 14px;
      border-radius: 10px;
      background: var(--lx-surface-2);
      color: var(--primary-text-color);
      cursor: pointer;
    }
    .log {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 0 2px;
    }
    .log-date {
      font-size: 0.9em;
      color: var(--primary-text-color);
      margin-top: 4px;
    }
    .log-entry {
      display: grid;
      grid-template-columns: 72px minmax(0, 1fr);
      gap: 10px;
      padding: 12px;
      border-radius: 12px;
      background: var(--lx-surface-2);
    }
    .log-time {
      font-size: 0.85em;
      color: var(--secondary-text-color);
      font-variant-numeric: tabular-nums;
    }
    .log-text {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .log-title {
      color: var(--primary-text-color);
      font-weight: 500;
    }
    .log-detail {
      font-size: 0.9em;
      color: var(--secondary-text-color);
    }
    .log-note {
      font-size: 0.8em;
      color: var(--secondary-text-color);
    }
    .log-link {
      all: unset;
      font-size: 0.85em;
      color: var(--primary-color);
      cursor: pointer;
    }
    .graph {
      padding: 0 4px;
      cursor: pointer;
    }
    .graph.empty {
      text-align: center;
      color: var(--secondary-text-color);
    }
    .graph svg {
      width: 100%;
      height: 80px;
      display: block;
    }
    .heat-band {
      fill: var(--lx-heat);
      opacity: 0.15;
    }
    .temp-line {
      fill: none;
      stroke: var(--primary-text-color);
      stroke-width: 1.5;
      vector-effect: non-scaling-stroke;
    }
    .target-line {
      fill: none;
      stroke: var(--lx-green);
      stroke-width: 1.5;
      stroke-dasharray: 4 3;
      vector-effect: non-scaling-stroke;
    }
    .graph-axis {
      display: flex;
      justify-content: space-between;
      font-size: 0.75em;
      color: var(--secondary-text-color);
    }
    .compact {
      padding: 10px 14px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .compact-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      --mdc-icon-size: 18px;
    }
    .compact-name {
      font-size: 0.9em;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .compact-body {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 8px;
    }
    .compact-sub {
      font-size: 0.8em;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
      padding-bottom: 4px;
    }
    .flame {
      color: var(--lx-heat);
    }
    .critical-text {
      color: var(--lx-critical);
    }
    .missing {
      color: var(--secondary-text-color);
    }
  `;
}
