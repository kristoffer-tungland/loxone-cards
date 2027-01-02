import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { ActivityLog, activityLogStyles } from "../activity-log/log";
import { ControlNotes, notesStyles } from "../notes/notes";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { formatKw, formatNumber, localize } from "../localize";
import { GridSnapper } from "../grid";
import { Pager, pagerStyles } from "../pager";
import { iconStyles } from "../icon-size";
import { entityIcon } from "../loxone-icon";
import { RowSize, rowSizeStyles } from "../row-size";
import { narrowTileStyles } from "../tile-text";
import type { HomeAssistant, LovelaceCardConfig } from "../types";
import {
  barFill,
  isRunning,
  buildLoadManagerView,
  findLoadManagerDevices,
  severity,
  smallNotice,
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
  /** `full` (default), `tile` or `row`. */
  layout?: "full" | "tile" | "row";
  show_loads?: boolean;
  /** `list` (default): every load; `chips`: only those running, as chips. */
  loads?: "list" | "chips";
  shorten_names?: boolean;
  /** Accepted for existing dashboards. PyLoxone cannot fetch a log for this control, so there is no button. */
  activity_log?: boolean;
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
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
  readonly log = new ActivityLog(this, () => this._logEntity());
  private _notes = new ControlNotes(this, () => (this._config?.layout === "full" ? this._controlEntity() : undefined));
  private _full = new FullCard(this);
  private _grid = new GridSnapper(this);

  private _pager = new Pager(this, {
    card: "ha-card.lm",
    body: ".lm-body",
    items: ".load, .load-chip, .control-note",
    // The header stays on every page, so it never stands apart from the gauge.
    pinned: [".meter"],
  });

  constructor() {
    super();
    new RowSize(this);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._grid.disconnect();
  }

  protected updated(): void {
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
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
    if (this._config?.layout === "row") return 1;
    if (this._config?.layout === "tile") return 2;
    if (this._config?.loads === "chips") return 6;
    const loads = this._config?.show_loads ? this._view()?.loads.length ?? 0 : 0;
    return 5 + Math.ceil(loads * 0.9);
  }

  getGridOptions() {
    // The same cells as the built-in tile card: full width, or 6 x 2 with a feature.
    if (this._config?.layout === "row") return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
    if (this._config?.layout === "tile") return { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
    return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || changed.has("_config") || !changed.has("hass")) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass) return true;
    // Only re-render when one of this card's entities changed.
    const ids = Object.values(this._view()?.entities ?? {}).concat(
      (this._view()?.loads ?? []).flatMap((load) => [load.entityId]),
    );
    return (
      old.themes !== this.hass.themes || old.locale !== this.hass.locale ||
      old.services !== this.hass.services ||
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

  /** The log is the load manager's, whichever of its values is asked. */
  private _logEntity(): string | undefined {
    return this._config?.activity_log === false ? undefined : this._controlEntity();
  }

  /** Any entity of the load manager stands for the block. */
  private _controlEntity(): string | undefined {
    return Object.values(this._view()?.entities ?? {}).find((id) => id && this.hass!.states[id]);
  }

  private _moreInfo(entityId: string | undefined): void {
    if (!entityId) return;
    this.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }),
    );
  }

  /** A tap on a small layout: the full card, or Home Assistant's dialog. */
  private _openFull(entityId: string | undefined, name: string): void {
    if (this._config!.opens === "more-info") this._moreInfo(entityId);
    else this._full.open(this._config!, entityId, name);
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

    if (this._config.layout === "tile" || this._config.layout === "row") {
      return this._renderSmall(view, title, this._config.layout);
    }

    const fill = barFill(view.power, view.maxPower);
    const level = severity(view.power, view.maxPower);
    const powerLabel = view.powerKind === "average" ? t("average_power") : t("current_power");
    const instant = barFill(view.instantPower, view.maxPower);

    return html`
      <ha-card class="lm" @pointerdown=${this._pager.pointerdown} @pointerup=${this._pager.pointerup} @click=${this._pager.click}>
        <div class="lm-body">
        <div class="header">
          <div class="title">${title}</div>
          ${view.lockedCount
            ? html`<div class="chip locked">${t("locked_loads", { count: view.lockedCount })}</div>`
            : nothing}
          ${view.maxPowerExceeded
            ? html`<div class="chip critical"><span class="long">${t("exceeded")}</span><span class="short">${t("exceeded_short")}</span></div>`
            : nothing}
          ${this.log.button(title)}
        </div>

        <div class="meter">
        <div class="gauge" role="img" aria-label=${`${powerLabel} ${formatKw(this.hass, view.power)}`}>
          <div class="labels-left" style=${`--at: ${fill * 100}%`}>
            <div
              class="label power"
              @click=${() => this._full.openEntity(view.entities.currentPower)}
            >
              <span class="value">${formatKw(this.hass, view.power)}</span>
              <span class="caption">${powerLabel}</span>
            </div>
          </div>
          <div
            class="bar ${level}"
            @click=${() => this._full.openEntity(view.entities.currentPower)}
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
          <div class="labels-right" style=${`--at: ${instant * 100}%`}>
            <div class="label max" @click=${() => this._full.openEntity(view.entities.maxPower)}>
              <span class="value">${formatKw(this.hass, view.maxPower)}</span>
              <span class="caption">${t("max_power")}</span>
            </div>
            ${view.instantPower !== null
              ? html`<div class="spacer"></div><div
                  class="label instant"
                  @click=${() => this._full.openEntity(view.entities.peakOverloadPower)}
                >
                  <span class="caption">${t("instant_power")} ${formatKw(this.hass, view.instantPower)}</span>
                </div>`
              : nothing}
          </div>
        </div>

        <div class="available" @click=${() => this._full.openEntity(view.entities.availablePower)}>
          <span class="value">${formatKw(this.hass, view.availablePower)}</span>
          ${t("available")}
        </div>
        </div>

        ${this._config.show_loads && view.loads.length
          ? this._config.loads === "chips"
            ? this._renderChips(view.loads)
            : html`<div class="loads">${this._renderLoads(view.loads)}</div>`
          : nothing}
        ${this._notes.template()}
        </div>
        ${this._pager.template()}
      </ha-card>
      ${this.log.template()} ${this._full.template()}
    `;
  }

  /** Tile and row: the available power (or an alert) as in the Loxone app, then the power of the maximum and a bar. */
  private _renderSmall(view: LoadManagerView, title: string, layout: "tile" | "row") {
    const level = view.maxPowerExceeded ? "critical" : severity(view.power, view.maxPower);
    const fill = barFill(view.power, view.maxPower) * 100;
    const main = view.entities.currentPower;
    const stateObj = main ? this.hass!.states[main] : undefined;
    const notice = smallNotice(view);
    const noticeText =
      notice === "exceeded"
        ? localize(this.hass, "exceeded_short")
        : notice === "locked"
          ? localize(this.hass, "locked_loads", { count: view.lockedCount! })
          : html`${formatKw(this.hass, view.availablePower)}<span class="word"> ${localize(this.hass, "available")}</span>`;

    const icon = entityIcon(this.hass, stateObj, `icon ${level}`);
    const name = html`<span class="small-name">${title}</span>`;
    const power = html`<span class="small-power"
      >${view.power === null || view.maxPower === null
        ? formatKw(this.hass, view.power)
        : `${formatNumber(this.hass, view.power, 2)} / ${formatKw(this.hass, view.maxPower)}`}</span
    >`;
    const noticeLine = html`<span class="notice notice-${notice}">${noticeText}</span>`;
    const bar = html`<div class="hbar ${level}">
      <div class="hfill" style=${`width: ${fill}%`}></div>
      ${view.instantPower !== null
        ? html`<div class="htick" style=${`left: ${barFill(view.instantPower, view.maxPower) * 100}%`}></div>`
        : nothing}
    </div>`;

    return html`<ha-card
      class="small ${layout}"
      @click=${() => this._openFull(main ?? Object.values(view.entities)[0], title)}
    >
      ${layout === "tile"
        ? html`<div class="head">${icon}${name}</div>
            ${noticeLine}${power}${bar}`
        : html`${icon}
            <div class="text">${name}${noticeLine}</div>
            <div class="side">${power}${bar}</div>`}
    </ha-card>${this._full.template()}`;
  }

  /** Short names: without the prefix all the loads share. */
  private _loadNames(loads: LoadView[]): string[] {
    const names = loads.map((load) => load.name);
    return this._config!.shorten_names ? stripCommonPrefix(names) : names;
  }

  /** Only the loads that run now. */
  private _renderChips(loads: LoadView[]) {
    const names = this._loadNames(loads);
    const running = loads.map((load, index) => ({ load, name: names[index] })).filter(({ load }) => isRunning(load));
    if (!running.length) return html`<div class="load-chips none">${localize(this.hass, "no_active_loads")}</div>`;
    return html`<div class="load-chips">
      ${running.map(({ load, name }) => {
        const status = localize(this.hass, STATUS_KEY[load.status]);
        return html`<button
          class="load-chip ${load.status}"
          title=${`${status} · ${formatKw(this.hass, load.power)} ${localize(this.hass, "max")}`}
          @click=${() => this._full.openEntity(load.entityId)}
        >
          <span class="load-dot"></span><span class="load-name">${name}</span>
          ${load.status === "reduced" ? html`<span class="load-note">${status}</span>` : nothing}
        </button>`;
      })}
    </div>`;
  }

  private _renderLoads(loads: LoadView[]) {
    const names = this._loadNames(loads);
    return loads.map(
      (load, index) => html`
        <button class="load" @click=${() => this._full.openEntity(load.entityId)}>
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

  static styles = [
    pagerStyles,
    notesStyles,
    activityLogStyles,
    fullCardStyles,
    css`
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
    /* In a dialog, which has the name and the log button. */
    :host([in-dialog]) .header:not(:has(.chip)),
    :host([in-dialog]) .title,
    :host([in-dialog]) ha-card .log-button {
      display: none;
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
    /* A spacer lowers each label to its level on the bar. It gives way to the
       labels, so they never leave the gauge or cover each other. */
    .labels-left,
    .labels-right {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .labels-left::before,
    .labels-right .spacer {
      content: "";
      flex: 0 1 calc(100% - var(--at) - var(--above));
      min-height: 0;
    }
    .labels-left {
      --above: 1.2em;
      align-items: flex-end;
    }
    .labels-right {
      /* The two lines of the maximum, and half of its own. */
      --above: 3em;
    }
    .label {
      flex: none;
      max-width: 100%;
      display: flex;
      flex-direction: column;
      line-height: 1.25;
      cursor: pointer;
    }
    .labels-left .label {
      text-align: right;
      align-items: flex-end;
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
    /* On pages: a lower gauge, so that it shares the page with the header. */
    .chip .short,
    :host([paged]) .chip .long {
      display: none;
    }
    :host([paged]) .chip .short {
      display: inline;
    }
    :host([paged]) .header {
      flex-wrap: nowrap;
      gap: 4px;
      margin-bottom: 4px;
    }
    :host([paged]) .title {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    :host([paged]) .chip {
      flex: none;
      padding: 2px 8px;
    }
    :host([paged]) .gauge {
      height: clamp(84px, calc(var(--pager-room) * 0.4), 180px);
      margin-top: 4px;
    }
    :host([paged]) .available {
      margin: 4px 0 8px;
    }
    /* On pages of a wide card: the loads beside the gauge. */
    ha-card.lm {
      container-type: inline-size;
    }
    @container (min-width: 360px) {
      :host([paged]) .lm-body:has(.loads, .load-chips) {
        display: grid;
        grid-template-columns: minmax(0, 6fr) minmax(0, 5fr);
        column-gap: 16px;
        align-items: center;
      }
      :host([paged]) .lm-body:has(.loads, .load-chips) .header {
        grid-column: 1 / -1;
      }
      :host([paged]) .lm-body:has(.loads, .load-chips) .gauge {
        height: clamp(84px, calc(var(--pager-room) - 84px), 180px);
        grid-template-columns: minmax(0, 1fr) 28px minmax(0, 1fr);
        gap: 8px;
      }
      :host([paged]) .loads {
        grid-template-columns: minmax(0, 1fr);
        align-self: start;
      }
      :host([paged]) .load {
        gap: 8px;
        padding: 8px 10px;
      }
      :host([paged]) .status {
        font-size: 0.85em;
      }
      /* The yellow dot says it. */
      :host([paged]) .load-note {
        display: none;
      }
    }
    .loads {
      display: grid;
      /* one column on a narrow card, more when the card is wide */
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
      gap: 6px;
    }
    .load {
      all: unset;
      touch-action: manipulation;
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
    .load-chips {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
    }
    .load-chips.none {
      font-size: 0.9em;
      color: var(--secondary-text-color);
    }
    .load-chip {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      max-width: 100%;
      height: 36px;
      padding: 0 14px 0 12px;
      border-radius: 18px;
      background: var(--lox-track);
      cursor: pointer;
    }
    .load-chip:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .load-dot {
      flex: none;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--lox-green);
    }
    .load-chip.reduced .load-dot {
      background: var(--lox-warning);
    }
    .load-note {
      flex: none;
      font-size: 0.85em;
      color: var(--secondary-text-color);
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
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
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
    /* As text these are too light on a light theme. */
    :host([light-theme]) .status.active {
      color: color-mix(in srgb, var(--lox-green) 50%, #000);
    }
    :host([light-theme]) .status.reduced {
      color: color-mix(in srgb, var(--lox-warning) 50%, #000);
    }
    .status.locked {
      color: var(--lox-critical);
    }
    /* Small layouts. */
    .small {
      display: flex;
      cursor: pointer;
    }
    .tile {
      flex-direction: column;
      gap: 2px;
      padding: 10px 12px;
    }
    .head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .row {
      flex-direction: row;
      align-items: center;
      gap: 12px;
      padding: 0 14px;
    }
    .row .text {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .row .side {
      /* Shrinks before the text does. */
      flex: 0 1000 140px;
      min-width: 92px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .icon {
      color: var(--lox-green);
    }
    .icon.warning {
      color: var(--lox-warning);
    }
    .icon.critical {
      color: var(--lox-critical);
    }
    .small-name,
    .small-power,
    .notice {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .small-name,
    .small-power {
      font-size: 0.85em;
      color: var(--secondary-text-color);
    }
    .notice {
      font-weight: 700;
      color: var(--primary-text-color);
    }
    .notice-locked {
      color: var(--lox-warning);
    }
    .notice-exceeded {
      color: var(--lox-critical);
    }
    /* Thin, so it does not look like a slider. */
    .hbar {
      position: relative;
      flex: none;
      height: 10px;
      border-radius: 5px;
      background: var(--lox-track);
      overflow: hidden;
    }
    .tile .hbar {
      margin-top: auto;
    }
    .hfill {
      height: 100%;
      background: var(--lox-green);
      transition: width 0.6s ease;
    }
    .hbar.warning .hfill {
      background: var(--lox-warning);
    }
    .hbar.critical .hfill {
      background: var(--lox-critical);
    }
    .htick {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 2px;
      margin-left: -1px;
      background: var(--primary-text-color);
    }
    .missing {
      padding: 0 16px 16px;
      color: var(--secondary-text-color);
    }
  `,
    rowSizeStyles,
    iconStyles,
    css`
      /* Narrow rows: the bar moves to the card's bottom edge. */
      :host([row-size]) .row {
        position: relative;
        overflow: hidden;
        padding: 0 10px;
      }
      :host([row-size]) .row .side {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
      }
      :host([row-size]) .row .small-power {
        display: none;
      }
      :host([row-size]) .row .hbar {
        height: 4px;
        border-radius: 0;
      }
      :host([row-size="s"]) .row .word,
      :host([row-size="xs"]) .row .word,
      :host([row-size="xs"]) .row .small-name {
        display: none;
      }
      :host([row-size="xs"]) .row {
        padding: 2px 6px 6px;
      }
    `,
    narrowTileStyles,
    css`
      :host([tile-size]) .tile .word {
        display: none;
      }
      :host([tile-size="xs"]) .tile .notice {
        font-size: 0.85em;
      }
      :host([tile-size="xs"]) .tile .small-power {
        display: none;
      }
    `,
    noTapZoom,
  ];
}
