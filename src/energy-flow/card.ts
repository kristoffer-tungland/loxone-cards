import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { formatKw, formatNumber, localize, type StringKey } from "../localize";
import { GridSnapper } from "../grid";
import { Pager, pagerStyles } from "../pager";
import { RowSize, rowSizeStyles } from "../row-size";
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
}

type Direction = "in" | "out" | "idle";

/** Seconds for one step of the dots: faster with more power. */
const speed = (kw: number | null) => `${Math.max(0.35, 1.6 / (1 + Math.abs(kw ?? 0))).toFixed(2)}s`;

const direction = (kw: number | null, positiveIsIn: boolean): Direction =>
  kw === null || Math.abs(kw) < IDLE_KW ? "idle" : kw > 0 === positiveIsIn ? "in" : "out";

export class LoxoneEnergyFlowCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _group: { state: true },
  };

  hass?: HomeAssistant;
  layout?: string;
  private _config?: EnergyFlowCardConfig;
  /** The id of the group opened in the card; null on the overview. */
  private _group: string | null = null;
  private _grid = new GridSnapper(this);

  private _pager = new Pager(this, {
    card: "ha-card.full",
    body: ".ef-body",
    items: ".section-title, .node-row",
    heading: ".section-title",
    pinned: [".title", ".flow", ".detail-bar"],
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
    this._config = config;
    this._group = null;
  }

  getCardSize(): number {
    if (this._config?.layout === "row") return 1;
    if (this._config?.layout === "tile") return 2;
    return 4 + (this._config?.nodes?.length ?? 0);
  }

  getGridOptions() {
    if (this._config?.layout === "row") return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
    if (this._config?.layout === "tile") return { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
    return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || !this._config) return true;
    return (
      old.locale !== this.hass.locale ||
      old.themes !== this.hass.themes ||
      flowEntities(this._config).some((id) => old.states[id] !== this.hass!.states[id])
    );
  }

  protected willUpdate(): void {
    this._pager.show(this._group ?? "");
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

  private _kw(value: number | null): string {
    return formatKw(this.hass, value === null ? null : Math.abs(value));
  }

  protected render() {
    if (!this._config || !this.hass) return nothing;
    const view = buildEnergyFlowView(this.hass, this._config);
    const title = this._config.title ?? this._t("ef_title");
    if (view.missing) {
      return html`<ha-card class="missing-card"><div class="missing">${this._t("ef_missing")}</div></ha-card>`;
    }
    if (this._config.layout === "tile" || this._config.layout === "row") {
      return this._renderSmall(view, title, this._config.layout);
    }
    const group = this._group ? findNode(view.nodes, this._group) : undefined;
    return html`<ha-card
      class="full"
      @pointerdown=${this._pager.pointerdown}
      @pointerup=${this._pager.pointerup}
      @click=${this._pager.click}
    >
      <div class="ef-body">
        ${group
          ? this._renderGroupBar(group)
          : html`<div class="title">${title}</div>
              ${this._renderFlow(view)}`}
        ${(group ? group.children : view.nodes).length
          ? html`<div class="section-title">${this._t("ef_consumers")}</div>
              <div class="list">${(group ? group.children : view.nodes).map((node) => this._renderNode(node))}</div>`
          : nothing}
      </div>
      ${this._pager.template()}
    </ha-card>`;
  }

  /** Grid — home — solar, the battery under the home, as Loxone's Energy Flow Monitor draws them. */
  private _renderFlow(view: EnergyFlowView) {
    const hasGrid = view.gridEntities.length > 0;
    const hasSolar = Boolean(this._config!.production);
    const hasBattery = Boolean(this._config!.storage);
    const gridOut = view.grid !== null && view.grid < -IDLE_KW;
    const soc = view.soc === null ? "" : ` · ${formatNumber(this.hass, view.soc, 0)} %`;
    return html`<div class="flow">
      ${hasGrid
        ? html`${this._renderPoint(
              gridOut ? "grid export" : "grid",
              gridOut ? "mdi:transmission-tower-import" : "mdi:transmission-tower",
              gridOut ? this._t("ef_export") : this._t("ef_grid"),
              this._kw(view.grid),
              view.gridEntities[0],
            )}
            <div
              class="line h grid ${gridOut ? "export" : ""} ${direction(view.grid, true)}"
              style=${`--speed: ${speed(view.grid)}`}
            ></div>`
        : nothing}
      ${this._renderPoint("home", "mdi:home-outline", this._t("ef_home"), this._kw(view.home), view.homeEntity ?? view.gridEntities[0])}
      ${hasSolar
        ? html`<div
              class="line h solar ${direction(view.production, false)}"
              style=${`--speed: ${speed(view.production)}`}
            ></div>
            ${this._renderPoint("solar", "mdi:solar-power-variant", this._t("ef_production"), this._kw(view.production), this._config!.production)}`
        : nothing}
      ${hasBattery
        ? html`<div
              class="line v battery ${direction(view.storage, false)}"
              style=${`--speed: ${speed(view.storage)}`}
            ></div>
            ${this._renderPoint(
              "battery",
              view.soc === null ? "mdi:battery-outline" : `mdi:battery-${Math.max(1, Math.min(10, Math.round(view.soc / 10))) * 10}`.replace("battery-100", "battery"),
              this._t(direction(view.storage, true) === "in" ? "ef_discharging" : direction(view.storage, true) === "out" ? "ef_charging" : "ef_storage"),
              `${this._kw(view.storage)}${soc}`,
              this._config!.storage,
            )}`
        : nothing}
    </div>`;
  }

  private _renderPoint(kind: string, icon: string, label: string, value: string, entityId: string | undefined) {
    return html`<button class="point ${kind}" @click=${() => this._moreInfo(entityId)}>
      <span class="circle"><ha-icon .icon=${icon}></ha-icon></span>
      <span class="point-label">${label}</span>
      <span class="point-value">${value}</span>
    </button>`;
  }

  private _renderGroupBar(group: FlowNode) {
    return html`<div class="detail-bar">
      <button class="back" aria-label=${this._t("lc_back")} @click=${() => (this._group = this._parentOf(group.id))}>
        <ha-icon icon="mdi:chevron-left"></ha-icon>
      </button>
      <span class="group-name">${group.name}</span>
      <button class="group-power" @click=${() => this._moreInfo(group.entityId)} ?disabled=${!group.entityId}>
        ${this._kw(group.power)}
      </button>
    </div>`;
  }

  private _parentOf(id: string): string | null {
    const at = id.lastIndexOf(".");
    return at < 0 ? null : id.slice(0, at);
  }

  private _icon(node: FlowNode, active: boolean) {
    const cls = `node-icon ${active ? "on" : ""}`;
    if (node.icon) return html`<ha-icon class=${cls} .icon=${node.icon}></ha-icon>`;
    if (node.other) return html`<ha-icon class=${cls} icon="mdi:dots-horizontal-circle-outline"></ha-icon>`;
    if (node.children.length && !node.stateObj) return html`<ha-icon class=${cls} icon="mdi:select-group"></ha-icon>`;
    return html`<ha-state-icon class=${cls} .hass=${this.hass} .stateObj=${node.stateObj as HassEntityState}></ha-state-icon>`;
  }

  private _renderNode(node: FlowNode) {
    const group = node.children.some((child) => !child.other);
    const active = (node.power ?? 0) >= IDLE_KW;
    const percent = Math.round(node.share * 100);
    const sub = group
      ? `${this._t("ef_consumer_count", { count: node.children.filter((child) => !child.other).length })} · ${percent} %`
      : `${percent} %`;
    return html`<div
      class="node-row ${group ? "group" : ""} ${active ? "" : "idle"}"
      role="button"
      tabindex="0"
      @click=${() => (group ? (this._group = node.id) : this._moreInfo(node.entityId))}
      @keydown=${(ev: KeyboardEvent) => {
        if (ev.key === "Enter" || ev.key === " ") (ev.currentTarget as HTMLElement).click();
      }}
    >
      ${this._icon(node, active)}
      <span class="text">
        <span class="node-name">${node.other ? this._t("ef_other") : node.name}</span>
        <span class="node-sub">${sub}</span>
      </span>
      <span class="node-power">${this._kw(node.power)}</span>
      ${group ? html`<ha-icon class="chevron" icon="mdi:chevron-right"></ha-icon>` : nothing}
      <span class="share" style=${`width: ${node.share * 100}%`}></span>
    </div>`;
  }

  /** Tile and row: the home's consumption, and where it comes from. */
  private _renderSmall(view: EnergyFlowView, title: string, layout: "tile" | "row") {
    const sources: string[] = [];
    if (view.gridEntities.length) {
      const out = view.grid !== null && view.grid < -IDLE_KW;
      sources.push(`${out ? this._t("ef_export") : this._t("ef_grid")} ${this._kw(view.grid)}`);
    }
    if (this._config!.production) sources.push(`${this._t("ef_production")} ${this._kw(view.production)}`);
    if (this._config!.storage) sources.push(`${this._t("ef_storage")} ${this._kw(view.storage)}`);
    const icon = html`<ha-icon class="icon" icon="mdi:home-lightning-bolt-outline"></ha-icon>`;
    const name = html`<span class="small-name">${title}</span>`;
    const power = html`<span class="small-power">${this._kw(view.home)}</span>`;
    const from = html`<span class="small-sources">${sources.join(" · ")}</span>`;
    return html`<ha-card class="small ${layout}" @click=${() => this._moreInfo(view.homeEntity ?? view.gridEntities[0])}>
      ${layout === "tile"
        ? html`<div class="head">${icon}${name}</div>
            ${power}${from}`
        : html`${icon}
            <div class="text">${name}${power}</div>
            <div class="side">${from}</div>`}
    </ha-card>`;
  }

  static styles = [
    pagerStyles,
    css`
      :host {
        display: block;
        height: 100%;
        --ef-home: #69c350;
        --ef-grid: var(--energy-grid-consumption-color, #488fc2);
        --ef-return: var(--energy-grid-return-color, #8353d1);
        --ef-solar: var(--energy-solar-color, #ff9800);
        --ef-battery: var(--energy-battery-out-color, #4db6ac);
        --lx-surface: var(--secondary-background-color, rgba(127, 127, 127, 0.18));
        --lx-surface-2: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
      }
      ha-card {
        box-sizing: border-box;
        height: 100%;
        overflow: hidden;
      }
      button {
        all: unset;
        box-sizing: border-box;
        cursor: pointer;
        color: var(--primary-text-color);
      }
      button:focus-visible,
      .node-row:focus-visible {
        outline: 2px solid var(--primary-color);
      }
      button:disabled {
        cursor: default;
      }
      .full {
        padding: 16px;
      }
      .title {
        text-align: center;
        color: var(--secondary-text-color);
        margin-bottom: 12px;
      }

      /* The flow: five columns, so the home stays in the middle. */
      .flow {
        display: grid;
        grid-template-columns: 76px minmax(20px, 1fr) 84px minmax(20px, 1fr) 76px;
        grid-template-areas:
          "grid lgrid home lsolar solar"
          ". . lbattery . ."
          ". . battery . .";
        align-items: start;
        max-width: 420px;
        margin: 0 auto 8px;
      }
      .point {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        min-width: 0;
        text-align: center;
      }
      .point.grid {
        grid-area: grid;
      }
      .point.home {
        grid-area: home;
      }
      .point.solar {
        grid-area: solar;
      }
      .point.battery {
        grid-area: battery;
      }
      .circle {
        --size: 56px;
        display: flex;
        align-items: center;
        justify-content: center;
        width: var(--size);
        height: var(--size);
        border-radius: 50%;
        border: 2px solid var(--color);
        color: var(--color);
        background: color-mix(in srgb, var(--color) 12%, transparent);
        box-sizing: border-box;
        --mdc-icon-size: 28px;
      }
      .grid {
        --color: var(--ef-grid);
      }
      .grid.export {
        --color: var(--ef-return);
      }
      .home {
        --color: var(--ef-home);
      }
      .home .circle {
        --size: 68px;
        --mdc-icon-size: 34px;
      }
      .solar {
        --color: var(--ef-solar);
      }
      .battery {
        --color: var(--ef-battery);
      }
      .point-label {
        font-size: 0.8em;
        color: var(--secondary-text-color);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
      }
      .point-value {
        font-weight: 600;
        white-space: nowrap;
      }
      .home .point-value {
        font-size: 1.15em;
      }
      /* Dots that move towards where the power goes. */
      .line {
        --dot: radial-gradient(circle, var(--color) 2px, transparent 2.5px);
        align-self: center;
        justify-self: stretch;
        opacity: 0.9;
      }
      .line.h {
        height: 6px;
        /* Level with the middle of the circles. */
        margin-top: calc(34px - 3px);
        align-self: start;
        background: var(--dot) 0 50% / 12px 6px repeat-x;
      }
      .line.v {
        grid-area: lbattery;
        justify-self: center;
        width: 6px;
        height: 28px;
        margin: 4px 0;
        background: var(--dot) 50% 0 / 6px 12px repeat-y;
      }
      .line.h.grid {
        grid-area: lgrid;
      }
      .line.h.solar {
        grid-area: lsolar;
      }
      .line.idle {
        --dot: radial-gradient(circle, var(--divider-color, rgba(127, 127, 127, 0.4)) 1.5px, transparent 2px);
      }
      .line.h.in {
        animation: right var(--speed) linear infinite;
      }
      .line.h.out {
        animation: left var(--speed) linear infinite;
      }
      .line.v.in {
        animation: up var(--speed) linear infinite;
      }
      .line.v.out {
        animation: down var(--speed) linear infinite;
      }
      @keyframes right {
        to {
          background-position-x: 12px;
        }
      }
      @keyframes left {
        to {
          background-position-x: -12px;
        }
      }
      @keyframes up {
        to {
          background-position-y: -12px;
        }
      }
      @keyframes down {
        to {
          background-position-y: 12px;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .line {
          animation: none !important;
        }
      }

      /* Consumers: one row each, a thin bar for its share. */
      .section-title {
        font-size: 0.9em;
        font-weight: 600;
        color: var(--secondary-text-color);
        margin: 12px 0 8px;
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .node-row {
        position: relative;
        display: flex;
        align-items: center;
        gap: 12px;
        height: 56px;
        box-sizing: border-box;
        padding: 0 14px;
        border-radius: 10px;
        background: var(--lx-surface-2);
        overflow: hidden;
        cursor: pointer;
      }
      .node-row.group {
        padding-right: 8px;
      }
      .node-icon {
        flex: none;
        --mdc-icon-size: 24px;
        color: var(--secondary-text-color);
      }
      .node-icon.on {
        color: var(--ef-home);
      }
      .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .node-name,
      .node-sub {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .node-name {
        font-weight: 500;
      }
      .node-sub {
        font-size: 0.85em;
        color: var(--secondary-text-color);
      }
      .node-power {
        flex: none;
        font-weight: 600;
      }
      .node-row.idle .node-power {
        font-weight: 400;
        color: var(--secondary-text-color);
      }
      .chevron {
        flex: none;
        color: var(--secondary-text-color);
      }
      .share {
        position: absolute;
        left: 0;
        bottom: 0;
        height: 3px;
        background: var(--ef-home);
        transition: width 0.6s ease;
      }

      /* A group opened in the card. */
      .detail-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 4px;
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
      .group-power {
        flex: none;
        font-weight: 600;
      }

      /* On pages: smaller circles, so the flow shares a page with consumers. */
      :host([paged]) .title {
        margin-bottom: 4px;
      }
      :host([paged]) .circle {
        --size: 40px;
        --mdc-icon-size: 22px;
      }
      :host([paged]) .home .circle {
        --size: 48px;
        --mdc-icon-size: 26px;
      }
      :host([paged]) .line.h {
        margin-top: calc(24px - 3px);
      }
      :host([paged]) .line.v {
        height: 12px;
        margin: 2px 0;
      }
      /* The icons say what they are; the battery's value goes beside it. */
      :host([paged]) .point-label {
        display: none;
      }
      :host([paged]) .point.battery {
        flex-direction: row;
        gap: 6px;
      }
      :host([paged]) .point.battery .point-value {
        position: absolute;
        margin-left: 46px;
      }
      :host([paged]) .point.battery {
        position: relative;
        width: 40px;
        justify-self: center;
      }
      :host([paged]) .section-title {
        margin: 6px 0 6px;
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
      }
      .row .side {
        flex: 0 1000 auto;
        min-width: 0;
        text-align: right;
      }
      .icon {
        flex: none;
        --mdc-icon-size: 26px;
        color: var(--ef-home);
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
        font-weight: 700;
      }
      .tile .small-power {
        margin-top: auto;
        font-size: 1.1em;
      }
      .missing {
        padding: 16px;
        color: var(--secondary-text-color);
      }
    `,
    rowSizeStyles,
    css`
      :host([row-size]) .row .side {
        display: none;
      }
      :host([row-size="xs"]) .row .small-name {
        display: none;
      }
    `,
  ];
}
