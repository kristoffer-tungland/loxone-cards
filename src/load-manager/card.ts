import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { formatKw, localize } from "../localize";
import { GridSnapper } from "../grid";
import type { HomeAssistant, LovelaceCardConfig } from "../types";
import {
  barFill,
  buildLoadManagerView,
  findLoadManagerDevices,
  severity,
  type LoadManagerView,
  type LoadStatus,
  type LoadView,
} from "./model";
import { stripCommonPrefix } from "./names";

export const CARD_TAG = "loxone-load-manager-card";
export const EDITOR_TAG = "loxone-load-manager-card-editor";

export interface LoadManagerCardConfig extends LovelaceCardConfig {
  device?: string;
  entities?: Partial<Record<string, string>>;
  title?: string;
  show_loads?: boolean;
  shorten_names?: boolean;
}

const STATUS_KEY: Record<LoadStatus, Parameters<typeof localize>[1]> = {
  locked: "status_locked",
  reduced: "status_reduced",
  active: "status_active",
  inactive: "status_inactive",
  unknown: "status_unknown",
};

export class LoxoneLoadManagerCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
    // Set by Home Assistant: "grid" when the card sits in a sections view.
    layout: { attribute: false },
  };

  hass?: HomeAssistant;
  layout?: string;
  private _config?: LoadManagerCardConfig;
  private _grid = new GridSnapper(this);

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._grid.disconnect();
  }

  protected updated(): void {
    // The height follows the number of loads; in a sections view it ends on a grid line.
    this._grid.update(
      this.shadowRoot?.querySelector<HTMLElement>("ha-card.lm"),
      this.shadowRoot?.querySelector<HTMLElement>(".lm-body"),
    );
  }

  static getConfigElement(): HTMLElement {
    return document.createElement(EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): LoadManagerCardConfig {
    const [device] = findLoadManagerDevices(hass);
    return { type: `custom:${CARD_TAG}`, ...(device ? { device } : {}) };
  }

  setConfig(config: LoadManagerCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entities !== undefined && typeof config.entities !== "object") {
      throw new Error("'entities' must map Loxone state keys to entity ids");
    }
    this._config = { show_loads: true, shorten_names: true, ...config };
  }

  getCardSize(): number {
    const loads = this._config?.show_loads ? this._view()?.loads.length ?? 0 : 0;
    return 5 + Math.ceil(loads * 0.9);
  }

  getGridOptions() {
    return { columns: 12, rows: "auto", min_columns: 6 };
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (changed.has("_config") || !changed.has("hass")) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass) return true;
    // Only re-render when one of this card's entities changed.
    const ids = Object.values(this._view()?.entities ?? {}).concat(
      (this._view()?.loads ?? []).flatMap((load) => [load.entityId]),
    );
    return (
      old.locale !== this.hass.locale ||
      this._deviceEntityIds().some((id) => old.states[id] !== this.hass!.states[id]) ||
      ids.some((id) => id && old.states[id] !== this.hass!.states[id])
    );
  }

  private _deviceEntityIds(): string[] {
    const device = this._config?.device;
    if (!device || !this.hass) return [];
    return Object.values(this.hass.entities)
      .filter((entry) => entry.device_id === device)
      .map((entry) => entry.entity_id);
  }

  private _view(): LoadManagerView | undefined {
    if (!this.hass || !this._config) return undefined;
    return buildLoadManagerView(this.hass, {
      device: this._config.device,
      entities: this._config.entities,
    });
  }

  private _moreInfo(entityId: string | undefined): void {
    if (!entityId) return;
    this.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }),
    );
  }

  protected render() {
    if (!this._config || !this.hass) return nothing;
    const view = this._view()!;
    const t = (key: Parameters<typeof localize>[1], vars?: Record<string, string | number>) =>
      localize(this.hass, key, vars);
    const title = this._config.title ?? view.name;

    if (view.missing) {
      return html`<ha-card .header=${title}><div class="missing">${t("missing")}</div></ha-card>`;
    }

    const fill = barFill(view.power, view.maxPower);
    const level = severity(view.power, view.maxPower);
    const powerLabel = view.powerKind === "average" ? t("average_power") : t("current_power");
    const instant = barFill(view.instantPower, view.maxPower);

    return html`
      <ha-card class="lm">
        <div class="lm-body">
        <div class="header">
          <div class="title">${title}</div>
          ${view.lockedCount
            ? html`<div class="chip locked">${t("locked_loads", { count: view.lockedCount })}</div>`
            : nothing}
          ${view.maxPowerExceeded
            ? html`<div class="chip critical">${t("exceeded")}</div>`
            : nothing}
        </div>

        <div class="gauge" role="img" aria-label=${`${powerLabel} ${formatKw(this.hass, view.power)}`}>
          <div class="labels-left">
            <div
              class="label power"
              style=${`bottom: calc(${fill * 100}% - 18px)`}
              @click=${() => this._moreInfo(view.entities.currentPower)}
            >
              <span class="value">${formatKw(this.hass, view.power)}</span>
              <span class="caption">${powerLabel}</span>
            </div>
          </div>
          <div
            class="bar ${level}"
            @click=${() => this._moreInfo(view.entities.currentPower)}
          >
            <div class="fill" style=${`height: ${fill * 100}%`}></div>
            ${view.instantPower !== null
              ? html`<div
                  class="marker"
                  style=${`bottom: ${instant * 100}%`}
                  title=${`${t("instant_power")}: ${formatKw(this.hass, view.instantPower)}`}
                ></div>`
              : nothing}
          </div>
          <div class="labels-right">
            <div class="label max" @click=${() => this._moreInfo(view.entities.maxPower)}>
              <span class="value">${formatKw(this.hass, view.maxPower)}</span>
              <span class="caption">${t("max_power")}</span>
            </div>
            ${view.instantPower !== null
              ? html`<div
                  class="label instant"
                  style=${`bottom: calc(${instant * 100}% - 9px)`}
                  @click=${() => this._moreInfo(view.entities.peakOverloadPower)}
                >
                  <span class="caption">${t("instant_power")} ${formatKw(this.hass, view.instantPower)}</span>
                </div>`
              : nothing}
          </div>
        </div>

        <div class="available" @click=${() => this._moreInfo(view.entities.availablePower)}>
          <span class="value">${formatKw(this.hass, view.availablePower)}</span>
          ${t("available")}
        </div>

        ${this._config.show_loads && view.loads.length
          ? html`<div class="loads">${this._renderLoads(view.loads)}</div>`
          : nothing}
        </div>
      </ha-card>
    `;
  }

  private _renderLoads(loads: LoadView[]) {
    const names = this._config!.shorten_names
      ? stripCommonPrefix(loads.map((load) => load.name))
      : loads.map((load) => load.name);
    return loads.map(
      (load, index) => html`
        <button class="load" @click=${() => this._moreInfo(load.entityId)}>
          <span class="load-text">
            <span class="load-name">${names[index]}</span>
            <span class="load-power">
              ${formatKw(this.hass, load.power)} ${localize(this.hass, "max")}
            </span>
          </span>
          <span class="status ${load.status}">${localize(this.hass, STATUS_KEY[load.status])}</span>
        </button>
      `,
    );
  }

  static styles = css`
    :host {
      --lox-green: var(--success-color, #69c350);
      --lox-warning: var(--warning-color, #f4b400);
      --lox-critical: var(--error-color, #db4437);
      --lox-track: var(--secondary-background-color, rgba(127, 127, 127, 0.25));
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
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 8px;
    }
    .title {
      flex: 1 1 auto;
      font-size: 1.2em;
      font-weight: 500;
      color: var(--primary-text-color);
    }
    .chip {
      font-size: 0.8em;
      font-weight: 500;
      padding: 2px 10px;
      border-radius: 12px;
      color: var(--text-primary-color, #fff);
    }
    .chip.locked {
      background: var(--lox-warning);
      color: #000;
    }
    .chip.critical {
      background: var(--lox-critical);
    }
    .gauge {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 44px minmax(0, 1fr);
      gap: 12px;
      height: 180px;
      margin: 8px 0 4px;
    }
    .labels-left,
    .labels-right {
      position: relative;
    }
    .label {
      position: absolute;
      display: flex;
      flex-direction: column;
      line-height: 1.25;
      cursor: pointer;
    }
    .labels-left .label {
      left: 0;
      right: 0;
      text-align: right;
      align-items: flex-end;
    }
    .labels-right .label {
      left: 0;
      right: 0;
    }
    .label.max {
      top: 0;
    }
    .label.instant .caption {
      font-size: 0.75em;
    }
    .value {
      font-weight: 500;
      color: var(--primary-text-color);
    }
    .caption {
      font-size: 0.85em;
      color: var(--secondary-text-color);
      overflow-wrap: anywhere;
    }
    .bar {
      position: relative;
      height: 100%;
      border-radius: 6px;
      background: var(--lox-track);
      overflow: hidden;
      cursor: pointer;
    }
    .fill {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      border-radius: 0 0 6px 6px;
      background: linear-gradient(to top, var(--lox-green) 55%, var(--lox-warning));
      transition: height 0.6s ease;
    }
    .bar.critical .fill {
      background: linear-gradient(to top, var(--lox-warning), var(--lox-critical));
    }
    .marker {
      position: absolute;
      left: -2px;
      right: -2px;
      height: 2px;
      background: var(--primary-text-color);
      opacity: 0.7;
    }
    .available {
      text-align: center;
      color: var(--secondary-text-color);
      margin: 8px 0 12px;
      cursor: pointer;
    }
    .loads {
      display: grid;
      /* one column on a narrow card, more when the card is wide */
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
      gap: 6px;
    }
    .load {
      all: unset;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 12px;
      border-radius: 10px;
      background: var(--lox-track);
      cursor: pointer;
    }
    .load:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .load-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .load-name {
      color: var(--primary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .load-power {
      font-size: 0.8em;
      color: var(--secondary-text-color);
    }
    .status {
      flex: none;
      font-weight: 500;
      color: var(--secondary-text-color);
    }
    .status.active {
      color: var(--lox-green);
    }
    .status.reduced {
      color: var(--lox-warning);
    }
    .status.locked {
      color: var(--lox-critical);
    }
    .missing {
      padding: 0 16px 16px;
      color: var(--secondary-text-color);
    }
  `;
}
