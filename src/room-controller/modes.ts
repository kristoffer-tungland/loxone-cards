/**
 * The room controller's mode menu: comfort, eco, building protection or a
 * fixed setpoint until a time of your choice, and back to the schedule. It only
 * tells the card what was chosen (`room-action`); the card sends it.
 *
 * Below them, the temperatures the modes stand for (`temperature-change`).
 */

import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { formatNumber, formatTime, formatUntil, localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import {
  TIMED_MODES,
  defaultEnd,
  stepTarget,
  toLocalInput,
  tomorrowAt,
  type RoomView,
  type RunningMode,
} from "./model";

import { stepStored, temperatureRows, type StoredValues, type TemperatureKey } from "./temperatures";

export const MODES_TAG = "loxone-room-modes";

/** A PyLoxone service with its data, or `off`. */
export interface RoomAction {
  service: "set_temperature_mode" | "set_fixed_setpoint" | "return_to_schedule" | "off";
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

const MODES: Record<RunningMode, { label: StringKey; icon: string; tone: string }> = {
  comfort: { label: "rm_comfort", icon: "mdi:check-circle", tone: "ok" },
  eco: { label: "rm_eco", icon: "mdi:leaf", tone: "" },
  building_protection: { label: "rm_protection", icon: "mdi:shield-home", tone: "protect" },
  fixed: { label: "lx_fixed", icon: "mdi:thermometer-lines", tone: "fixed" },
};

const TEMPERATURES: Record<TemperatureKey, StringKey> = {
  comfort_heating: "rm_comfort",
  eco_heating_offset: "rm_eco",
  frost_protection: "rm_frost",
  comfort_cooling: "rm_comfort",
  eco_cooling_offset: "rm_eco",
  heat_protection: "rm_heat_protection",
};

const GROUPS = [
  { group: "heating", label: "rm_heating", icon: "mdi:fire" },
  { group: "cooling", label: "rm_cooling", icon: "mdi:snowflake" },
] as const;

export class LoxoneRoomModes extends LitElement {
  static properties = {
    hass: { attribute: false },
    view: { attribute: false },
    offerOff: { attribute: false },
    temperatures: { attribute: false },
    temperaturesFailed: { attribute: false },
    _draft: { state: true },
    _temperaturesOpen: { state: true },
  };

  hass?: HomeAssistant;
  view?: RoomView;
  /** Off is a choice here where the card has no menu for the operating mode. */
  offerOff = false;
  /** The stored temperatures; left out when PyLoxone cannot change them. */
  temperatures?: StoredValues;
  /** The controller did not take the last change. */
  temperaturesFailed = false;
  private _draft: Draft | null = null;
  private _temperaturesOpen = false;

  protected updated(changed: PropertyValues): void {
    if (["_draft", "_temperaturesOpen", "temperaturesFailed"].some((key) => changed.has(key as never))) this.dispatchEvent(new CustomEvent("modes-resized"));
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _choose(action: RoomAction): void {
    this.dispatchEvent(new CustomEvent<RoomAction>("room-action", { detail: action }));
  }

  private _toggle(mode: RunningMode): void {
    if (this._draft?.mode === mode) {
      this._draft = null;
      return;
    }
    this._temperaturesOpen = false;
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

  protected render() {
    const view = this.view;
    if (!view) return nothing;
    const overridden = view.until !== null || view.manual || view.presetModes.includes("schedule");
    return html`
      ${([...TIMED_MODES, "fixed"] as RunningMode[]).map((mode) => this._renderMode(view, mode))}
      ${overridden
        ? html`<button class="item" @click=${() => this._choose({ service: "return_to_schedule", data: {} })}>
            <ha-icon icon="mdi:calendar-blank-outline"></ha-icon><span>${this._t("rm_schedule")}</span>
          </button>`
        : nothing}
      ${this.offerOff && view.hvacModes.includes("off")
        ? html`<button
            class="item ${view.hvacMode === "off" ? "selected" : ""}"
            @click=${() => this._choose({ service: "off", data: {} })}
          >
            <ha-icon icon="mdi:power"></ha-icon><span>${this._t("rc_off")}</span>
          </button>`
        : nothing}
      ${this.temperatures ? this._renderTemperatures(view, this.temperatures) : nothing}
    `;
  }

  private _renderTemperatures(view: RoomView, values: StoredValues) {
    const open = this._temperaturesOpen;
    const rows = temperatureRows(values);
    return html`
      <div class="divider"></div>
      <button
        class="item"
        aria-expanded=${open ? "true" : "false"}
        @click=${() => {
          this._draft = null;
          this._temperaturesOpen = !open;
        }}
      >
        <ha-icon icon="mdi:tune-variant"></ha-icon><span>${this._t("rm_temperatures")}</span>
        <ha-icon icon=${open ? "mdi:chevron-down" : "mdi:chevron-right"}></ha-icon>
      </button>
      ${open
        ? html`<div class="panel temperatures">
            ${GROUPS.map(({ group, label, icon }) => {
              const members = rows.filter((row) => row.group === group);
              if (!members.length) return nothing;
              return html`<div class="group ${group}" role="group" aria-label=${this._t(label)}>
                <div class="group-title"><ha-icon icon=${icon}></ha-icon>${this._t(label)}</div>
                ${members.map((row) => this._renderTemperature(view, values, row.key, row.temperature))}
              </div>`;
            })}
            ${this.temperaturesFailed
              ? html`<div class="error" role="alert">${this._t("rm_temperature_failed")}</div>`
              : html`<div class="hint">${this._t("rm_temperatures_hint")}</div>`}
          </div>`
        : nothing}
    `;
  }

  private _renderTemperature(view: RoomView, values: StoredValues, key: TemperatureKey, temperature: number) {
    const name = this._t(TEMPERATURES[key]);
    const step = (direction: 1 | -1, icon: string, sign: string) => {
      const value = stepStored(key, values, direction, view);
      return html`<button
        class="step"
        aria-label=${`${name} ${sign}`}
        ?disabled=${value === null || value === values[key]}
        @click=${() =>
          this.dispatchEvent(new CustomEvent<TemperatureChange>("temperature-change", { detail: { key, value: value! } }))}
      >
        <ha-icon icon=${icon}></ha-icon>
      </button>`;
    };
    return html`<div class="line">
      <span class="name">${name}</span>
      ${step(-1, "mdi:minus", "−")}
      <span class="stored">${formatNumber(this.hass, temperature, 1)}°</span>
      ${step(1, "mdi:plus", "+")}
    </div>`;
  }

  private _renderMode(view: RoomView, mode: RunningMode) {
    const { label, icon, tone } = MODES[mode];
    const selected = view.runningMode === mode;
    const open = this._draft?.mode === mode;
    const until = selected
      ? view.until !== null
        ? this._t("rm_until", { time: formatUntil(this.hass, new Date(view.until)) })
        : view.manual
          ? this._t("rm_unlimited")
          : ""
      : "";
    return html`
      <button
        class="item ${selected ? "selected" : ""}"
        aria-expanded=${open ? "true" : "false"}
        aria-current=${selected ? "true" : "false"}
        @click=${() => this._toggle(mode)}
      >
        <ha-icon class=${tone} icon=${icon}></ha-icon><span>${this._t(label)}</span>
        ${until ? html`<span class="until">${until}</span>` : nothing}
        <ha-icon icon=${open ? "mdi:chevron-down" : "mdi:chevron-right"}></ha-icon>
      </button>
      ${open ? this._renderDraft(view, this._draft!) : nothing}
    `;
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

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      font-size: 14px;
      font-weight: 400;
      color: var(--primary-text-color);
    }
    button {
      all: unset;
      box-sizing: border-box;
      cursor: pointer;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .item {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 42px;
      padding: 6px 12px;
      border-radius: 6px;
      --mdc-icon-size: 20px;
    }
    .item:hover,
    .item.selected {
      background: var(--lx-surface);
    }
    .item.selected {
      font-weight: 600;
    }
    .item > span:first-of-type {
      flex: 1;
    }
    .until {
      font-weight: 400;
      font-size: 0.9em;
      color: var(--secondary-text-color);
    }
    ha-icon {
      flex: none;
      color: var(--secondary-text-color);
    }
    ha-icon.ok {
      color: var(--lx-green);
    }
    ha-icon.protect {
      color: var(--lx-protect);
    }
    ha-icon.fixed {
      color: var(--lx-fixed);
    }
    .panel {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 10px 12px 12px;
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
      background: var(--lx-surface);
      --mdc-icon-size: 20px;
    }
    .step:disabled {
      opacity: 0.4;
      cursor: default;
    }
    /* Apart from the modes: below it are settings, which start nothing. */
    .divider {
      margin: 4px 0;
      border-top: 1px solid var(--divider-color);
    }
    .group {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .group-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.85em;
      font-weight: 600;
      color: var(--secondary-text-color);
      --mdc-icon-size: 16px;
    }
    .group.heating ha-icon {
      color: var(--lx-heat);
    }
    .group.cooling ha-icon {
      color: var(--lx-cool);
    }
    /* Room for "Varmebeskyttelse" on one line. */
    .temperatures .line {
      gap: 4px;
    }
    .temperatures .name {
      flex: 1;
      min-width: 0;
    }
    .temperatures .step {
      flex: none;
      width: 34px;
    }
    .temperatures .step ha-icon {
      color: var(--primary-text-color);
    }
    .stored {
      min-width: 42px;
      text-align: center;
      font-variant-numeric: tabular-nums;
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
      background: var(--lx-surface);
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
  `;
}

if (!customElements.get(MODES_TAG)) customElements.define(MODES_TAG, LoxoneRoomModes);
