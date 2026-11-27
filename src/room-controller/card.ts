import { LitElement, css, html, nothing, svg, type PropertyValues } from "lit";

import { formatKw, formatMinutes, formatNumber, localize, type StringKey } from "../localize";
import type { HomeAssistant, LovelaceCardConfig } from "../types";
import {
  OVERRIDE_REASON,
  ROOM_CONTROLLER_MODEL,
  buildRoomView,
  heatingShare,
  humidityLevel,
  minutesToTarget,
  samplesFromHistory,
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

// Dial geometry: a 270° arc open at the bottom.
const DIAL = { cx: 100, cy: 100, r: 80, start: 135, sweep: 270 };

const polar = (deg: number, r = DIAL.r) => {
  const rad = (deg * Math.PI) / 180;
  return { x: DIAL.cx + r * Math.cos(rad), y: DIAL.cy + r * Math.sin(rad) };
};

const arc = (from: number, to: number) => {
  const a = polar(from);
  const b = polar(to);
  const large = to - from > 180 ? 1 : 0;
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${DIAL.r} ${DIAL.r} 0 ${large} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
};

export class LoxoneRoomControllerCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
    _pending: { state: true },
    _samples: { state: true },
    _energyToday: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: RoomControllerCardConfig;
  private _pending?: number;
  private _samples: Sample[] = [];
  private _energyToday: number | null = null;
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
    if (changed) {
      this._loadedFor = undefined;
      this._samples = [];
    }
  }

  getCardSize(): number {
    if (this._config?.compact) return 1;
    return 6 + (this._config?.show_graph ? 2 : 0) + (this._config?.show_insights ? 1 : 0);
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
    const hours = config.hours ?? 24;
    const start = new Date(Date.now() - hours * 3_600_000).toISOString();
    try {
      if (config.show_graph || config.show_insights) {
        const result = await hass.callWS<Record<string, Array<Record<string, never>>>>({
          type: "history/history_during_period",
          start_time: start,
          entity_ids: [config.entity],
          minimal_response: false,
          no_attributes: false,
          significant_changes_only: false,
        });
        this._samples = samplesFromHistory(result[config.entity] ?? []);
      }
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
    const last = this._samples[this._samples.length - 1];
    const live: Sample = {
      t: now,
      current: view.current,
      target: view.target,
      heating: view.hvacAction === "heating",
    };
    return last && now - last.t < 1000 ? this._samples : [...this._samples, live];
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _temp(value: number | null, decimals = 1): string {
    return value === null ? "–" : `${formatNumber(this.hass, value, decimals)}°`;
  }

  private _moreInfo(entityId: string | undefined): void {
    if (!entityId) return;
    this.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }),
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

  private _presetLabel(preset: string): string {
    if (preset === "schedule") return this._t("rc_schedule");
    return preset;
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

  private _status(view: RoomView) {
    const chips = [];
    if (view.hvacMode === "off") chips.push(html`<span class="chip off">${this._t("rc_off")}</span>`);
    else if (view.hvacAction === "heating") {
      chips.push(html`<span class="chip heating"><ha-icon icon="mdi:fire"></ha-icon>${this._t("rc_heating")}</span>`);
    } else if (view.hvacAction === "cooling") {
      chips.push(html`<span class="chip cooling"><ha-icon icon="mdi:snowflake"></ha-icon>${this._t("rc_cooling")}</span>`);
    }
    if (view.loadShedding) {
      chips.push(html`<span class="chip critical"><ha-icon icon="mdi:power-plug-off"></ha-icon>${this._t("rc_load_shedding")}</span>`);
    }
    if (view.windowOpen) {
      chips.push(html`<span class="chip warning"><ha-icon icon="mdi:window-open-variant"></ha-icon>${this._t("rc_window")}</span>`);
    }
    const reasonKey = view.overrideReason ? REASON_KEYS[view.overrideReason] : undefined;
    if (view.overrideReason && !view.loadShedding && !view.windowOpen) {
      chips.push(html`<span class="chip info" @click=${() => this._moreInfo(view.siblings.overrideReason)}
        >${reasonKey ? this._t(reasonKey) : view.overrideReason}</span>`);
    }
    return chips;
  }

  private _renderCompact(view: RoomView, name: string) {
    const heating = view.hvacAction === "heating";
    return html`
      <ha-card class="compact" @click=${() => this._moreInfo(view.entityId)}>
        <div class="compact-head">
          <span class="compact-name">${name}</span>
          <ha-icon class=${heating ? "heating-icon" : "idle-icon"} icon=${heating ? "mdi:fire" : "mdi:thermometer"}></ha-icon>
        </div>
        <div class="compact-body">
          <span class="compact-temp">${this._temp(view.current)}</span>
          <span class="compact-sub">
            ${view.loadShedding
              ? html`<span class="critical-text">${this._t("rc_load_shedding")}</span>`
              : view.windowOpen
                ? this._t("rc_window")
                : html`→ ${this._temp(view.target)}`}
          </span>
        </div>
      </ha-card>
    `;
  }

  private _renderFull(view: RoomView, name: string) {
    const target = this._pending ?? view.target;
    return html`
      <ha-card>
        <div class="header">
          <div class="title" @click=${() => this._moreInfo(view.entityId)}>${name}</div>
          <div class="chips">${this._status(view)}</div>
        </div>
        ${this._renderDial(view, target)}
        ${this._renderModes(view)}
        ${this._config!.show_insights ? this._renderInsights(view) : nothing}
        ${this._config!.show_graph ? this._renderGraph(view) : nothing}
      </ha-card>
    `;
  }

  private _renderDial(view: RoomView, target: number | null) {
    // Show a comfortable range around the values rather than 5-40 °C.
    const values = [view.current, target, view.comfortTemperature].filter((v): v is number => v !== null);
    const lo = Math.max(view.minTemp, Math.floor(Math.min(15, ...values) - 1));
    const hi = Math.min(view.maxTemp, Math.ceil(Math.max(28, ...values) + 1));
    const angle = (v: number) => DIAL.start + (Math.min(Math.max(v, lo), hi) - lo) / (hi - lo) * DIAL.sweep;
    const end = DIAL.start + DIAL.sweep;
    const off = view.hvacMode === "off";
    const heating = view.hvacAction === "heating";
    const cooling = view.hvacAction === "cooling";
    const tone = off ? "off" : heating ? "heating" : cooling ? "cooling" : "idle";
    const cur = view.current !== null ? angle(view.current) : null;
    const tgt = target !== null ? angle(target) : null;
    const comfort = view.comfortTemperature !== null ? angle(view.comfortTemperature) : null;
    const segment =
      cur !== null && tgt !== null && Math.abs(tgt - cur) > 0.5 ? arc(Math.min(cur, tgt), Math.max(cur, tgt)) : null;
    const delta =
      view.comfortTemperature !== null && target !== null && Math.abs(target - view.comfortTemperature) >= 0.25
        ? target - view.comfortTemperature
        : null;

    return html`
      <div class="dial-wrap">
        <div class="dial ${tone}" @click=${() => this._moreInfo(view.entityId)}>
          <svg viewBox="0 0 200 175" role="img" aria-label=${`${this._temp(view.current)} → ${this._temp(target)}`}>
            <path class="track" d=${arc(DIAL.start, end)}></path>
            ${segment ? svg`<path class="segment" d=${segment}></path>` : nothing}
            ${comfort !== null
              ? svg`<circle class="comfort" cx=${polar(comfort, DIAL.r + 13).x} cy=${polar(comfort, DIAL.r + 13).y} r="2.5"></circle>`
              : nothing}
            ${cur !== null ? svg`<circle class="current" cx=${polar(cur).x} cy=${polar(cur).y} r="5"></circle>` : nothing}
            ${tgt !== null ? svg`<circle class="target" cx=${polar(tgt).x} cy=${polar(tgt).y} r="9"></circle>` : nothing}
            <text class="big" x="100" y="102" text-anchor="middle">${this._temp(view.current)}</text>
            <text class="small" x="100" y="128" text-anchor="middle">
              ${this._t("rc_target")} ${this._temp(target)}${this._pending !== undefined ? " …" : ""}
            </text>
            ${view.humidity !== null
              ? svg`<text class="small dim" x="100" y="70" text-anchor="middle">${formatNumber(this.hass, view.humidity, 0)} % ${this._t("rc_humidity_short")}</text>`
              : nothing}
            ${delta !== null
              ? svg`<text class="tiny dim" x="100" y="146" text-anchor="middle">${this._t("rc_comfort_delta", {
                  delta: `${delta > 0 ? "+" : "−"}${formatNumber(this.hass, Math.abs(delta), 1)}°`,
                })}</text>`
              : nothing}
          </svg>
        </div>
        <div class="nudges">
          <button class="nudge" ?disabled=${off || target === null} @click=${() => this._nudge(view, -1)} aria-label="-">
            <ha-icon icon="mdi:minus"></ha-icon>
          </button>
          <button class="nudge" ?disabled=${off || target === null} @click=${() => this._nudge(view, 1)} aria-label="+">
            <ha-icon icon="mdi:plus"></ha-icon>
          </button>
        </div>
      </div>
    `;
  }

  private _renderModes(view: RoomView) {
    const presets = view.presetModes.filter((p) => p !== "paused_door_window");
    const off = view.hvacMode === "off";
    const auto = view.hvacModes.includes("auto") ? "auto" : view.hvacModes.find((m) => m !== "off");
    return html`
      <div class="modes">
        ${presets.map(
          (preset) => html`<button
            class="mode ${!off && view.presetMode === preset ? "active" : ""}"
            @click=${() => {
              if (off && auto) this._call("set_hvac_mode", { hvac_mode: auto });
              this._call("set_preset_mode", { preset_mode: preset });
            }}
          >
            ${this._presetLabel(preset)}
          </button>`,
        )}
        ${view.hvacModes.includes("off")
          ? html`<button
              class="mode ${off ? "active off" : ""}"
              @click=${() => this._call("set_hvac_mode", { hvac_mode: off && auto ? auto : "off" })}
            >
              <ha-icon icon="mdi:power"></ha-icon>${this._t("rc_off")}
            </button>`
          : nothing}
      </div>
    `;
  }

  private _renderInsights(view: RoomView) {
    const now = Date.now();
    const samples = this._liveSamples(view);
    const hours = this._config!.hours ?? 24;
    const trend = temperatureTrend(samples, now);
    const eta = minutesToTarget(view.current, this._pending ?? view.target, trend);
    const windowStart = now - hours * 3_600_000;
    const share = heatingShare(samples, windowStart, now);
    const coveredMinutes = samples.length
      ? Math.round((now - Math.max(samples[0].t, windowStart)) / 60_000)
      : 0;
    const humidity = humidityLevel(view.humidity);
    const power = this._config!.heating_power ? this.hass!.states[this._config!.heating_power] : undefined;
    const powerValue = power ? Number.parseFloat(power.state) : NaN;
    const powerKw =
      Number.isFinite(powerValue) && power
        ? power.attributes.unit_of_measurement === "W" ? powerValue / 1000 : powerValue
        : null;
    const items = [];

    if (eta !== null) {
      items.push(html`<div class="insight"><ha-icon icon="mdi:timer-sand"></ha-icon>${this._t("rc_eta", {
        target: this._temp(this._pending ?? view.target),
        time: formatMinutes(this.hass, eta),
      })}</div>`);
    } else if (view.current !== null && view.target !== null && Math.abs(view.target - view.current) < 0.25) {
      items.push(html`<div class="insight"><ha-icon icon="mdi:check-circle-outline"></ha-icon>${this._t("rc_eta_hold")}</div>`);
    }
    if (trend !== null && Math.abs(trend) >= 0.05) {
      items.push(html`<div class="insight"><ha-icon icon=${trend > 0 ? "mdi:trending-up" : "mdi:trending-down"}></ha-icon>${this._t(
        "rc_trend",
        { trend: `${trend > 0 ? "+" : "−"}${formatNumber(this.hass, Math.abs(trend), 1)}` },
      )}</div>`);
    }
    if (share !== null && coveredMinutes >= 10) {
      items.push(html`<div class="insight"><ha-icon icon="mdi:fire-circle"></ha-icon>${this._t("rc_heating_share", {
        share: `${Math.round(share * 100)} %`,
        span: formatMinutes(this.hass, coveredMinutes >= 120 ? Math.round(coveredMinutes / 60) * 60 : coveredMinutes),
      })}</div>`);
    }
    if (powerKw !== null) {
      items.push(html`<div class="insight clickable" @click=${() => this._moreInfo(this._config!.heating_power)}>
        <ha-icon icon="mdi:flash"></ha-icon>${this._t("rc_power_now", { power: formatKw(this.hass, powerKw) })}</div>`);
    }
    if (this._energyToday !== null) {
      items.push(html`<div class="insight clickable" @click=${() => this._moreInfo(this._config!.heating_energy)}>
        <ha-icon icon="mdi:lightning-bolt-circle"></ha-icon>${this._t("rc_energy_today", {
          energy: `${formatNumber(this.hass, this._energyToday, 1)} kWh`,
        })}</div>`);
    }
    if (humidity && humidity !== "ok") {
      items.push(html`<div class="insight ${humidity}"><ha-icon icon="mdi:water-percent"></ha-icon>${this._t(
        humidity === "dry" ? "rc_humidity_dry" : "rc_humidity_humid",
      )}</div>`);
    }
    return items.length ? html`<div class="insights">${items}</div>` : nothing;
  }

  private _renderGraph(view: RoomView) {
    const now = Date.now();
    const hours = this._config!.hours ?? 24;
    const windowStart = now - hours * 3_600_000;
    const all = this._liveSamples(view).filter((s) => s.t >= windowStart - 3_600_000);
    // Draw the span there is data for, so a young recorder still gives a graph.
    const start = Math.max(windowStart, all[0]?.t ?? windowStart);
    const samples = all;
    const spanMinutes = Math.round((now - start) / 60_000);
    const temps = samples.flatMap((s) => [s.current, s.target]).filter((v): v is number => v !== null);
    if (samples.length < 2 || !temps.length || spanMinutes < 10) return nothing;
    const W = 300;
    const H = 70;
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
    const heatBands = samples
      .map((s, i) => ({ s, next: samples[i + 1]?.t ?? now }))
      .filter(({ s }) => s.heating)
      .map(({ s, next }) => svg`<rect class="heat-band" x=${x(s.t)} y="0" width=${Math.max(x(next) - x(s.t), 0.5)} height=${H}></rect>`);

    return html`
      <div class="graph" @click=${() => this._moreInfo(view.entityId)}>
        <svg viewBox=${`0 0 ${W} ${H}`} preserveAspectRatio="none">
          ${heatBands}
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
      --rc-heat: var(--state-climate-heat-color, #ff8100);
      --rc-cool: var(--state-climate-cool-color, #2b9af9);
      --rc-idle: var(--success-color, #69c350);
      --rc-off: var(--disabled-color, #bdbdbd);
      --rc-critical: var(--error-color, #db4437);
      --rc-warning: var(--warning-color, #f4b400);
      --rc-track: var(--secondary-background-color, rgba(127, 127, 127, 0.25));
    }
    :host {
      display: block;
      height: 100%;
    }
    ha-card {
      padding: 16px;
      overflow: hidden;
      box-sizing: border-box;
      height: 100%;
    }
    .header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .title {
      font-size: 1.2em;
      font-weight: 500;
      color: var(--primary-text-color);
      cursor: pointer;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      justify-content: flex-end;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 0.8em;
      font-weight: 500;
      padding: 2px 10px;
      border-radius: 12px;
      background: var(--rc-track);
      color: var(--primary-text-color);
      --mdc-icon-size: 16px;
    }
    .chip.heating {
      background: color-mix(in srgb, var(--rc-heat) 22%, transparent);
      color: var(--rc-heat);
    }
    .chip.cooling {
      background: color-mix(in srgb, var(--rc-cool) 22%, transparent);
      color: var(--rc-cool);
    }
    .chip.critical {
      background: var(--rc-critical);
      color: #fff;
    }
    .chip.warning {
      background: var(--rc-warning);
      color: #000;
    }
    .chip.info {
      cursor: pointer;
    }
    .dial-wrap {
      position: relative;
      max-width: 280px;
      margin: 4px auto 0;
    }
    .dial {
      cursor: pointer;
      width: 100%;
    }
    .nudges {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      display: flex;
      justify-content: space-between;
      pointer-events: none;
    }
    .nudges .nudge {
      pointer-events: auto;
    }
    .dial svg {
      width: 100%;
      display: block;
    }
    .track {
      fill: none;
      stroke: var(--rc-track);
      stroke-width: 12;
      stroke-linecap: round;
    }
    .segment {
      fill: none;
      stroke: var(--rc-idle);
      stroke-width: 12;
      stroke-linecap: round;
      transition: d 0.4s ease;
    }
    .heating .segment {
      stroke: var(--rc-heat);
    }
    .cooling .segment {
      stroke: var(--rc-cool);
    }
    .current {
      fill: var(--primary-text-color);
    }
    .target {
      fill: var(--card-background-color, #fff);
      stroke: var(--rc-idle);
      stroke-width: 4;
    }
    .heating .target {
      stroke: var(--rc-heat);
    }
    .cooling .target {
      stroke: var(--rc-cool);
    }
    .off .target {
      stroke: var(--rc-off);
    }
    .comfort {
      fill: var(--secondary-text-color);
    }
    text {
      fill: var(--primary-text-color);
      font-family: inherit;
    }
    .big {
      font-size: 36px;
      font-weight: 400;
    }
    .small {
      font-size: 13px;
    }
    .tiny {
      font-size: 10px;
    }
    .dim {
      fill: var(--secondary-text-color);
    }
    .nudge {
      all: unset;
      box-sizing: border-box;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--rc-track);
      color: var(--primary-text-color);
      cursor: pointer;
    }
    .nudge:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .nudge:focus-visible,
    .mode:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .modes {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      justify-content: center;
      margin: 8px 0 4px;
    }
    .mode {
      all: unset;
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 6px 12px;
      border-radius: 16px;
      background: var(--rc-track);
      color: var(--primary-text-color);
      font-size: 0.9em;
      cursor: pointer;
      --mdc-icon-size: 16px;
    }
    .mode.active {
      background: var(--rc-idle);
      color: #fff;
    }
    .mode.active.off {
      background: var(--rc-off);
      color: #000;
    }
    .insights {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 14px;
      justify-content: center;
      margin: 10px 0 4px;
      font-size: 0.85em;
      color: var(--secondary-text-color);
    }
    .insight {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      --mdc-icon-size: 16px;
    }
    .insight.clickable {
      cursor: pointer;
    }
    .insight.dry,
    .insight.humid {
      color: var(--rc-warning);
    }
    .graph {
      margin-top: 10px;
      cursor: pointer;
    }
    .graph svg {
      width: 100%;
      height: 70px;
      display: block;
    }
    .heat-band {
      fill: var(--rc-heat);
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
      stroke: var(--rc-heat);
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
    .compact-body {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin-top: 2px;
    }
    .compact-name {
      font-weight: 500;
      color: var(--primary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .compact-sub {
      font-size: 0.85em;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .compact-temp {
      flex: none;
      font-size: 1.4em;
      color: var(--primary-text-color);
    }
    .heating-icon {
      color: var(--rc-heat);
    }
    .idle-icon {
      color: var(--secondary-text-color);
    }
    .critical-text {
      color: var(--rc-critical);
    }
    .missing {
      color: var(--secondary-text-color);
    }
  `;
}
