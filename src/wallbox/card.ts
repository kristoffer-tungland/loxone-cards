import { css, html, nothing, svg, type PropertyDeclarations } from "lit";

import { BlockCard, type BlockCardConfig, type BlockSummary } from "../block/card";
import { formatState } from "../control/model";
import { formatNumber } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";
import { allowCall, blockName, isWallbox, limitCall, modeCall, stepLimit, wallboxParts, wallboxView } from "./model";

export const WB_CARD_TAG = "loxone-wallbox-card";
export const WB_EDITOR_TAG = "loxone-wallbox-card-editor";

const SEND_MS = 1200;
const REPORT_MS = 8000;

export interface WallboxCardConfig extends BlockCardConfig {
  /** A power sensor to show; PyLoxone does not give the wallbox's own. */
  power?: string;
}

export class LoxoneWallboxCard extends BlockCard<WallboxCardConfig> {
  static properties: PropertyDeclarations = { _limit: { state: true } };

  protected readonly domain = "switch";
  protected readonly missing = "wb_missing" as const;
  /** The limit chosen here, until Loxone has reported it. */
  private _limit: number | null = null;
  private _timer?: number;

  static getConfigElement(): HTMLElement {
    return document.createElement(WB_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): WallboxCardConfig {
    const found = Object.values(hass.states).find((item) => isWallbox(hass, item));
    return { type: `custom:${WB_CARD_TAG}`, ...(found ? { entity: found.entity_id } : {}) };
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this._timer);
    this._limit = null;
  }

  protected related(stateObj: HassEntityState): string[] {
    const parts = Object.values(wallboxParts(this.hass!, stateObj.entity_id)) as Array<HassEntityState | undefined>;
    return [...parts.flatMap((part) => part?.entity_id ?? []), ...(this._config?.power ? [this._config.power] : [])];
  }

  /** The power with its unit, as Home Assistant writes it. */
  private get _power(): string | null {
    const stateObj = this._config?.power ? this.hass!.states[this._config.power] : undefined;
    return stateObj && Number.isFinite(Number.parseFloat(stateObj.state)) ? formatState(this.hass!, stateObj) : null;
  }

  /** The switch stands for the whole block, so its own part of the name goes. */
  protected defaultName(name: string): string {
    return blockName(name);
  }

  protected summary(stateObj: HassEntityState): BlockSummary {
    const view = wallboxView(stateObj, wallboxParts(this.hass!, stateObj.entity_id));
    const power = view.charging ? this._power : null;
    return {
      icon: view.charging ? "mdi:ev-station" : view.connected ? "mdi:ev-plug-type2" : "mdi:ev-station",
      tone: view.charging ? "on" : "",
      status: power ? `${this._t(view.status)} · ${power}` : this._t(view.status),
      short: power ?? undefined,
    };
  }

  /** As in the app: a car in a ring, green while it charges. */
  protected picture(stateObj: HassEntityState) {
    const { charging, connected } = wallboxView(stateObj, wallboxParts(this.hass!, stateObj.entity_id));
    return html`<span class="picture ring ${charging ? "charging" : ""}">
      <svg viewBox="0 0 140 140" aria-hidden="true">${svg`<circle cx="70" cy="70" r="64" pathLength="100"></circle>`}</svg>
      <ha-icon class="car ${connected || charging ? "on" : ""}" icon="mdi:car-side"></ha-icon>
      <ha-icon class="bolt" icon=${charging ? "mdi:lightning-bolt" : "mdi:pause"}></ha-icon>
    </span>`;
  }

  protected content(stateObj: HassEntityState) {
    const id = stateObj.entity_id;
    const parts = wallboxParts(this.hass!, id);
    const view = wallboxView(stateObj, parts);
    if (this._limit !== null && view.limit?.value === this._limit) this._settled();
    const value = this._limit ?? view.limit?.value ?? null;
    const limit = value === null ? "–" : `${formatNumber(this.hass, value, 1)} ${view.limit?.unit ?? ""}`;
    const power = this._power;
    if (!this._controls) {
      return html`${view.mode ? this._line(this._t("wb_mode"), view.mode) : nothing}
      ${view.limit ? this._line(this._t("wb_limit"), limit) : nothing}${power ? this._line(this._t("wb_power"), power) : nothing}`;
    }
    return html`
      ${view.connected === false && !view.allowed
        ? nothing
        : this._button(this._t(view.allowed ? "wb_pause" : "wb_start"), () => this._call(allowCall(id, !view.allowed)), view.allowed ? "" : "primary")}
      ${parts.mode && view.modes.length
        ? html`<div class="panel">
            <span>${this._t("wb_mode")}</span>
            <div class="chips">
              ${view.modes.map((mode) =>
                this._chip(mode, mode === view.mode, () => {
                  if (mode !== view.mode) this._call(modeCall(parts.mode!.entity_id, mode));
                }),
              )}
            </div>
          </div>`
        : nothing}
      ${view.limit
        ? // A new limit would turn on the manual mode, so it is only offered there.
          view.manual || !parts.mode
          ? this._stepper(this._t("wb_manual_limit"), limit, (direction) => {
              const next = stepLimit({ ...view.limit!, value }, direction);
              if (next !== value) this._setLimit(parts.limit!.entity_id, next);
            })
          : this._line(this._t("wb_limit"), limit)
        : nothing}
      ${power ? this._line(this._t("wb_power"), power, () => this._openEntity(this._config!.power)) : nothing}
    `;
  }

  private _settled(): void {
    queueMicrotask(() => {
      window.clearTimeout(this._timer);
      this._limit = null;
    });
  }

  private _setLimit(id: string, value: number): void {
    this._limit = value;
    window.clearTimeout(this._timer);
    this._timer = window.setTimeout(() => {
      this._call(limitCall(id, value));
      this._timer = window.setTimeout(() => (this._limit = null), REPORT_MS);
    }, SEND_MS);
  }

  static styles = [
    BlockCard.styles,
    css`
      .ring {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 140px;
        height: 140px;
        margin: 8px auto 0;
      }
      .ring svg {
        position: absolute;
        inset: 0;
        fill: none;
        stroke: color-mix(in srgb, var(--primary-text-color) 18%, transparent);
        stroke-width: 6;
        stroke-linecap: round;
      }
      /* Open at the bottom, for the small icon. */
      .ring circle {
        stroke-dasharray: 90 10;
        transform: rotate(108deg);
        transform-origin: center;
      }
      .ring.charging svg {
        stroke: var(--lx-green);
      }
      .car {
        --mdc-icon-size: 72px;
        color: var(--secondary-text-color);
      }
      .car.on,
      .ring.charging .bolt {
        color: var(--lx-green);
      }
      .bolt {
        position: absolute;
        bottom: -6px;
        --mdc-icon-size: 24px;
        color: var(--secondary-text-color);
      }
    `,
  ];
}
