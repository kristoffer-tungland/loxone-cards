/**
 * What the cards of a single Loxone block have in common: the full card with
 * its picture, status, content and pages, and the tile and the row, which open
 * it. A card says what its block shows; the frame is the same for all.
 */

import { LitElement, css, html, nothing, type CSSResultGroup, type PropertyDeclarations, type PropertyValues, type TemplateResult } from "lit";

import { ActivityLog, activityLogStyles } from "../activity-log/log";
import { domainOf, isAvailable, type ServiceCall } from "../control/model";
import { dialogPageChanged, type DialogPage, type PagedCard } from "../dialog/dialog";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { GridSnapper } from "../grid";
import { iconStyles } from "../icon-size";
import { localize, type StringKey } from "../localize";
import { entityIcon } from "../loxone-icon";
import { composeName, type NameConfig } from "../name";
import { noTapZoom } from "../no-tap-zoom";
import { renderSwitch, switchStyles } from "../light-controller/switch";
import { ControlNotes, notesStyles } from "../notes/notes";
import { Pager, pagerStyles } from "../pager";
import { RowSize, rowSizeStyles } from "../row-size";
import { narrowTileStyles, tileTextStyles } from "../tile-text";
import type { HassEntityState, HomeAssistant, LovelaceCardConfig } from "../types";

export interface BlockCardConfig extends LovelaceCardConfig {
  entity?: string;
  /** A string or composed parts, like the built-in cards (default: the entity's name). */
  name?: NameConfig;
  layout?: "full" | "tile" | "row";
  /** Full layout: the buttons and settings (default). */
  controls?: boolean;
  /** Full layout: the button for the control's activity log (default; needs PyLoxone 0.15.0). */
  activity_log?: boolean;
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
}

/** The colour of the icon; none is grey. */
export type Tone = "on" | "warn" | "alarm" | "";

export interface BlockSummary {
  /** A Material Design icon, used unless the entity has one of its own. */
  icon: string;
  tone: Tone;
  status: string;
  /** Tile: the status in few letters, where the icon and name say the rest. */
  short?: string;
  /** Full layout: a second, quieter line. */
  detail?: string;
}

export abstract class BlockCard<Config extends BlockCardConfig = BlockCardConfig> extends LitElement implements PagedCard {
  static properties: PropertyDeclarations = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _page: { state: true },
    _error: { state: true },
    _busy: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view). */
  layout?: string;
  protected _config?: Config;
  /** The page behind the first one, if any. */
  protected _page: string | null = null;
  /** Why the last change was not stored. */
  protected _error: StringKey | null = null;
  /** A change is on its way. */
  protected _busy = false;

  /** The domain of the card's entity (empty for any), and the text without one. */
  protected abstract readonly domain: string;
  protected abstract readonly missing: StringKey;

  readonly log = new ActivityLog(this, () => (this._config?.activity_log === false ? undefined : this._config?.entity));
  private _notes = new ControlNotes(this, () => (this._config?.layout === "full" ? this._config.entity : undefined));
  private _grid = new GridSnapper(this);
  private _full = new FullCard(this);
  private _pager = new Pager(this, {
    card: "ha-card.full",
    body: ".full-body",
    items: ".banner, .button, .buttons, .panel, .line, .item, .heading, .hint, .control-note",
    pinned: [".detail", ".main"],
    heading: ".heading",
  });

  constructor() {
    super();
    new RowSize(this);
  }

  setConfig(config: Config): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && this.domain && domainOf(String(config.entity)) !== this.domain) {
      throw new Error(`'entity' must be a ${this.domain} entity`);
    }
    this._page = null;
    this._error = null;
    this._config = { layout: "full", ...config };
  }

  getCardSize(): number {
    return { full: 6, tile: 2, row: 1 }[this._config?.layout ?? "full"] ?? 6;
  }

  getGridOptions() {
    switch (this._config?.layout) {
      case "row":
        return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
      case "tile":
        return { columns: 6, rows: 2, min_columns: 3, min_rows: 1 };
      default:
        return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
    }
  }

  // --- What a card fills in ----------------------------------------------------------

  protected abstract summary(stateObj: HassEntityState): BlockSummary;
  /** The card's name when none is configured, from that of the entity. */
  protected defaultName(name: string): string {
    return name;
  }
  /** Full layout: what is under the status. */
  protected abstract content(stateObj: HassEntityState): unknown;
  /** Full layout: the drawing over the status; none for a card whose list says it all. */
  protected picture(stateObj: HassEntityState, summary: BlockSummary): unknown {
    return html`<span class="picture round">${this._icon(stateObj, summary)}</span>`;
  }
  /** Other entities the card shows. */
  protected related(_stateObj: HassEntityState): string[] {
    return [];
  }
  /** A page of its own, opened with `_open`. */
  protected page(_page: string, _stateObj: HassEntityState): { title: string; body: unknown } | undefined {
    return undefined;
  }

  // --- For the cards -----------------------------------------------------------------

  protected _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  protected get _controls(): boolean {
    return this._config!.controls !== false;
  }

  /** Whether PyLoxone has the action. */
  protected _has(action: string): boolean {
    return Boolean(this.hass?.services?.loxone?.[action]);
  }

  protected _call(call: ServiceCall): void {
    void this.hass?.callService?.(call.domain, call.service, call.data);
  }

  /** For an action that answers once the Miniserver has stored it: true when it did. */
  protected async _store(call: ServiceCall, failed: StringKey): Promise<boolean> {
    if (this._busy) return false;
    this._busy = true;
    this._error = null;
    try {
      // The card shows the error itself.
      await this.hass?.callService?.(call.domain, call.service, call.data, undefined, false);
      return true;
    } catch {
      this._error = failed;
      return false;
    } finally {
      this._busy = false;
    }
  }

  protected _open(page: string | null): void {
    this._page = page;
    this._error = null;
    this._pager.show(page ?? "");
    dialogPageChanged(this);
  }

  protected _moreInfo(entityId = this._config!.entity): void {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  /** The dialog of another entity that the card shows. */
  protected _openEntity(entityId: string | undefined, name?: string): void {
    this._full.openEntity(entityId, name);
  }

  protected _errorLine() {
    return this._error ? html`<div class="hint error" role="alert">${this._t(this._error)}</div>` : nothing;
  }

  /** A wide button, as in the app. */
  protected _button(label: string, press: () => void, cls = "") {
    return html`<button class="button ${cls}" ?disabled=${this._busy} @click=${press}><span class="caption">${label}</span></button>`;
  }

  /** A row with a value; a button when it does something. */
  protected _line(label: string, value: unknown, press?: () => void, expanded?: boolean) {
    const row = html`<span>${label}</span><span class="value">${value}</span>`;
    return press
      ? html`<button class="line" aria-expanded=${expanded === undefined ? nothing : expanded ? "true" : "false"} @click=${press}>${row}</button>`
      : html`<div class="line">${row}</div>`;
  }

  protected _switch(on: boolean, label: string, press: () => void) {
    return renderSwitch(on, !this._busy, label, press);
  }

  protected _chip(label: string, on: boolean, press: () => void) {
    return html`<button class="chip ${on ? "current" : ""}" aria-pressed=${on ? "true" : "false"} ?disabled=${this._busy} @click=${press}>${label}</button>`;
  }

  /** − value + */
  protected _stepper(label: string, value: string, step: (direction: 1 | -1) => void) {
    const button = (direction: 1 | -1) => html`<button
      class="square"
      ?disabled=${this._busy}
      aria-label="${label} ${direction > 0 ? "+" : "−"}"
      @click=${() => step(direction)}
    >
      <ha-icon icon=${direction > 0 ? "mdi:plus" : "mdi:minus"}></ha-icon>
    </button>`;
    return html`<div class="line stepper">
      <span>${label}</span><span class="steps">${button(-1)}<span class="value">${value}</span>${button(1)}</span>
    </div>`;
  }

  // --- Home Assistant ----------------------------------------------------------------

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._grid.disconnect();
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || !changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    if (old.formatEntityState !== this.hass.formatEntityState || old.services !== this.hass.services) return true;
    const stateObj = this._stateObj;
    if (!stateObj) return true;
    return [stateObj.entity_id, ...this.related(stateObj)].some((item) => old.states[item] !== this.hass!.states[item]);
  }

  protected updated(_changed: PropertyValues): void {
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    this._grid.update(
      this.renderRoot.querySelector<HTMLElement>("ha-card.full"),
      this.renderRoot.querySelector<HTMLElement>(".full-body"),
    );
  }

  dialogPage(): DialogPage | undefined {
    const stateObj = this._stateObj;
    const page = this._page && stateObj ? this.page(this._page, stateObj) : undefined;
    return page ? { title: page.title, back: () => this._open(null) } : undefined;
  }

  /** What the card is about: its entity, or a stand-in for a card of several. */
  protected get _stateObj(): HassEntityState | undefined {
    const id = this._config?.entity;
    return id ? this.hass?.states[id] : undefined;
  }

  /** A tap on a small layout: the full card, or Home Assistant's dialog. */
  private _openFull(name: string): void {
    if (this._config!.opens === "more-info" && this._config!.entity) this._moreInfo();
    else this._full.open(this._config!, this._config!.entity, name);
  }

  protected render(): unknown {
    if (!this.hass || !this._config) return nothing;
    const { entity, layout } = this._config;
    const stateObj = this._stateObj;
    if (!stateObj) {
      return html`<ha-card
        ><div class="missing">${entity ? `${this._t("cc_missing")}: ${entity}` : this._t(this.missing)}</div></ha-card
      >`;
    }
    const name = composeName(this.hass, entity ?? "", this._config.name, () =>
      this.defaultName(String(stateObj.attributes.friendly_name ?? entity ?? "")),
    );
    const available = isAvailable(stateObj);
    const summary: BlockSummary = available
      ? this.summary(stateObj)
      : { ...this.summary(stateObj), tone: "", status: this._t("lo_unavailable"), detail: undefined };
    return layout === "tile" || layout === "row"
      ? this._renderSmall(stateObj, summary, name, layout, available)
      : this._renderFull(stateObj, summary, name, available);
  }

  protected _icon(stateObj: HassEntityState, { icon, tone }: BlockSummary): TemplateResult {
    const cls = `icon ${tone}`;
    return entityIcon(this.hass, stateObj, cls, html`<ha-icon class=${cls} .icon=${icon}></ha-icon>`);
  }

  private _renderFull(stateObj: HassEntityState, summary: BlockSummary, name: string, available: boolean) {
    const page = available && this._page ? this.page(this._page, stateObj) : undefined;
    return html`
      <ha-card
        class="full ${available ? "" : "unavailable"}"
        @pointerdown=${this._pager.pointerdown}
        @pointerup=${this._pager.pointerup}
        @click=${this._pager.click}
      >
        <div class="full-body">
          ${page
            ? html`<div class="top">
                  <button class="back" aria-label=${this._t("lc_back")} @click=${() => this._open(null)}>
                    <ha-icon icon="mdi:chevron-left"></ha-icon>
                  </button>
                  <span class="header">${page.title}</span>
                </div>
                <div class="list on-page">${page.body}</div>`
            : html`<div class="top">
                  <button class="header" @click=${() => this._moreInfo()}>${name}</button>
                  ${this.log.button(name)}
                </div>
                ${this.picture(stateObj, summary)}
                <div class="main ${summary.tone === "alarm" ? "alarm" : ""}" role="status">${summary.status}</div>
                ${summary.detail ? html`<div class="detail">${summary.detail}</div>` : nothing}
                <div class="list">${available ? this.content(stateObj) : nothing}</div>
                ${this._notes.template()}`}
        </div>
        ${this._pager.template()}
      </ha-card>
      ${this.log.template()} ${this._full.template()}
    `;
  }

  private _renderSmall(stateObj: HassEntityState, summary: BlockSummary, name: string, layout: "tile" | "row", available: boolean) {
    const icon = this._icon(stateObj, summary);
    const text = html`<span class="small">${name}</span
      ><span class="main ${summary.tone === "alarm" ? "alarm" : ""}">${(layout === "tile" && summary.short) || summary.status}</span>`;
    return html`
      <ha-card
        class="${layout} ${available ? "" : "unavailable"}"
        tabindex="0"
        @click=${() => this._openFull(name)}
        @keydown=${(ev: KeyboardEvent) => {
          if (ev.target !== ev.currentTarget || (ev.key !== "Enter" && ev.key !== " ")) return;
          ev.preventDefault();
          this._openFull(name);
        }}
      >
        ${layout === "tile"
          ? html`<div class="head">${icon}</div>
              <div class="tile-text">${text}</div>`
          : html`${icon}
              <div class="text">${text}</div>`}
      </ha-card>
      ${this._full.template()}
    `;
  }

  static styles: CSSResultGroup = [
    css`
      :host {
        display: block;
        height: 100%;
        --lx-green: #69c350;
        --lx-accent: var(--lx-green);
        --lx-control: 40px;
        /* The pill of the switch. */
        --lx-light: var(--lx-accent);
        --lx-critical: var(--error-color, #db4437);
        --lx-warning: var(--warning-color, #ffa600);
        --lx-control-bg: rgba(0, 0, 0, 0.3);
        --lx-surface: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
      }
      :host([light-theme]) {
        --lx-control-bg: rgba(0, 0, 0, 0.08);
      }
      ha-card {
        box-sizing: border-box;
        height: 100%;
        overflow: hidden;
      }
      ha-card:focus-visible,
      button:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .unavailable .icon,
      .unavailable .main {
        opacity: 0.5;
      }
      .small,
      .main,
      .header {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
        max-width: 100%;
      }
      .small {
        font-size: 0.85em;
        color: var(--secondary-text-color);
      }
      .main {
        font-weight: 700;
        color: var(--primary-text-color);
      }
      .icon {
        color: var(--secondary-text-color);
      }
      .icon.on {
        color: var(--lx-accent);
      }
      .icon.warn {
        color: var(--lx-warning);
      }
      .icon.alarm,
      .main.alarm {
        color: var(--lx-critical);
      }

      .full {
        container-type: inline-size;
        padding: 12px 16px 14px;
      }
      .full-body {
        display: flow-root;
      }
      button {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      button:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .top {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .header {
        flex: 1;
        min-height: 36px;
        line-height: 36px;
        font-size: 1.15em;
      }
      .back {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: var(--lx-control-bg);
      }
      .full .main {
        margin: 12px 0 14px;
        text-align: center;
        white-space: normal;
        font-size: 1.15em;
      }
      .detail {
        margin: -10px 0 14px;
        text-align: center;
        color: var(--secondary-text-color);
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .list.on-page {
        margin-top: 8px;
      }
      .heading {
        margin-top: 6px;
        font-size: 0.9em;
        font-weight: 600;
        color: var(--secondary-text-color);
      }
      .hint {
        font-size: 0.85em;
        line-height: 1.35;
        color: var(--secondary-text-color);
      }
      .hint.error {
        color: var(--lx-critical);
      }
      .buttons {
        display: grid;
        grid-auto-columns: minmax(0, 1fr);
        grid-auto-flow: column;
        gap: 8px;
      }
      .button {
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 0;
        min-height: 48px;
        padding: 0 10px;
        border-radius: 10px;
        background: var(--lx-control-bg);
        color: var(--primary-text-color);
      }
      .button:active:not(:disabled) {
        background: color-mix(in srgb, var(--lx-accent) 30%, transparent);
      }
      .button.primary {
        background: var(--lx-green);
        color: #000;
      }
      .button.danger {
        background: color-mix(in srgb, var(--lx-critical) 25%, transparent);
      }
      /* Long words on two lines rather than cut off. */
      .caption {
        padding: 6px 0;
        font-weight: 600;
        line-height: 1.2;
        text-align: center;
        hyphens: auto;
        overflow-wrap: anywhere;
      }
      .line,
      .item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        min-height: 44px;
        padding: 4px 14px;
        border-radius: 10px;
        background: var(--lx-surface);
      }
      .line > :first-child {
        min-width: 0;
        overflow-wrap: break-word;
        hyphens: auto;
      }
      .value {
        color: var(--secondary-text-color);
        font-variant-numeric: tabular-nums;
        text-align: right;
      }
      .item {
        min-height: 52px;
      }
      .item .text {
        gap: 1px;
      }
      .item .title {
        font-weight: 600;
        overflow-wrap: anywhere;
      }
      .item.off .title {
        color: var(--secondary-text-color);
      }
      .panel {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 10px;
        background: var(--lx-surface);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .chip {
        flex: 1 1 auto;
        padding: 9px 8px;
        border-radius: 8px;
        background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
        text-align: center;
        font-size: 0.9em;
      }
      .chip.current {
        background: color-mix(in srgb, var(--lx-accent) 35%, transparent);
        font-weight: 600;
      }
      .steps {
        display: flex;
        align-items: center;
        gap: 4px;
        flex: none;
      }
      .steps .value {
        min-width: 58px;
        text-align: center;
        color: var(--primary-text-color);
      }
      .line.stepper {
        padding-right: 6px;
      }
      .square {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 40px;
        height: 40px;
        border-radius: 10px;
        background: var(--lx-control-bg);
        --mdc-icon-size: 20px;
      }
      .banner {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--lx-critical) 18%, transparent);
        font-size: 0.9em;
        --mdc-icon-size: 18px;
      }
      .banner ha-icon {
        flex: none;
        color: var(--lx-critical);
      }
      input,
      select {
        min-width: 0;
        max-width: 100%;
        box-sizing: border-box;
        min-height: 36px;
        padding: 6px 8px;
        border-radius: 8px;
        border: 1px solid var(--divider-color);
        background: var(--lx-control-bg);
        color: inherit;
        font: inherit;
        font-size: max(1em, 16px);
        color-scheme: dark;
      }
      :host([light-theme]) input,
      :host([light-theme]) select {
        color-scheme: light;
      }
      /* The dialog has the name, the log button and the way back. */
      :host([in-dialog]) .top {
        display: none;
      }
      :host([in-dialog]) .full .main {
        margin: 20px 0 24px;
      }
      :host([in-dialog]) .detail {
        margin-top: -18px;
      }
      :host([in-dialog]) .button {
        min-height: 56px;
      }
      :host([paged]) .full {
        padding: 8px 16px;
      }
      :host([paged]) .picture {
        display: none;
      }
      :host([paged]) .full .main {
        margin: 4px 0 8px;
      }
      :host([paged]) .detail {
        margin: -4px 0 8px;
      }

      .tile,
      .row {
        display: flex;
        cursor: pointer;
      }
      .tile {
        flex-direction: column;
        justify-content: space-between;
        gap: 2px;
        padding: 10px 12px;
      }
      .tile .main {
        flex: none;
      }
      .head {
        display: flex;
        min-height: var(--lx-icon);
        flex: none;
      }
      .row {
        align-items: center;
        gap: 12px;
        padding: 0 8px 0 14px;
      }
      .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .missing {
        padding: 16px;
        color: var(--secondary-text-color);
      }
    `,
    switchStyles,
    rowSizeStyles,
    iconStyles,
    tileTextStyles,
    css`
      /* The smallest row shows the name; the icon's colour tells the state. */
      :host([row-size="xs"]) .row .main {
        display: none;
      }
    `,
    pagerStyles,
    notesStyles,
    activityLogStyles,
    fullCardStyles,
    narrowTileStyles,
    css`
      /* No buttons, so the status has room for two lines in every narrow tile. */
      :host([tile-size="s"]) .tile .main {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        white-space: normal;
        font-size: 0.9em;
        line-height: 1.2;
      }
    `,
    noTapZoom,
  ];
}
