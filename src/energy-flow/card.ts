import { LitElement, css, html, nothing, svg, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { dialogPageChanged, type DialogPage } from "../dialog/dialog";
import { EN_CARD_TAG } from "../entity/model";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { formatNumber, localize, type StringKey } from "../localize";
import { GridSnapper } from "../grid";
import { Pager, pagerStyles } from "../pager";
import { ControlNotes, notesStyles } from "../notes/notes";
import {
  FlowValues,
  PERIODS,
  buildMonitorView,
  canAsk,
  isMonitor,
  wantedNodes,
  type MonitorView,
  type Period,
  type Totals,
} from "./monitor";
import { iconStyles } from "../icon-size";
import { entityIcon } from "../loxone-icon";
import { RowSize, rowSizeStyles } from "../row-size";
import { narrowTileStyles } from "../tile-text";
import type { HassEntityState, HomeAssistant, LovelaceCardConfig } from "../types";
import {
  IDLE_KW,
  buildEnergyFlowView,
  findNode,
  flowEntities,
  stubFlow,
  type EnergyFlowConfig,
  type EnergyFlowView,
  type FlowNode,
} from "./model";

export const EF_CARD_TAG = "loxone-energy-flow-card";
export const EF_EDITOR_TAG = "loxone-energy-flow-card-editor";

export interface EnergyFlowCardConfig extends LovelaceCardConfig, EnergyFlowConfig {
  title?: string;
  /** `full` (default), `tile` or `row`. */
  layout?: "full" | "tile" | "row";
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
}

/** One circle of the star. */
interface StarPoint {
  key: string;
  name: string;
  icon?: string;
  stateObj?: HassEntityState;
  power: number | null;
  /** In place of the power: the energy of a period, and how to read it aloud. */
  text?: string;
  label?: string;
  /** Power comes from it to the hub (grid, solar, a discharging battery). */
  source: boolean;
  group: boolean;
  onClick: () => void;
}

/** The star's drawing, in units of its own width (100). */
const CENTER = { x: 50, y: 52 };
const RADIUS = 33;

/** Seconds for a dot from one end of a line to the other: calm, a little faster with more power (about 4 s at a few hundred W, 2 s from 5 kW). */
const duration = (kw: number) => `${Math.max(2, 4.5 / (1 + Math.abs(kw) * 0.25)).toFixed(2)}s`;

const PERIOD_NAMES: Record<Period, StringKey> = {
  actual: "ef_live",
  day: "ef_day",
  week: "ef_week",
  month: "ef_month",
  year: "ef_year",
};

const isMonitorView = (view: EnergyFlowView | MonitorView | undefined): view is MonitorView => !!view && "period" in view;

const active = (kw: number | null) => kw !== null && Math.abs(kw) >= IDLE_KW;

export class LoxoneEnergyFlowCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _group: { state: true },
    _period: { state: true },
  };

  hass?: HomeAssistant;
  layout?: string;
  private _config?: EnergyFlowCardConfig;
  /** The id of the group opened in the card; null on the star. */
  private _group: string | null = null;
  /** With Loxone's monitor: the power now, or the energy of a period. */
  private _period: Period = "actual";
  private _values = new FlowValues(this);
  private _notes = new ControlNotes(this, () => (this._small ? undefined : this._config?.entity));
  private _grid = new GridSnapper(this);
  private _full = new FullCard(this);

  private _pager = new Pager(this, {
    card: "ha-card.full",
    body: ".ef-body",
    items: ".tree-row, .control-note",
    pinned: [".title", ".footer", ".periods", ".failed", ".star", ".detail-bar"],
  });

  constructor() {
    super();
    new RowSize(this);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._grid.disconnect();
  }

  static getConfigElement(): HTMLElement {
    return document.createElement(EF_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): EnergyFlowCardConfig {
    return { type: `custom:${EF_CARD_TAG}`, ...stubFlow(hass) };
  }

  setConfig(config: EnergyFlowCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.nodes !== undefined && !Array.isArray(config.nodes)) {
      throw new Error("'nodes' must be a list of entities or groups");
    }
    if (config.entity && !String(config.entity).startsWith("sensor.")) {
      throw new Error("'entity' must be the sensor of an energy flow monitor");
    }
    this._config = config;
    this._group = null;
    this._period = "actual";
  }

  getCardSize(): number {
    if (this._config?.layout === "row") return 1;
    if (this._config?.layout === "tile") return 2;
    return 7;
  }

  getGridOptions() {
    if (this._config?.layout === "row") return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
    if (this._config?.layout === "tile") return { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
    return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || !changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || !this._config) return true;
    return (
      old.locale !== this.hass.locale ||
      old.themes !== this.hass.themes ||
      old.services !== this.hass.services ||
      [...flowEntities(this._config), ...this._levels].some((id) => old.states[id] !== this.hass!.states[id])
    );
  }

  /** The batteries' level sensors of the monitor in view. */
  private _levels: string[] = [];

  protected willUpdate(): void {
    this._pager.show(this._group ?? "");
    const { entity } = this._config ?? {};
    const view = this._small ? undefined : this._view();
    this._levels = isMonitorView(view) ? view.levelEntities : [];
    this._values.want(
      entity && isMonitorView(view)
        ? { entity, period: this._period, nodes: wantedNodes(view, this._group ? this._find(view, this._group) : undefined) }
        : null,
    );
  }

  private get _small(): boolean {
    return this._config?.layout === "tile" || this._config?.layout === "row";
  }

  /** From Loxone's monitor, or from the power sensors of the options. */
  private _view(): EnergyFlowView | MonitorView | undefined {
    if (!this.hass || !this._config) return undefined;
    const { entity } = this._config;
    if (!entity) return buildEnergyFlowView(this.hass, this._config);
    const stateObj = this.hass.states[entity];
    if (!isMonitor(stateObj)) return undefined;
    return buildMonitorView(this.hass, stateObj, {
      period: this._period,
      reply: this._values.reply,
      showOther: this._config.show_other,
    });
  }

  /** An opened group; those of solar and battery have no circle of their own among the consumers. */
  private _find(view: EnergyFlowView, id: string): FlowNode | undefined {
    const found = findNode([...view.nodes, ...(isMonitorView(view) ? view.sources : [])], id);
    if (!found || found.name) return found;
    return { ...found, name: this._t(id === "production" ? "ef_production" : id === "storage" ? "ef_storage" : "ef_other") };
  }

  protected updated(): void {
    this._grid.update(
      this.shadowRoot?.querySelector<HTMLElement>("ha-card.full"),
      this.shadowRoot?.querySelector<HTMLElement>(".ef-body"),
    );
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _moreInfo(entityId: string | undefined): void {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  /** A value of the card. The monitor's own is the power of the grid, without the card around it again. */
  private _openEntity(entityId: string | undefined): void {
    const { entity } = this._config!;
    if (entity && entityId === entity) this._full.open({ type: `custom:${EN_CARD_TAG}`, entity }, entity, this._t("ef_grid"));
    else this._full.openEntity(entityId);
  }

  /** A tap on a small layout: the full card, or Home Assistant's dialog. */
  private _openFull(entityId: string | undefined, name: string): void {
    if (this._config!.opens === "more-info") this._moreInfo(entityId);
    else this._full.open(this._config!, entityId, name);
  }

  /** To a group, or to the star. */
  private _go(group: string | null): void {
    this._group = group;
    if (this.hasAttribute("in-dialog")) dialogPageChanged(this);
  }

  /** In the dialog around the card. */
  dialogPage(): DialogPage | undefined {
    if (!this._group || !this._config || !this.hass) return undefined;
    const view = this._view();
    const group = view && this._find(view, this._group);
    return group && { title: group.name, entity: group.entityId, back: () => this._go(this._parentOf(group.id)) };
  }

  /** As Loxone: watts below 1 kW, kilowatts above. */
  private _power(kw: number | null): string {
    if (kw === null) return "– W";
    const value = Math.abs(kw);
    return value < 1 ? `${formatNumber(this.hass, value * 1000, 0)} W` : `${formatNumber(this.hass, value, 2)} kW`;
  }

  /** The energy of a period, one decimal as in Loxone while it is small; in kWh, or two amounts in one unit. */
  private _energy(kwh: number | null, back?: number | null, marks: [string, string] = ["", "− "]): string {
    if (kwh === null) return this._values.loading ? "…" : "–";
    const large = Math.max(Math.abs(kwh), Math.abs(back ?? 0)) >= 1000;
    const amount = (value: number) => {
      const shown = large ? value / 1000 : value;
      return formatNumber(this.hass, shown, Math.abs(shown) >= 100 ? 0 : 1);
    };
    const text = back ? `${marks[0]}${amount(kwh)} ${marks[1]}${amount(back)}` : amount(kwh);
    return `${text} ${large ? "MWh" : "kWh"}`;
  }

  /** What a node or a total has: power now, or energy, with what went the other way under it. */
  private _amount(value: number | null, back?: number | null): string {
    if (this._period === "actual") return this._power(value);
    return this._energy(value, back);
  }

  protected render() {
    if (!this._config || !this.hass) return nothing;
    const view = this._view();
    const title = this._config.title ?? this._t("ef_title");
    if (!view || view.missing) {
      const { entity } = this._config;
      const text = entity ? `${this._t("cc_missing")}: ${entity}` : this._t("ef_missing");
      return html`<ha-card class="missing-card"><div class="missing">${text}</div></ha-card>`;
    }
    if (this._config.layout === "tile" || this._config.layout === "row") {
      return this._renderSmall(view, title, this._config.layout);
    }
    const group = this._group ? this._find(view, this._group) : undefined;
    const monitor = isMonitorView(view) ? view : null;
    return html`<ha-card
      class="full"
      @pointerdown=${this._pager.pointerdown}
      @pointerup=${this._pager.pointerup}
      @click=${this._pager.click}
    >
      <div class="ef-body">
        ${group
          ? this._renderGroup(group, monitor)
          : html`<div class="title">${title}</div>
              ${monitor ? this._renderPeriods() : nothing} ${this._renderStar(view)}
              ${monitor ? this._renderFooter(monitor) : nothing} ${this._notes.template()}`}
      </div>
      ${this._pager.template()}
    </ha-card>${this._full.template()}`;
  }

  private _renderPeriods() {
    if (!canAsk(this.hass)) return nothing;
    return html`<div class="periods" role="radiogroup" aria-label=${this._t("ef_period")}>
        ${PERIODS.map(
          (period) => html`<button
            class="period ${period === this._period ? "current" : ""}"
            role="radio"
            aria-checked=${period === this._period ? "true" : "false"}
            @click=${() => (this._period = period)}
          >
            ${this._t(PERIOD_NAMES[period])}
          </button>`,
        )}
      </div>
      ${this._values.failed
        ? html`<div class="failed" role="alert">
            <span>${this._t("ef_failed")}</span>
            <button class="retry" @click=${() => this._values.retry()}>${this._t("mp_retry")}</button>
          </div>`
        : nothing}`;
  }

  /** The home's consumption, and the prices the monitor has. */
  private _renderFooter({ home, prices }: MonitorView) {
    const currency = this.hass!.config?.currency;
    const price = (key: StringKey, value: number | null) =>
      // Without a price in Loxone both are 0.
      value === null || (!prices.import && !prices.export)
        ? nothing
        : html`<span>${this._t(key, { price: `${formatNumber(this.hass, value, 2)}${currency ? ` ${currency}` : ""}/kWh` })}</span>`;
    return html`<div class="footer">
      <span class="home"><ha-icon icon="mdi:home-outline"></ha-icon>${this._t("ef_home")} <b>${this._amount(home)}</b></span>
      ${this._period === "actual"
        ? html`${price("ef_price_import", prices.import)}${price("ef_price_export", prices.export)}`
        : nothing}
    </div>`;
  }

  /** The energy of a source in a period: to the house, and from it. */
  private _total({ into, out }: Totals): Pick<StarPoint, "text" | "label"> {
    return { text: this._energy(into, out, ["↓ ", "↑ "]), label: this._energy(into, out) };
  }

  /** The circles around the hub, from the grid at the top clockwise, in the configured order. */
  private _points(view: EnergyFlowView): StarPoint[] {
    const config = this._config!;
    const totals = isMonitorView(view) ? view.totals : null;
    /** A source of the monitor opens its meters, or the only one's entity. */
    const open = (id: "production" | "storage", entity: string | undefined) => {
      const node = isMonitorView(view) ? view.sources.find((item) => item.id === id) : undefined;
      const own = entity ?? node?.entityId;
      // Without a meter of its own there is only the monitor.
      return node?.children.length ? () => this._go(id) : () => (own ? this._openEntity(own) : this._moreInfo(config.entity));
    };
    const points: StarPoint[] = [];
    if (view.gridEntities.length) {
      points.push({
        key: "grid",
        name: !totals && view.grid !== null && view.grid < -IDLE_KW ? this._t("ef_export") : this._t("ef_grid"),
        icon: "mdi:transmission-tower",
        power: view.grid,
        ...(totals && this._total(totals.grid)),
        source: (view.grid ?? 0) >= 0,
        group: false,
        onClick: () => this._openEntity((isMonitorView(view) && view.gridMeter) || view.gridEntities[0]),
      });
    }
    if (view.hasProduction) {
      points.push({
        key: "solar",
        name: this._t("ef_production"),
        icon: "mdi:solar-power-variant",
        power: view.production,
        ...(totals && this._total(totals.production)),
        source: true,
        group: false,
        onClick: open("production", config.entity ? undefined : config.production),
      });
    }
    if (view.hasStorage) {
      const charging = !totals && view.storage !== null && view.storage < -IDLE_KW ? "-charging" : "";
      const soc = view.soc === null ? null : Math.max(1, Math.min(10, Math.round(view.soc / 10))) * 10;
      points.push({
        key: "battery",
        name: view.soc === null ? this._t("ef_storage") : `${this._t("ef_storage")} ${formatNumber(this.hass, view.soc, 0)}\u202f%`, // narrow: "Speicher 64 %" just fits
        icon: soc === null ? `mdi:battery${charging || "-outline"}` : soc === 100 && !charging ? "mdi:battery" : `mdi:battery${charging}-${soc}`,
        power: view.storage,
        ...(totals && this._total(totals.storage)),
        source: (view.storage ?? 0) >= 0,
        group: false,
        onClick: open("storage", config.entity ? undefined : config.storage),
      });
    }
    for (const node of view.nodes) {
      const group = node.children.some((child) => !child.other);
      points.push({
        key: node.id,
        name: this._nameOf(node),
        icon: node.icon ?? (node.other ? "mdi:home-lightning-bolt-outline" : group && !node.stateObj ? "mdi:format-list-bulleted" : undefined),
        stateObj: node.stateObj,
        power: node.power,
        ...(totals && { text: this._amount(node.power, node.back) }),
        // A consumer can deliver too.
        source: (node.power ?? 0) < 0,
        group,
        onClick: () => (group ? this._go(node.id) : this._openEntity(node.entityId)),
      });
    }
    return points;
  }

  private _nameOf(node: FlowNode): string {
    return node.name || (node.other ? this._t("ef_other") : "");
  }

  /** Loxone's Energy Flow Monitor: a hub, a line to every circle, a dot running along the lines with power. */
  private _renderStar(view: EnergyFlowView) {
    const points = this._points(view);
    const placed = points.map((point, index) => {
      const angle = -Math.PI / 2 + (index * 2 * Math.PI) / points.length;
      return { point, x: CENTER.x + RADIUS * Math.cos(angle), y: CENTER.y + RADIUS * Math.sin(angle) };
    });
    // Room between two neighbours, so that circles and labels never meet.
    const chord = 2 * RADIUS * Math.sin(Math.PI / Math.max(points.length, 5));
    const size = Math.min(17, chord * 0.58);
    const label = Math.min(30, chord - 1);
    return html`<div class="star" style=${`--size: ${size.toFixed(2)}cqw; --label: ${label.toFixed(2)}cqw`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        ${placed.map(({ point, x, y }) => {
          const on = point.text === undefined && active(point.power);
          const [from, to] = point.source ? [{ x, y }, CENTER] : [CENTER, { x, y }];
          return svg`<line class="link" x1=${CENTER.x} y1=${CENTER.y} x2=${x} y2=${y}></line>
            ${on
              ? svg`<circle class="dot" r="1.2">
                  <animateMotion dur=${duration(point.power!)} repeatCount="indefinite"
                    path=${`M${from.x},${from.y} L${to.x},${to.y}`}></animateMotion>
                </circle>`
              : nothing}`;
        })}
        <circle class="hub" cx=${CENTER.x} cy=${CENTER.y} r="1.9"></circle>
      </svg>
      ${placed.map(({ point, x, y }) => this._renderPoint(point, x, y))}
    </div>`;
  }

  private _icon(icon: string | undefined, stateObj: HassEntityState | undefined) {
    return icon || !stateObj
      ? html`<ha-icon .icon=${icon ?? "mdi:flash"}></ha-icon>`
      : entityIcon(this.hass, stateObj);
  }

  private _renderPoint(point: StarPoint, x: number, y: number) {
    const text = point.text ?? this._power(point.power);
    // A total of nothing is idle too.
    const on = point.text === undefined ? active(point.power) : /[1-9]/.test(text);
    const upper = y < CENTER.y - 1;
    return html`<button
      class="point ${on ? "on" : ""} ${point.group ? "group" : ""} ${upper ? "upper" : "lower"}"
      style=${`left: ${x}%; top: ${y}%`}
      aria-label=${`${point.name} ${point.label ?? text}`}
      @click=${point.onClick}
    >
      <span class="circle">${this._icon(point.icon, point.stateObj)}</span>
      <span class="label"><span class="value">${text}</span><span class="name">${point.name}</span></span>
    </button>`;
  }

  /** A group as Loxone shows it: the group, and its members indented under it. */
  private _renderGroup(group: FlowNode, monitor: MonitorView | null) {
    return html`<div class="detail-bar">
        <button class="back" aria-label=${this._t("lc_back")} @click=${() => this._go(this._parentOf(group.id))}>
          <ha-icon icon="mdi:chevron-left"></ha-icon>
        </button>
        <span class="group-name">${group.name}</span>
      </div>
      ${monitor ? this._renderPeriods() : nothing}
      ${this._renderTreeRow(group, false)}
      ${group.children.map((child) => this._renderTreeRow(child, true))}`;
  }

  private _renderTreeRow(node: FlowNode, child: boolean) {
    const group = child && node.children.some((inner) => !inner.other);
    const icon = node.icon ?? (node.other ? "mdi:home-lightning-bolt-outline" : node.children.length && !node.stateObj ? "mdi:format-list-bulleted" : undefined);
    return html`<button
      class="tree-row ${child ? "child" : ""} ${active(node.power) ? "on" : ""} ${group || (!child && node.children.length) ? "group" : ""}"
      @click=${() => (group ? this._go(node.id) : this._openEntity(node.entityId))}
    >
      <span class="circle">${this._icon(icon, node.stateObj)}</span>
      <span class="tree-text">
        <span class="value">${this._amount(node.power, node.back)}</span>
        <span class="name">${this._nameOf(node)}${node.level === undefined ? "" : ` · ${formatNumber(this.hass, node.level, 0)} %`}</span>
      </span>
    </button>`;
  }

  private _parentOf(id: string): string | null {
    const at = id.lastIndexOf(".");
    return at < 0 ? null : id.slice(0, at);
  }

  /** Tile and row as Loxone's favourite: the grid's power, with an arrow for import or export. */
  private _renderSmall(view: EnergyFlowView, title: string, layout: "tile" | "row") {
    const exporting = view.grid !== null && view.grid < -IDLE_KW;
    const lead = view.gridEntities.length ? view.grid : view.home;
    const arrow = view.gridEntities.length
      ? html`<ha-icon class="arrow" icon=${exporting ? "mdi:arrow-up" : "mdi:arrow-down"}></ha-icon>`
      : nothing;
    const sub: string[] = [];
    if (view.gridEntities.length && view.home !== null) sub.push(`${this._t("ef_home")} ${this._power(view.home)}`);
    if (view.hasProduction) sub.push(`${this._t("ef_production")} ${this._power(view.production)}`);
    if (view.hasStorage) sub.push(`${this._t("ef_storage")} ${this._power(view.storage)}`);
    const icon = html`<ha-icon class="icon" icon="mdi:graph-outline"></ha-icon>`;
    const name = html`<span class="small-name">${title}</span>`;
    const power = html`<span class="small-power">${arrow}${this._power(lead)}</span>`;
    const more = html`<span class="small-sources">${sub.join(" · ")}</span>`;
    return html`<ha-card class="small ${layout}" @click=${() => this._openFull(view.gridEntities[0] ?? view.homeEntity, title)}>
      ${layout === "tile"
        ? html`<div class="head">${icon}</div>
            ${name}${power}${more}`
        : html`${icon}
            <div class="text">${name}${power}</div>
            <div class="side">${more}</div>`}
    </ha-card>${this._full.template()}`;
  }

  static styles = [
    pagerStyles,
    notesStyles,
    fullCardStyles,
    css`
      :host {
        display: block;
        height: 100%;
        /* Loxone's energy flow orange, and its grey for what is idle. */
        --ef-on: #f5862b;
        --ef-off: color-mix(in srgb, var(--primary-text-color) 45%, transparent);
        --ef-line: color-mix(in srgb, var(--primary-text-color) 35%, transparent);
        --lx-green: #69c350;
        --lx-surface: var(--secondary-background-color, rgba(127, 127, 127, 0.18));
        --ef-bg: var(--ha-card-background, var(--card-background-color, #1c1c1c));
      }
      ha-card {
        box-sizing: border-box;
        height: 100%;
        overflow: hidden;
      }
      button {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        cursor: pointer;
        color: var(--primary-text-color);
      }
      button:focus-visible {
        outline: 2px solid var(--primary-color);
        border-radius: 8px;
      }
      .full {
        padding: 16px;
      }
      .title {
        text-align: center;
        color: var(--secondary-text-color);
        margin-bottom: 4px;
      }

      /* The card itself is transparent there; the circles cover the lines. */
      :host([in-dialog]) {
        --ef-bg: var(--lx-dialog-surface);
      }
      /* In a dialog, which has the name and the back button. */
      :host([in-dialog]) .title,
      :host([in-dialog]) .detail-bar {
        display: none;
      }

      /* The star: square, its drawing in % of its width. */
      .star {
        position: relative;
        container-type: inline-size;
        width: min(100%, 368px);
        aspect-ratio: 1;
        margin: 0 auto;
      }
      .star svg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        overflow: visible;
      }
      .link {
        stroke: var(--ef-line);
        stroke-width: 0.45;
      }
      .hub {
        fill: var(--ef-off);
      }
      .dot {
        fill: var(--ef-on);
      }
      /* A small star keeps the values, not the names. */
      @container (max-width: 200px) {
        .point .name {
          display: none;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .dot {
          display: none;
        }
      }
      .circle {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        width: var(--size);
        height: var(--size);
        border-radius: 50%;
        border: 2px solid var(--ef-off);
        background: var(--ef-bg);
        color: var(--ef-off);
        --mdc-icon-size: calc(var(--size) * 0.46);
      }
      .on > .circle {
        border-color: var(--ef-on);
        color: var(--ef-on);
      }
      /* A group: a second circle behind it, as in Loxone. */
      .group > .circle {
        --shift: calc(var(--size) * 0.14);
        box-shadow:
          var(--shift) 0 0 -2px var(--ef-bg),
          var(--shift) 0 0 0 var(--ef-off);
      }
      .point {
        position: absolute;
        width: var(--size);
        height: var(--size);
        transform: translate(-50%, -50%);
        border-radius: 50%;
      }
      .label {
        position: absolute;
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        width: var(--label);
        line-height: 1.25;
        font-size: clamp(9px, 3.5cqw, 13px);
        text-align: center;
      }
      .upper .label {
        bottom: calc(100% + 4px);
      }
      .lower .label {
        top: calc(100% + 4px);
        flex-direction: column-reverse;
      }
      .value {
        font-weight: 700;
        white-space: nowrap;
      }
      .name {
        max-width: 100%;
        color: var(--secondary-text-color);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* With Loxone's monitor: now, or a period. */
      .periods {
        display: flex;
        gap: 4px;
        margin: 0 0 8px;
        padding: 3px;
        border-radius: 12px;
        background: color-mix(in srgb, var(--primary-text-color) 7%, transparent);
      }
      .period {
        flex: 1 1 auto;
        min-width: 0;
        padding: 8px 2px;
        border-radius: 9px;
        text-align: center;
        font-size: 0.9em;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .period.current {
        background: color-mix(in srgb, var(--ef-on) 28%, transparent);
        font-weight: 600;
      }
      .failed {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
        gap: 4px 12px;
        font-size: 0.9em;
        color: var(--secondary-text-color);
      }
      .retry {
        padding: 6px 12px;
        border-radius: 10px;
        background: var(--lx-surface);
      }
      .footer {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 2px 14px;
        margin-top: 16px;
        font-size: 0.9em;
        color: var(--secondary-text-color);
        --mdc-icon-size: 18px;
      }
      .footer .home {
        display: flex;
        align-items: center;
        gap: 5px;
        color: var(--primary-text-color);
      }

      /* A group opened in the card: the group, its members indented. */
      .detail-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 12px;
      }
      .back {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: var(--lx-surface);
      }
      .group-name {
        flex: 1;
        min-width: 0;
        font-size: 1.1em;
        font-weight: 500;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .tree-row {
        --size: 52px;
        display: flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        padding: 6px 0;
      }
      .tree-row.child {
        padding-left: 36px;
      }
      .tree-row .circle {
        flex: none;
      }
      .tree-text {
        min-width: 0;
        display: flex;
        flex-direction: column;
        line-height: 1.3;
      }

      /* On pages: the star as large as the page allows. */
      :host([paged]) .star {
        width: min(100%, 368px, calc(var(--pager-room) - var(--ef-more, 28px)));
      }
      /* With the periods over it, in the place of the title, so the first page has both. */
      :host([paged]) .ef-body:has(.periods) {
        --ef-more: 52px;
      }
      :host([paged]) .ef-body:has(.periods) .title {
        display: none;
      }
      :host([paged]) .tree-row {
        --size: 44px;
        padding: 3px 0;
      }
      :host([paged]) .detail-bar {
        margin-bottom: 4px;
      }

      /* Small layouts, as Loxone's favourite. */
      .small {
        display: flex;
        cursor: pointer;
      }
      .tile {
        flex-direction: column;
        gap: 0;
        padding: 10px 12px;
      }
      .head {
        display: flex;
        margin-bottom: auto;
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
        flex: 0 1000 auto;
        min-width: 0;
        text-align: right;
      }
      /* Cut off with three dots, which an inline text is not. */
      .row .small-sources {
        display: block;
      }
      .icon {
        color: var(--lx-green);
      }
      .small-name,
      .small-power,
      .small-sources {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
      }
      .small-name,
      .small-sources {
        font-size: 0.85em;
        color: var(--secondary-text-color);
      }
      .small-power {
        display: flex;
        align-items: center;
        font-weight: 700;
      }
      .arrow {
        --mdc-icon-size: 18px;
        margin-right: 2px;
      }
      .missing {
        padding: 16px;
        color: var(--secondary-text-color);
      }
    `,
    rowSizeStyles,
    iconStyles,
    css`
      :host([row-size]) .row .side {
        display: none;
      }
      :host([row-size="xs"]) .row .small-name {
        display: none;
      }
    `,
    narrowTileStyles,
    css`
      :host([tile-size="xs"]) .tile .small-power {
        font-size: 0.75em;
      }
      :host([tile-size="xs"]) .tile .arrow {
        --mdc-icon-size: 12px;
        margin: 0;
      }
      :host([tile-size="xs"]) .tile .small-sources {
        display: none;
      }
    `,
    noTapZoom,
  ];
}
