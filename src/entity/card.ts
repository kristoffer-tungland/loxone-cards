/**
 * What the dialog shows for an entity without a full card of its own, such as
 * a switch, a sensor or a light of another integration: its state, all there
 * is to set, and its last day. Not a card for a dashboard.
 */

import { css, html, nothing, type PropertyDeclarations, type PropertyValues } from "lit";

import { BlockCard, type BlockCardConfig, type BlockSummary } from "../block/card";
import {
  domainOf,
  formatState,
  isActive,
  pressCall,
  relativeTime,
  selectAttributes,
  selectSpec,
  statusText,
  stepValue,
  valueSpec,
  type ServiceCall,
  type ValueSpec,
} from "../control/model";
import { formatValue, languageOf, optionLabel } from "../control/text";
import { ColorPage, colorPageStyles } from "../light-controller/color-page";
import { buildLightView } from "../light-controller/model";
import { renderSlider, sliderStyles } from "../light-controller/slider";
import { formatDay, formatTime, type StringKey } from "../localize";
import { entityIcon } from "../loxone-icon";
import type { HassEntityState } from "../types";
import { changes, chart, coverCall, coverVerbs, isNumeric, isOn, parseSamples, switchCall, withNow, type Point, type Sample } from "./model";

const DAY_MS = 86_400_000;
const STEP_MS = 1200;
/** A second press must come within this time. */
const AGAIN_MS = 5000;
const MOST_CHANGES = 10;
/** More choices than this are a list to open. */
const MOST_CHIPS = 8;

const PRESS: Record<string, StringKey> = {
  button: "ed_press", input_button: "ed_press", scene: "ed_activate", script: "ed_run", automation: "ed_run",
};
const VALUE: Record<string, StringKey> = {
  light: "lc_brightness", cover: "ed_position", valve: "ed_position", fan: "cc_choice_speed", humidifier: "lx_humidity",
  climate: "ed_target", water_heater: "ed_target",
};
const VERBS = {
  open: { icon: "mdi:chevron-up", label: "cc_up" },
  stop: { icon: "mdi:stop", label: "bl_stop" },
  close: { icon: "mdi:chevron-down", label: "cc_down" },
} as const;

export class LoxoneEntityDialog extends BlockCard {
  static properties: PropertyDeclarations = {
    ...BlockCard.properties,
    _value: { state: true },
    _again: { state: true },
    _samples: { state: true },
    _at: { state: true },
  };

  protected readonly domain = "";
  protected readonly missing = "cc_missing" as const;

  /** What is set here, until the entity reports back. */
  private _value: number | null = null;
  private _timer?: number;
  /** Unlocking waits for a second press. */
  private _again = false;
  private _againTimer?: number;
  private _samples: Sample[] | null = null;
  private _asked = false;
  /** The point of the line under the pointer. */
  private _at: Point | null = null;
  private _clock?: number;
  private _colors = new ColorPage(this, {
    entity: () => this._config?.entity ?? "",
    view: (id) => (this.hass ? buildLightView(this.hass, id) : undefined),
    set: (id, data) => this._call({ domain: "light", service: "turn_on", data: { entity_id: id, ...data } }),
    call: (call) => this._call(call),
    started: () => {},
    close: () => {},
    turned: () => {},
  });

  setConfig(config: BlockCardConfig): void {
    super.setConfig(config);
    this._samples = null;
    this._asked = false;
    this._colors.open(config.entity ?? null);
  }

  connectedCallback(): void {
    super.connectedCallback();
    // Keeps "5 minutes ago" and the line right.
    this._clock = window.setInterval(() => this.requestUpdate(), 30_000);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._clock);
    window.clearTimeout(this._timer);
    window.clearTimeout(this._againTimer);
  }

  protected willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    const stateObj = this._stateObj;
    if (!stateObj) return;
    if (!this._asked) void this._load(stateObj.entity_id);
    else if (this._samples && changed.has("hass")) this._samples = withNow(this._samples, stateObj);
  }

  private async _load(entity: string): Promise<void> {
    this._asked = true;
    if (!this.hass?.callWS || domainOf(entity) in PRESS) return;
    try {
      const result = await this.hass.callWS<Record<string, Array<{ s?: string; lu?: number; lc?: number }>>>({
        type: "history/history_during_period",
        start_time: new Date(Date.now() - DAY_MS).toISOString(),
        entity_ids: [entity],
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: false,
      });
      const samples = parseSamples(result[entity] ?? []);
      // Nothing at all: the recorder leaves the entity out.
      if (this._config?.entity === entity && samples.length) this._samples = withNow(samples, this._stateObj!);
    } catch {
      // Without a history the rest is still there.
    }
  }

  protected _icon(stateObj: HassEntityState, { tone }: BlockSummary) {
    return entityIcon(this.hass, stateObj, `icon ${tone}`);
  }

  protected summary(stateObj: HassEntityState): BlockSummary {
    const relative = (iso: string) => relativeTime(iso, languageOf(this.hass));
    const pressed = ["button", "input_button", "scene", "event"].includes(domainOf(stateObj.entity_id));
    const never = pressed && stateObj.state === "unknown";
    return {
      icon: "",
      tone: isActive(stateObj) ? "on" : "",
      status: never ? "–" : statusText(this.hass!, stateObj, undefined, relative),
      detail: pressed ? undefined : this._t("ed_changed", { time: relative(stateObj.last_changed) }),
    };
  }

  protected content(stateObj: HassEntityState) {
    return html`${this._controls ? this._renderControls(stateObj) : nothing} ${this._renderHistory(stateObj)}`;
  }

  // --- Controls ----------------------------------------------------------------------

  private _renderControls(stateObj: HassEntityState) {
    const domain = domainOf(stateObj.entity_id);
    const press = domain in PRESS ? pressCall(stateObj) : null;
    const current = stateObj.attributes.current_temperature;
    const light = domain === "light" ? buildLightView(this.hass!, stateObj.entity_id) : undefined;
    const colors = light?.color.hs || light?.color.temp;
    const value = colors ? null : valueSpec(stateObj);
    return html`
      ${press ? this._button(this._t(PRESS[domain]), () => this._call(press), "primary") : nothing}
      ${current !== undefined && current !== null
        ? this._line(this._t("ed_current"), formatValue(this.hass!, { unit: "°" }, Number(current)))
        : nothing}
      ${this._renderSwitch(stateObj)}
      ${domain === "lock" ? this._renderLock(stateObj) : nothing}
      ${domain === "cover" || domain === "valve" ? this._renderCover(stateObj) : nothing}
      ${value ? this._renderValue(stateObj, value, this._t(VALUE[domain] ?? "ed_value")) : nothing}
      ${colors ? html`<div class="colors">${this._colors.template()}</div>` : nothing}
      ${selectAttributes(stateObj)
        .filter((attribute) => attribute !== "percentage")
        .map((attribute) => this._renderChoice(stateObj, attribute))}
    `;
  }

  private _renderSwitch(stateObj: HassEntityState) {
    if (domainOf(stateObj.entity_id) === "script") return nothing;
    const [off, on] = [switchCall(stateObj, false), switchCall(stateObj, true)];
    if (!off || !on) return nothing;
    const now = isOn(stateObj);
    const button = (key: StringKey, current: boolean, call: ServiceCall) =>
      html`<button class="button ${current ? "current" : ""}" aria-pressed=${current ? "true" : "false"} @click=${() => this._call(call)}>
        <span class="caption">${this._t(key)}</span>
      </button>`;
    return html`<div class="buttons">${button("lc_off", !now, off)}${button("lc_on", now, on)}</div>`;
  }

  private _renderLock(stateObj: HassEntityState) {
    const call = (service: string): ServiceCall => ({ domain: "lock", service, data: { entity_id: stateObj.entity_id } });
    const unlock = () => {
      window.clearTimeout(this._againTimer);
      if (this._again) this._call(call("unlock"));
      else this._againTimer = window.setTimeout(() => (this._again = false), AGAIN_MS);
      this._again = !this._again;
    };
    return html`<div class="buttons">
      ${this._button(this._t("ed_lock"), () => this._call(call("lock")))}
      ${this._button(this._t(this._again ? "ed_again" : "ed_unlock"), unlock, this._again ? "danger" : "")}
    </div>`;
  }

  private _renderCover(stateObj: HassEntityState) {
    return html`<div class="buttons">
      ${coverVerbs(stateObj).map((verb) => {
        const { icon, label } = VERBS[verb];
        return html`<button class="button" aria-label=${this._t(label)} title=${this._t(label)} @click=${() => this._call(coverCall(stateObj, verb))}>
          <ha-icon .icon=${icon}></ha-icon>
        </button>`;
      })}
    </div>`;
  }

  /** Shown at once, and sent when the taps have stopped. */
  private _set(spec: ValueSpec, value: number, wait: number): void {
    window.clearTimeout(this._timer);
    this._value = value;
    this._timer = window.setTimeout(() => {
      this._call(spec.set(value));
      this._timer = window.setTimeout(() => (this._value = null), 1500);
    }, wait);
  }

  private _renderValue(stateObj: HassEntityState, spec: ValueSpec, label: string) {
    const value = this._value ?? spec.value;
    const text = value === null ? "–" : formatValue(this.hass!, spec, value);
    const step = this._stepper(label, text, (direction) => this._set(spec, stepValue(spec, value, direction), STEP_MS));
    if (!Number.isFinite(spec.max - spec.min) || spec.unit === "°") return step;
    return html`<div class="panel value-panel">
      ${step}
      ${renderSlider({
        value: value ?? spec.min,
        min: spec.min,
        max: spec.max,
        step: spec.step,
        on: value !== null && (value > spec.min || isActive(stateObj)),
        available: true,
        label,
        drag: (next) => {
          window.clearTimeout(this._timer);
          this._value = next;
        },
        commit: (next) => this._set(spec, next, 0),
      })}
    </div>`;
  }

  private _renderChoice(stateObj: HassEntityState, attribute: string) {
    const spec = selectSpec(stateObj, attribute);
    if (!spec) return nothing;
    const heading = attribute === "state" ? this._t("cc_choice_state") : this._attributeName(stateObj, attribute);
    const label = (option: string) => optionLabel(this.hass!, stateObj, spec, option);
    const choose = (option: string) => this._call(spec.set(option));
    return html`<div class="panel">
      <span class="heading">${heading}</span>
      ${spec.options.length > MOST_CHIPS
        ? html`<select aria-label=${heading} @change=${(ev: Event) => choose((ev.target as HTMLSelectElement).value)}>
            ${spec.selected === null ? html`<option selected disabled value="">–</option>` : nothing}
            ${spec.options.map((option) => html`<option value=${option} ?selected=${option === spec.selected}>${label(option)}</option>`)}
          </select>`
        : html`<div class="chips">${spec.options.map((option) => this._chip(label(option), option === spec.selected, () => choose(option)))}</div>`}
    </div>`;
  }

  private _attributeName(stateObj: HassEntityState, attribute: string): string {
    const own = this.hass!.formatEntityAttributeName?.(stateObj, attribute);
    return own ?? attribute.replace(/_/g, " ").replace(/^./, (first) => first.toUpperCase());
  }

  // --- The last day ------------------------------------------------------------------

  private _renderHistory(stateObj: HassEntityState) {
    if (!this._samples) return nothing;
    const to = Date.now();
    const from = to - DAY_MS;
    if (isNumeric(stateObj)) return this._renderChart(stateObj, from, to);
    const list = changes(this._samples, from, MOST_CHANGES);
    return html`<div class="heading">${this._t("ed_history")}</div>
      ${list.length
        ? list.map(({ time, state }) => this._line(formatState(this.hass!, stateObj, state), this._when(time)))
        : html`<div class="hint">${this._t("ed_no_changes")}</div>`}`;
  }

  private _when(time: number): string {
    const date = new Date(time);
    const clock = formatTime(this.hass, date);
    return date.toDateString() === new Date().toDateString() ? clock : `${formatDay(this.hass, date)} ${clock}`;
  }

  private _renderChart(stateObj: HassEntityState, from: number, to: number) {
    const found = chart(this._samples!, from, to);
    if (!found) return nothing;
    const { points, low, high } = found;
    // A value that stands still is a line in the middle.
    const room = (high - low) * 0.08 || 1;
    const x = (time: number) => ((time - from) / (to - from)) * 100;
    const y = (value: number) => 100 - ((value - low + room) / (high - low + 2 * room)) * 100;
    const text = (value: number) => formatState(this.hass!, stateObj, String(value));
    // A value holds until the next one: steps, not slopes.
    const line = points
      .flatMap(({ time, value }, i) => [...(i ? [[time, points[i - 1].value]] : []), [time, value]])
      .map(([time, value]) => `${x(time).toFixed(2)},${y(value).toFixed(2)}`)
      .join(" ");
    const at = this._at;
    const move = (ev: PointerEvent) => {
      const { left, width } = (ev.currentTarget as HTMLElement).getBoundingClientRect();
      const time = from + ((ev.clientX - left) / width) * (to - from);
      this._at = points.reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a));
    };
    const range = high === low ? text(low) : this._t("ed_range", { low: text(low), high: text(high) });
    return html`<div class="panel chart">
      <div class="chart-head">
        <span class="heading">${this._t("ed_history")}</span>
        <span class="value">${at ? `${text(at.value)} • ${this._when(at.time)}` : range}</span>
      </div>
      <div class="plot" role="img" aria-label="${this._t("ed_history")}: ${range}" @pointerdown=${move} @pointermove=${move} @pointerleave=${() => (this._at = null)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline points=${line} vector-effect="non-scaling-stroke"></polyline>
        </svg>
        ${at
          ? html`<span class="cross" style=${`left: ${x(at.time)}%`}></span><span class="dot" style=${`left: ${x(at.time)}%; top: ${y(at.value)}%`}></span>`
          : nothing}
      </div>
      <div class="chart-foot">
        ${[from, (from + to) / 2, to].map((time) => html`<span>${formatTime(this.hass, new Date(time))}</span>`)}
      </div>
    </div>`;
  }

  static styles = [
    BlockCard.styles,
    sliderStyles,
    colorPageStyles,
    css`
      .full .main {
        font-size: 1.5em;
      }
      .button ha-icon {
        --mdc-icon-size: 26px;
      }
      .button.current {
        background: color-mix(in srgb, var(--lx-accent) 35%, transparent);
      }
      .value-panel {
        gap: 6px;
        padding: 4px 6px 12px 12px;
      }
      .value-panel .line {
        padding: 0;
        background: none;
      }
      .value-panel .slider {
        flex: none;
        margin-right: 6px;
      }
      .panel .heading,
      .chart-head .heading {
        margin: 0;
      }
      .chart-head,
      .chart-foot {
        display: flex;
        justify-content: space-between;
        gap: 10px;
      }
      .chart-foot {
        font-size: 0.8em;
        color: var(--secondary-text-color);
        font-variant-numeric: tabular-nums;
      }
      .plot {
        position: relative;
        height: 130px;
        touch-action: pan-y;
        cursor: crosshair;
        border-bottom: 1px solid var(--divider-color);
      }
      .plot svg {
        display: block;
        width: 100%;
        height: 100%;
      }
      .plot polyline {
        fill: none;
        stroke: var(--lx-accent);
        stroke-width: 2;
        stroke-linejoin: round;
      }
      .cross,
      .dot {
        position: absolute;
        pointer-events: none;
      }
      .cross {
        top: 0;
        bottom: 0;
        width: 1px;
        background: var(--secondary-text-color);
      }
      .dot {
        width: 8px;
        height: 8px;
        margin: -6px 0 0 -6px;
        border: 2px solid var(--card-background-color, #1c1c1c);
        border-radius: 50%;
        background: var(--lx-accent);
      }
      .section-head {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 36px;
        padding: 12px 2px 4px;
      }
      .section-title {
        flex: 1;
        font-size: 0.9em;
        font-weight: 600;
        color: var(--secondary-text-color);
      }
      .more {
        color: var(--lx-accent);
      }
    `,
  ];
}
