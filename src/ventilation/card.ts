import { css, html, nothing, type PropertyDeclarations } from "lit";

import { BlockCard, type BlockCardConfig, type BlockSummary } from "../block/card";
import { formatState } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";
import { airQuality, isVentilation, modeCall, speedCall, stepSpeed, ventilationSensors, ventilationView, type VentilationView } from "./model";

export const VE_CARD_TAG = "loxone-ventilation-card";
export const VE_EDITOR_TAG = "loxone-ventilation-card-editor";

/** A changed speed is sent this long after the last tap. */
const SEND_MS = 1200;
/** And shown until Loxone has reported it, or this long. */
const REPORT_MS = 8000;

export class LoxoneVentilationCard extends BlockCard<BlockCardConfig> {
  static properties: PropertyDeclarations = { _speed: { state: true } };

  protected readonly domain = "fan";
  protected readonly missing = "ve_missing" as const;
  /** Chosen here, and not reported back yet. */
  private _speed: number | null = null;
  private _timer?: number;

  static getConfigElement(): HTMLElement {
    return document.createElement(VE_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): BlockCardConfig {
    const found = Object.values(hass.states).find((item) => isVentilation(hass, item));
    return { type: `custom:${VE_CARD_TAG}`, ...(found ? { entity: found.entity_id } : {}) };
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this._timer);
    this._speed = null;
  }

  protected related(stateObj: HassEntityState): string[] {
    return ventilationSensors(this.hass!, stateObj.entity_id).map((item) => item.entity_id);
  }

  protected summary(stateObj: HassEntityState): BlockSummary {
    const { speed, mode } = ventilationView(this.hass!, stateObj);
    const level = speed === null ? null : speed > 0 ? `${speed} %` : this._t("rc_off");
    return {
      icon: speed === 0 ? "mdi:fan-off" : "mdi:fan",
      tone: speed ? "on" : "",
      status: [mode, level].filter(Boolean).join(" · ") || "–",
      // Loxone's names of the modes are long: a tile would cut off the level.
      short: [level, mode].filter(Boolean).join(" · ") || undefined,
    };
  }

  protected content(stateObj: HassEntityState) {
    const id = stateObj.entity_id;
    const view = ventilationView(this.hass!, stateObj);
    return html`
      ${this._controls ? this._renderControls(id, view) : nothing}
      ${view.values.map(({ label, entityId }) => this._line(this._t(label), this._value(label, entityId), () => this._openEntity(entityId)))}
      ${view.presence
        ? this._line(this._t("ve_presence"), this._t(view.presence.state === "on" ? "ve_yes" : "ve_no"), () => this._openEntity(view.presence!.entity_id))
        : nothing}
    `;
  }

  private _value(label: StringKey, entityId: string): string {
    const stateObj = this.hass!.states[entityId];
    const value = formatState(this.hass!, stateObj);
    return label === "ve_air" ? `${this._t(airQuality(Number(stateObj.state)))} · ${value}` : value;
  }

  private _renderControls(id: string, view: VentilationView) {
    if (this._speed !== null && view.speed === this._speed) this._settled();
    const speed = this._speed ?? view.speed;
    return html`
      ${view.modes.length
        ? html`<div class="panel">
            <span>${this._t("ve_mode")}</span>
            <div class="chips">${view.modes.map((mode) => this._chip(mode, mode === view.mode, () => this._call(modeCall(id, mode))))}</div>
          </div>`
        : nothing}
      ${speed === null
        ? nothing
        : this._stepper(this._t("ve_speed"), `${speed} %`, (direction) => this._setSpeed(id, stepSpeed(speed, direction)))}
      ${view.auto ? this._button(this._t("ve_auto"), () => this._call(modeCall(id, view.auto!))) : nothing}
      <div class="hint">${this._t("ve_hour")}</div>
    `;
  }

  private _settled(): void {
    // After this render, which already shows it.
    queueMicrotask(() => {
      window.clearTimeout(this._timer);
      this._speed = null;
    });
  }

  private _setSpeed(id: string, speed: number): void {
    this._speed = speed;
    window.clearTimeout(this._timer);
    this._timer = window.setTimeout(() => {
      this._call(speedCall(id, speed));
      this._timer = window.setTimeout(() => (this._speed = null), REPORT_MS);
    }, SEND_MS);
  }

  static styles = [
    BlockCard.styles,
    css`
      :host {
        --lx-accent: var(--lx-green);
      }
    `,
  ];
}
