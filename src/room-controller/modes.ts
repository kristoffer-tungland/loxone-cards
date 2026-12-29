/**
 * The room controller's mode menu, as in the Loxone app: the schedule, or
 * comfort, eco, building protection or a fixed setpoint until a time of your
 * choice. It only
 * tells the card what was chosen (`room-action`); the card sends it.
 *
 * Its second page sets the temperatures the modes stand for, on the app's
 * scale (`temperature-change`).
 */

import { LitElement, css, html, nothing } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { formatNumber, formatTime, formatUntil, localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import {
  TIMED_MODES,
  defaultEnd,
  operatingModes,
  stepTarget,
  toLocalInput,
  tomorrowAt,
  type OperatingMode,
  type RoomView,
  type RunningMode,
} from "./model";

import { modeRange, stepStored, temperatureRows, type StoredValues, type TemperatureKey, type TemperatureRow } from "./temperatures";

export const MODES_TAG = "loxone-room-modes";

/** A PyLoxone service with its data, or `off`. */
export interface RoomAction {
  service: "set_temperature_mode" | "set_fixed_setpoint" | "return_to_schedule" | "set_operating_mode" | "off";
  data: { mode?: string; temperature?: number; until?: string };
}

/** A new stored value: a temperature, or the offset for eco. */
export interface TemperatureChange {
  key: TemperatureKey;
  value: number;
}

interface Draft {
  mode: RunningMode;
  /** The value of the date and time field. */
  end: string;
  temperature: number;
  unlimited: boolean;
  /** The mode runs already: its end is changed. */
  running: boolean;
  invalid: boolean;
}

const MODES: Record<RunningMode, { label: StringKey; text: StringKey; icon: string }> = {
  comfort: { label: "rm_comfort", text: "rm_comfort_text", icon: "mdi:thermometer-lines" },
  eco: { label: "rm_eco", text: "rm_eco_text", icon: "mdi:leaf" },
  building_protection: { label: "rm_protection", text: "rm_protection_text", icon: "mdi:shield-outline" },
  fixed: { label: "lx_fixed", text: "rm_fixed_text", icon: "mdi:circle-double" },
};

export const OPERATING: Record<OperatingMode, { label: StringKey; text?: StringKey; icon: string }> = {
  auto: { label: "lx_hvac_auto", text: "ro_auto_text", icon: "mdi:sun-snowflake-variant" },
  cooling: { label: "ro_cooling", text: "ro_cooling_text", icon: "mdi:snowflake" },
  heating: { label: "ro_heating", text: "ro_heating_text", icon: "mdi:fire" },
  off: { label: "rc_off", icon: "mdi:power" },
};

/** The scale from warm to cold; comfort is at the inner end of each half. */
const SCALE: Array<{ group: "heating" | "cooling"; keys: TemperatureKey[] }> = [
  { group: "cooling", keys: ["heat_protection", "eco_cooling_offset", "comfort_cooling"] },
  { group: "heating", keys: ["comfort_heating", "eco_heating_offset", "frost_protection"] },
];

const TEMPERATURES: Record<TemperatureKey, { label: StringKey; aria: StringKey; dot?: string }> = {
  comfort_heating: { label: "rm_comfort", aria: "rm_heating", dot: "comfort" },
  eco_heating_offset: { label: "rm_eco", aria: "rm_heating", dot: "eco" },
  frost_protection: { label: "rm_frost", aria: "rm_heating" },
  comfort_cooling: { label: "rm_comfort", aria: "rm_cooling", dot: "comfort" },
  eco_cooling_offset: { label: "rm_eco", aria: "rm_cooling", dot: "eco" },
  heat_protection: { label: "rm_heat_protection", aria: "rm_cooling" },
};

export type ModesPage = "modes" | "temperatures" | "schedule" | "operating";

export class LoxoneRoomModes extends LitElement {
  static properties = {
    hass: { attribute: false },
    view: { attribute: false },
    offerOff: { attribute: false },
    offerOperating: { attribute: false },
    temperatures: { attribute: false },
    temperaturesFailed: { attribute: false },
    hasSchedule: { attribute: false },
    _draft: { state: true },
    page: { attribute: false },
    _tile: { state: true },
  };

  hass?: HomeAssistant;
  view?: RoomView;
  /** Off is a choice here where the card has no menu for the operating mode. */
  offerOff = false;
  /** The same, for all operating modes: a row that opens their page. */
  offerOperating = false;
  /** The stored temperatures; left out when PyLoxone cannot change them. */
  temperatures?: StoredValues;
  /** The controller did not take the last change. */
  temperaturesFailed = false;
  /** PyLoxone reports the schedule, so there is a page for it. */
  hasSchedule = false;
  private _draft: Draft | null = null;
  page: ModesPage = "modes";
  /** The temperature whose − / + are open; one at a time, as in the app. */
  private _tile: TemperatureKey | null = null;

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  /** The card holds the page: the dialog has its heading and the back button. */
  private _go(page: ModesPage): void {
    this.dispatchEvent(new CustomEvent<ModesPage>("modes-page", { detail: page }));
  }

  private _choose(action: RoomAction): void {
    this.dispatchEvent(new CustomEvent<RoomAction>("room-action", { detail: action }));
  }

  private _toggle(mode: RunningMode): void {
    if (this._draft?.mode === mode) {
      this._draft = null;
      return;
    }
    const view = this.view!;
    const running = view.runningMode === mode && (view.until !== null || view.manual);
    this._draft = {
      mode,
      running,
      end: toLocalInput(running && view.until !== null ? new Date(view.until) : defaultEnd(new Date())),
      temperature: stepTarget(view, view.target ?? view.current ?? 21),
      unlimited: running && view.manual,
      invalid: false,
    };
  }

  private _change(change: Partial<Draft>): void {
    if (this._draft) this._draft = { ...this._draft, invalid: false, ...change };
  }

  private _start(): void {
    const draft = this._draft!;
    const unlimited = draft.mode === "fixed" && draft.unlimited;
    const end = Date.parse(draft.end);
    if (!unlimited && !(end > Date.now())) {
      this._change({ invalid: true });
      return;
    }
    const until = unlimited ? {} : { until: new Date(end).toISOString() };
    this._choose(
      draft.mode === "fixed"
        ? { service: "set_fixed_setpoint", data: { temperature: draft.temperature, ...until } }
        : { service: "set_temperature_mode", data: { mode: draft.mode, ...until } },
    );
  }

  /** 21.5° and 19°, as the app writes them here. */
  private _degrees(value: number): string {
    const rounded = Math.round(value * 10) / 10;
    return `${formatNumber(this.hass, rounded, Number.isInteger(rounded) ? 0 : 1)}°`;
  }

  /** "> 21.5°", "< 25°" or "15° – 28°" */
  private _range(mode: RunningMode, rows: TemperatureRow[]): string {
    if (mode === "fixed") return "";
    const { min, max } = modeRange(mode, rows);
    if (min !== null && max !== null) return ` (${this._degrees(min)}\u00a0–\u2060\u00a0${this._degrees(max)})`;
    if (min !== null) return ` (>\u00a0${this._degrees(min)})`;
    return max !== null ? ` (<\u00a0${this._degrees(max)})` : "";
  }

  protected render() {
    const view = this.view;
    if (!view) return nothing;
    if (this.page === "operating") return this._renderOperating(view);
    if (this.page === "temperatures" && this.temperatures) return this._renderTemperatures(view, this.temperatures);
    const rows = temperatureRows(this.temperatures ?? {}, view.hvacModes);
    const off = view.hvacMode === "off";
    // As in the app: a room that is off keeps its schedule, and a tap on it turns the room on.
    const scheduled = view.onSchedule || (off && !this.offerOff);
    return html`
      <div class="mode with-edit">
        <button
          class="item ${scheduled ? "selected" : ""}"
          aria-current=${scheduled ? "true" : "false"}
          ?disabled=${view.onSchedule}
          @click=${() => this._choose({ service: "return_to_schedule", data: {} })}
        >
          <ha-icon icon="mdi:calendar-blank-outline"></ha-icon>
          ${this._renderText(this._t("rc_schedule"), this._t("rm_schedule_text"))}
        </button>
        ${this.hasSchedule
          ? html`<button
              class="edit"
              aria-label=${this._t("rs_show")}
              title=${this._t("rs_show")}
              @click=${() => {
                this._draft = null;
                this._go("schedule");
              }}
            >
              <ha-icon icon="mdi:square-edit-outline"></ha-icon>
            </button>`
          : nothing}
        ${scheduled ? this._renderCurrent() : nothing}
      </div>
      ${([...TIMED_MODES, "fixed"] as RunningMode[]).map((mode) => this._renderMode(view, mode, rows))}
      ${this.offerOperating && view.operatingMode
        ? html`<button
            class="item"
            @click=${() => {
              this._draft = null;
              this._go("operating");
            }}
          >
            <ha-icon icon=${OPERATING[view.operatingMode].icon}></ha-icon>
            ${this._renderText(this._t("ro_title"), this._t(OPERATING[view.operatingMode].label))}
            <ha-icon icon="mdi:chevron-right"></ha-icon>
          </button>`
        : nothing}
      ${this.offerOff && view.hvacModes.includes("off")
        ? html`<button
            class="item ${off ? "selected" : ""}"
            aria-current=${off ? "true" : "false"}
            @click=${() => this._choose({ service: "off", data: {} })}
          >
            <ha-icon icon="mdi:power"></ha-icon>${this._renderText(this._t("rc_off"))}
            ${off ? this._renderCurrent() : nothing}
          </button>`
        : nothing}
      ${rows.length
        ? html`<button
            class="item to-temperatures"
            @click=${() => {
              this._draft = null;
              this._go("temperatures");
            }}
          >
            <ha-icon icon="mdi:tune-variant"></ha-icon>${this._renderText(this._t("rm_temperatures"))}
            <ha-icon icon="mdi:chevron-right"></ha-icon>
          </button>`
        : nothing}
    `;
  }

  /** What the room may do; the schedule or the chosen mode stays. */
  private _renderOperating(view: RoomView) {
    return operatingModes(view).map((mode) => {
      const { label, text, icon } = OPERATING[mode];
      const selected = mode === view.operatingMode;
      const about = mode === "auto" && !view.hvacModes.includes("cool") ? undefined : text;
      return html`<button
        class="item ${selected ? "selected" : ""}"
        aria-current=${selected ? "true" : "false"}
        ?disabled=${selected && !view.manual}
        @click=${() => this._choose({ service: "set_operating_mode", data: { mode } })}
      >
        <ha-icon icon=${icon}></ha-icon>${this._renderText(this._t(label), about ? this._t(about) : "")}
        ${selected ? this._renderCurrent() : nothing}
      </button>`;
    });
  }

  private _renderText(title: string, text = "") {
    return html`<span class="text"><span class="title">${title}</span>${text ? html`<span class="about">${text}</span>` : nothing}</span>`;
  }

  private _renderCurrent() {
    return html`<span class="current">${this._t("rm_current")}</span>`;
  }

  private _renderMode(view: RoomView, mode: RunningMode, rows: TemperatureRow[]) {
    const { label, text, icon } = MODES[mode];
    const selected = view.runningMode === mode && !view.onSchedule;
    const open = this._draft?.mode === mode;
    const about =
      selected && view.until !== null
        ? this._t("rm_until", { time: formatUntil(this.hass, new Date(view.until)) })
        : selected && view.manual
          ? this._t("rm_unlimited")
          : `${this._t(text)}${this._range(mode, rows)}`;
    return html`<div class="mode">
      <button
        class="item ${selected ? "selected" : ""}"
        aria-expanded=${open ? "true" : "false"}
        aria-current=${selected ? "true" : "false"}
        @click=${() => this._toggle(mode)}
      >
        <ha-icon icon=${icon}></ha-icon>${this._renderText(this._t(label), about)}
        ${selected ? this._renderCurrent() : nothing}
      </button>
      ${open ? this._renderDraft(view, this._draft!) : nothing}
    </div>`;
  }

  private _renderTemperatures(view: RoomView, values: StoredValues) {
    const rows = temperatureRows(values, view.hvacModes);
    return html`
      ${SCALE.map(({ group, keys }) => {
        const members = keys.flatMap((key) => rows.find((row) => row.key === key) ?? []);
        if (!members.length) return nothing;
        return html`<div class="scale ${group}">
          <span class="bar"></span>
          ${members.map((row) => this._renderTemperature(view, values, row))}
        </div>`;
      })}
      ${this.temperaturesFailed
        ? html`<div class="error" role="alert">${this._t("rm_temperature_failed")}</div>`
        : html`<div class="hint">${this._t("rm_temperatures_hint")}</div>`}
    `;
  }

  private _renderTemperature(view: RoomView, values: StoredValues, { key, group, temperature }: TemperatureRow) {
    const { label, aria, dot } = TEMPERATURES[key];
    const name = this._t(label);
    const fullName = dot ? `${name}, ${this._t(aria)}` : name;
    const open = this._tile === key;
    const step = (direction: 1 | -1, icon: string, sign: string) => {
      const value = stepStored(key, values, direction, view);
      return html`<button
        class="step"
        aria-label=${`${fullName} ${sign}`}
        ?disabled=${value === null || value === values[key]}
        @click=${() =>
          this.dispatchEvent(new CustomEvent<TemperatureChange>("temperature-change", { detail: { key, value: value! } }))}
      >
        <ha-icon icon=${icon}></ha-icon>
      </button>`;
    };
    return html`<div class="stop ${dot ?? "protection"}">
      <span class="tick"></span>
      <div class="tile">
        <button class="tile-head" aria-label=${`${fullName} ${this._degrees(temperature)}`} aria-expanded=${open ? "true" : "false"} @click=${() => (this._tile = open ? null : key)}>
          <span class="stored">
            ${dot ? html`<ha-icon class=${group} icon=${group === "heating" ? "mdi:fire" : "mdi:snowflake"}></ha-icon>` : nothing}
            ${this._degrees(temperature)}
          </span>
          <span class="kind">${dot ? html`<span class="dot ${dot}"></span>` : nothing}<span>${name}</span></span>
        </button>
        ${open ? html`<div class="steps">${step(-1, "mdi:minus", "−")}${step(1, "mdi:plus", "+")}</div>` : nothing}
      </div>
    </div>`;
  }

  private _renderDraft(view: RoomView, draft: Draft) {
    const now = new Date();
    const tomorrow = tomorrowAt(now, 6);
    const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000);
    const step = (direction: 1 | -1) =>
      this._change({ temperature: stepTarget(view, draft.temperature + direction * view.step) });
    const quick = (label: string, end: () => Date) =>
      html`<button class="chip" @click=${() => this._change({ end: toLocalInput(end()) })}>${label}</button>`;
    return html`<div class="panel">
      ${draft.mode === "fixed"
        ? html`<div class="setpoint">
              <button class="step" aria-label="−" @click=${() => step(-1)}><ha-icon icon="mdi:minus"></ha-icon></button>
              <span class="temperature">${formatNumber(this.hass, draft.temperature, 1)}°</span>
              <button class="step" aria-label="+" @click=${() => step(1)}><ha-icon icon="mdi:plus"></ha-icon></button>
            </div>
            <label class="line">
              <span>${this._t("rm_unlimited")}</span>
              <input
                type="checkbox"
                .checked=${draft.unlimited}
                @change=${(ev: Event) => this._change({ unlimited: (ev.target as HTMLInputElement).checked })}
              />
            </label>`
        : nothing}
      ${draft.mode === "fixed" && draft.unlimited
        ? nothing
        : html`<div class="chips">
              ${quick(this._t("rm_hours", { hours: 1 }), () => inHours(1))}
              ${quick(this._t("rm_hours", { hours: 3 }), () => inHours(3))}
              ${quick(this._t("rm_tomorrow", { time: formatTime(this.hass, tomorrow) }), () => tomorrow)}
            </div>
            <label class="line">
              <span>${this._t("rm_end")}</span>
              <input
                type="datetime-local"
                aria-invalid=${draft.invalid ? "true" : "false"}
                min=${toLocalInput(now)}
                .value=${draft.end}
                @change=${(ev: Event) => this._change({ end: (ev.target as HTMLInputElement).value })}
              />
            </label>
            ${draft.invalid ? html`<div class="error" role="alert">${this._t("rm_past")}</div>` : nothing}`}
      <button class="start" @click=${() => this._start()}>${this._t(draft.running ? "rm_change" : "rm_start")}</button>
    </div>`;
  }

  static styles = [css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 14px;
      font-weight: 400;
      color: var(--primary-text-color);
    }
    button {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      cursor: pointer;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .item {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      min-height: 46px;
      padding: 9px 12px;
      border-radius: 10px;
      background: var(--lx-surface);
      --mdc-icon-size: 22px;
    }
    .item:hover:not(:disabled) {
      background: color-mix(in srgb, var(--primary-text-color) 8%, var(--lx-surface));
    }
    .item:disabled {
      cursor: default;
    }
    .mode {
      border-radius: 10px;
      background: var(--lx-surface);
    }
    .mode .item {
      background: none;
    }
    .with-edit {
      display: flex;
      align-items: center;
      gap: 8px;
      padding-right: 12px;
    }
    .with-edit .item {
      flex: 1;
      min-width: 0;
      width: auto;
      padding-right: 0;
    }
    .edit {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border-radius: 8px;
      background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
      --mdc-icon-size: 20px;
    }
    .text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .selected .title {
      font-weight: 700;
    }
    .about {
      font-size: 0.9em;
      line-height: 1.3;
      color: var(--secondary-text-color);
    }
    /* As high as the pencil beside it. */
    .current {
      flex: none;
      display: inline-flex;
      align-items: center;
      box-sizing: border-box;
      height: 36px;
      padding: 0 10px;
      border-radius: 8px;
      background: color-mix(in srgb, var(--lx-green) 26%, transparent);
      color: color-mix(in srgb, var(--lx-green) 75%, var(--primary-text-color));
      font-size: 0.75em;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.02em;
    }
    ha-icon {
      flex: none;
      color: var(--primary-text-color);
    }
    .panel {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 4px 12px 12px;
    }
    .setpoint {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 12px;
    }
    .temperature {
      min-width: 64px;
      text-align: center;
      font-size: 22px;
      font-weight: 300;
      font-variant-numeric: tabular-nums;
    }
    .step {
      height: 36px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 8px;
      background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
      --mdc-icon-size: 20px;
    }
    .step:disabled {
      opacity: 0.4;
      cursor: default;
    }
    /* Comfort and eco to the left of the bar, the protections to the right. */
    .scale {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .scale.cooling {
      padding: 6px 0 26px;
    }
    .scale.heating {
      padding: 26px 0 6px;
    }
    .scale.cooling:has(.comfort) {
      padding-bottom: 0;
    }
    .scale.heating:has(.comfort) {
      padding-top: 0;
    }
    .bar {
      position: absolute;
      top: 0;
      bottom: 0;
      left: calc(50% - 8px);
      width: 16px;
    }
    .cooling .bar {
      border-radius: 0 0 8px 8px;
      background: linear-gradient(to top, var(--lx-cool), color-mix(in srgb, var(--lx-cool) 12%, transparent));
    }
    .heating .bar {
      border-radius: 8px 8px 0 0;
      background: linear-gradient(to bottom, var(--lx-heat), color-mix(in srgb, var(--lx-heat) 12%, transparent));
    }
    /* The dot at the inner end. */
    .bar::after {
      content: "";
      position: absolute;
      left: 5px;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #fff;
    }
    .cooling .bar::after {
      bottom: 5px;
    }
    .heating .bar::after {
      top: 5px;
    }
    .stop {
      position: relative;
      display: flex;
    }
    .stop.protection {
      justify-content: flex-end;
    }
    .tick {
      position: absolute;
      top: 50%;
      left: calc(50% - 3px);
      width: 6px;
      height: 3px;
      margin-top: -1px;
      border-radius: 2px;
      background: var(--primary-text-color);
    }
    .comfort > .tick {
      display: none;
    }
    .protection > .tick::after {
      content: "";
      position: absolute;
      top: 1px;
      left: 14px;
      width: 12px;
      border-top: 1px solid var(--divider-color);
    }
    .tile {
      box-sizing: border-box;
      width: calc(50% - 18px);
      border-radius: 10px;
      background: var(--lx-surface);
    }
    .protection .tile {
      width: calc(50% - 24px);
    }
    .tile-head {
      display: flex;
      flex-direction: column;
      gap: 4px;
      width: 100%;
      padding: 9px 10px;
      border-radius: 10px;
    }
    .stored {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 1.2em;
      font-variant-numeric: tabular-nums;
      --mdc-icon-size: 18px;
    }
    .stored .heating {
      color: var(--lx-heat);
    }
    .stored .cooling {
      color: var(--lx-cool);
    }
    .kind {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 0.9em;
      color: var(--secondary-text-color);
    }
    .dot {
      flex: none;
      width: 11px;
      height: 11px;
      margin-left: 3px;
      border-radius: 50%;
    }
    .dot.comfort {
      background: var(--lx-green);
    }
    .dot.eco {
      background: var(--primary-text-color);
    }
    .steps {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      padding: 0 8px 8px;
    }
    .steps .step {
      background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
    }
    .hint,
    .error {
      padding: 4px 4px 2px;
    }
    .hint {
      font-size: 0.85em;
      color: var(--secondary-text-color);
    }
    .chips {
      display: flex;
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
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    input[type="datetime-local"] {
      min-width: 0;
      box-sizing: border-box;
      padding: 7px 8px;
      border-radius: 8px;
      border: 1px solid var(--divider-color);
      background: var(--lx-surface);
      color: inherit;
      font: inherit;
    }
    :host([dark]) input {
      color-scheme: dark;
    }
    input[aria-invalid="true"] {
      border-color: var(--lx-critical);
    }
    input[type="checkbox"] {
      width: 20px;
      height: 20px;
      margin: 0;
      accent-color: var(--lx-green);
    }
    .error {
      font-size: 0.85em;
      color: var(--lx-critical);
    }
    .start {
      padding: 10px;
      border-radius: 8px;
      background: var(--lx-green);
      color: #000;
      font-weight: 600;
      text-align: center;
    }
  `, noTapZoom];
}

if (!customElements.get(MODES_TAG)) customElements.define(MODES_TAG, LoxoneRoomModes);
