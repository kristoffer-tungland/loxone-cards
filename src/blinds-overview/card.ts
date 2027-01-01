import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { BL_CARD_TAG } from "../blinds/card";
import { GT_CARD_TAG } from "../gate/card";
import { isGate } from "../gate/model";
import { blindBadge, blindIconStyles, renderBlindIcon, type BlindBadge } from "../blinds/icon";
import {
  SHADE_ICON,
  STOP_ICON,
  SUN_ICON,
  blindStatus,
  directionLabels,
  slatsLevel,
  type Direction,
  type ExtraButton,
} from "../blinds/model";
import { domainOf, formatState, moveCall, type ServiceCall } from "../control/model";
import { fitDetail } from "../fit-detail";
import type { ActivityLog } from "../activity-log/log";
import { dialogPageChanged, type DialogPage, type PagedCard } from "../dialog/dialog";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { GridSnapper } from "../grid";
import { localize, type StringKey } from "../localize";
import { composeName, type NameConfig } from "../name";
import { Pager, pagerStyles } from "../pager";
import { iconStyles } from "../icon-size";
import { narrowTileStyles, tileTextStyles } from "../tile-text";
import { RowSize, rowSizeStyles } from "../row-size";
import type { HomeAssistant, LovelaceCardConfig } from "../types";
import {
  allFull,
  allShade,
  allStop,
  allSun,
  buildBlinds,
  findBlinds,
  findCoverGroups,
  openStatus,
  type BlindMember,
  type BlindsView,
} from "./model";

export const BO_CARD_TAG = "loxone-blinds-overview-card";
export const BO_EDITOR_TAG = "loxone-blinds-overview-card-editor";

/** What the extra button can do for all blinds at once. */
export const EXTRAS = ["shade", "sun", "stop", "none"] as const satisfies readonly ExtraButton[];

export interface BlindsOverviewCardConfig extends LovelaceCardConfig {
  /** A cover group. */
  entity?: string;
  /** Covers to show when there is no group. */
  entities?: string[];
  /** A string or composed parts, like the built-in cards (default: the group's name). */
  name?: NameConfig;
  layout?: "full" | "tile" | "row";
  /** Full layout: down and up on every row, in place of the chevron. */
  controls?: boolean;
  /** The third button of a tile or row (default: shade). */
  extra_button?: (typeof EXTRAS)[number];
  /** Full layout: the button for the activity log in an opened blind (default). */
  activity_log?: boolean;
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
}

type EmbeddedCard = HTMLElement &
  PagedCard & {
    hass?: HomeAssistant;
    back?: () => void;
    log?: ActivityLog;
    about?: Omit<DialogPage, "back">;
    setConfig(config: LovelaceCardConfig): void;
  };

export class LoxoneBlindsOverviewCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _detail: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view). */
  layout?: string;
  private _config?: BlindsOverviewCardConfig;
  /** The blind's own card, while its page is open. */
  private _detail: EmbeddedCard | null = null;
  private _grid = new GridSnapper(this);
  private _full = new FullCard(this);
  private _pager = new Pager(this, {
    card: "ha-card.full",
    body: ".full-body:not(.detail)",
    items: ".member",
    pinned: [".count", ".title", ".all-buttons"],
  });
  private _detailSize = new ResizeObserver(() => fitDetail(this, this._detail));

  constructor() {
    super();
    new RowSize(this);
  }

  static getConfigElement(): HTMLElement {
    return document.createElement(BO_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): BlindsOverviewCardConfig {
    const [entity] = findCoverGroups(hass);
    return { type: `custom:${BO_CARD_TAG}`, ...(entity ? { entity } : { entities: findBlinds(hass) }) };
  }

  setConfig(config: BlindsOverviewCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && domainOf(String(config.entity)) !== "cover") throw new Error("'entity' must be a cover group");
    if (config.entities !== undefined && !Array.isArray(config.entities)) {
      throw new Error("'entities' must be a list of covers");
    }
    if (config.extra_button && !EXTRAS.includes(config.extra_button)) {
      throw new Error(`'extra_button' must be one of ${EXTRAS.join(", ")}`);
    }
    this._detail = null;
    this._config = { layout: "full", ...config };
  }

  getCardSize(): number {
    if (this._config?.layout === "row") return 1;
    if (this._config?.layout === "tile") return 2;
    return 3 + (this._view()?.members.length ?? 0);
  }

  getGridOptions() {
    if (this._config?.layout === "row") return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
    if (this._config?.layout === "tile") return { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
    return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
  }

  connectedCallback(): void {
    super.connectedCallback();
    this._detailSize.observe(this);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._grid.disconnect();
    this._detailSize.disconnect();
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has("hass") && this._detail) this._detail.hass = this.hass;
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!changed.has("hass") || changed.size > 1 || this._detail || this._full.active) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    if (old.services !== this.hass.services || old.formatEntityState !== this.hass.formatEntityState) return true;
    const view = this._view();
    if (!view) return true;
    const ids = view.members.map((member) => member.entityId);
    if (this._config?.entity) ids.push(this._config.entity);
    return ids.some((id) => old.states[id] !== this.hass!.states[id]);
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has("_detail")) {
      this.removeAttribute("fixed-height");
      fitDetail(this, this._detail);
    }
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    this._grid.update(
      this.renderRoot.querySelector<HTMLElement>("ha-card.full"),
      this.renderRoot.querySelector<HTMLElement>(".full-body"),
    );
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _view(): BlindsView | undefined {
    return this.hass && this._config ? buildBlinds(this.hass, this._config) : undefined;
  }

  private _call(call: ServiceCall | null): void {
    if (call) void this.hass?.callService?.(call.domain, call.service, call.data);
  }

  private _moreInfo(entityId: string): void {
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  /** A tap on a small layout: the full card, or Home Assistant's dialog. */
  private _openFull(entityId: string, name: string): void {
    if (this._config!.opens === "more-info") this._moreInfo(entityId);
    else this._full.open(this._config!, entityId, name);
  }

  /** An opened room fills the dialog around the card, which then has its name and buttons. */
  dialogPage(): DialogPage | undefined {
    const detail = this._detail;
    return detail ? (detail.dialogPage?.() ?? { ...detail.about, back: () => this._show(null) }) : undefined;
  }

  private _show(detail: EmbeddedCard | null, about?: Omit<DialogPage, "back">): void {
    if (detail) {
      detail.about = { log: detail.log, ...about };
      detail.toggleAttribute("in-dialog", this.hasAttribute("in-dialog"));
    }
    this._detail = detail;
    dialogPageChanged(this);
  }

  /** The blind's own page inside this card. */
  private _open(member: BlindMember): void {
    // A cover group can have a garage door in it.
    const tag = isGate(member.stateObj) ? GT_CARD_TAG : BL_CARD_TAG;
    const card = document.createElement(tag) as EmbeddedCard;
    card.setConfig({ type: `custom:${tag}`, entity: member.entityId, layout: "full", name: member.name, ...(this._config!.activity_log === false ? { activity_log: false } : {}) });
    card.back = () => this._show(null);
    card.hass = this.hass;
    this._show(card, { title: member.name, entity: member.entityId });
  }

  // --- Render ------------------------------------------------------------------------

  private _openText(view: BlindsView): string {
    const status = openStatus(view);
    return status ? this._t(status.key, { count: status.count, total: status.total }) : this._t("lo_unavailable");
  }

  /** The line over the list: the automation, as in the app, or how many are open. */
  private _count(view: BlindsView): string {
    const { count, on } = view.sun;
    if (!count) return this._openText(view);
    if (!on) return this._t("bo_sun_none");
    return on === count ? this._t("bo_sun_all") : this._t("bo_sun_some", { count: on });
  }

  private _status({ view, stateObj }: BlindMember): string {
    const status = blindStatus(view);
    if (!status) return formatState(this.hass!, stateObj);
    const text = this._t(status.key, { value: status.value });
    return slatsLevel(view) ? `${text}, ${this._t("bl_slats_level")}` : text;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const view = this._view();
    if (!view) return html`<ha-card><div class="missing">${this._t("bo_missing")}</div></ha-card>`;
    const { entity, layout } = this._config;
    const name = composeName(this.hass, entity ?? "", this._config.name, () =>
      String((entity && this.hass!.states[entity]?.attributes.friendly_name) || this._t("bo_title")),
    );
    if (layout === "tile" || layout === "row") return this._renderSmall(view, name, layout);
    return html`<ha-card
      class="full"
      @pointerdown=${this._pager.pointerdown}
      @pointerup=${this._pager.pointerup}
      @click=${this._pager.click}
    >
      <div class="full-body ${this._detail ? "detail" : ""}">${this._detail ?? this._renderOverview(view, name)}</div>
      ${this._pager.template()}
    </ha-card>`;
  }

  private _renderOverview(view: BlindsView, name: string) {
    const allOn = view.sun.count > 0 && view.sun.on === view.sun.count;
    return html`
      <div class="title">${name}</div>
      <div class="all-buttons">
        ${this._square("mdi:chevron-down", this._t("bo_all_down"), view.available, () => this._call(allFull(view, "close")))}
        ${this._square("mdi:chevron-up", this._t("bo_all_up"), view.available, () => this._call(allFull(view, "open")))}
        ${view.sun.count
          ? this._square(
              SUN_ICON,
              this._t(allOn ? "bo_sun_off" : "bo_sun_on"),
              view.available,
              () => this._call(allSun(view)),
              allOn ? "active" : "",
            )
          : nothing}
        ${this._shadeOrStop(view)}
      </div>
      <div class="count">${this._count(view)}</div>
      <div class="list">${view.members.map((member) => this._renderMember(member))}</div>
    `;
  }

  /** As in the app: shade, and stop in its place while a blind moves. */
  private _shadeOrStop(view: BlindsView) {
    if (view.moving && view.canStop) {
      return html`<button
        class="square stop"
        @click=${(ev: Event) => {
          ev.stopPropagation();
          this._call(allStop(view));
        }}
      >
        ${this._t("bl_stop")}
      </button>`;
    }
    return view.canShade
      ? this._square(SHADE_ICON, this._t("bo_all_shade"), view.available, () => this._call(allShade(view)))
      : nothing;
  }

  private _renderMember(member: BlindMember) {
    const { view, stateObj } = member;
    const labels = directionLabels(view.kind);
    const move = (direction: Direction) =>
      this._square(
        direction === "open" ? "mdi:chevron-up" : "mdi:chevron-down",
        `${this._t(view.moving && view.canStop ? "bl_stop" : labels[direction].full)}: ${member.name}`,
        view.available,
        () => this._call(moveCall(stateObj, direction === "open" ? "up" : "down")),
      );
    return html`<div class="member ${view.available ? "" : "unavailable"}" @click=${() => this._open(member)}>
      ${renderBlindIcon(view, blindBadge(view), stateObj, this.hass)}
      <div class="text">
        <span class="member-name">${member.name}</span>
        <span class="small">${this._status(member)}</span>
      </div>
      ${view.locked !== null
        ? html`<ha-icon class="mark" icon="mdi:lock" title=${this._t("bl_locked")}></ha-icon>`
        : nothing}
      ${this._config!.controls
        ? html`<div class="controls">${move("close")}${move("open")}</div>`
        : this._square("mdi:chevron-right", `${this._t("lc_more")}: ${member.name}`, true, () => this._open(member))}
    </div>`;
  }

  private _renderSmall(view: BlindsView, name: string, layout: "tile" | "row") {
    const { entity } = this._config!;
    const badge: BlindBadge = view.moving ?? (view.sun.on ? "auto" : null);
    const icon = renderBlindIcon(
      { kind: "shutter", position: view.position },
      badge,
      entity ? this.hass!.states[entity] : undefined,
      this.hass,
    );
    const stops = view.moving !== null && view.canStop;
    const move = (direction: Direction) =>
      this._square(
        direction === "open" ? "mdi:chevron-up" : "mdi:chevron-down",
        this._t(stops ? "bl_stop" : direction === "open" ? "bo_all_up" : "bo_all_down"),
        view.available,
        () => this._call(stops ? allStop(view) : allFull(view, direction)),
      );
    const controls = html`<div class="controls">${move("close")}${move("open")}${this._renderExtra(view)}</div>`;
    const more = () => this._openFull(entity ?? view.members[0].entityId, name);
    const status = html`<span class="main">${this._openText(view)}</span>`;
    return html`<ha-card
      class=${layout}
      tabindex="0"
      @click=${more}
      @keydown=${(ev: KeyboardEvent) => {
        if (ev.target !== ev.currentTarget || (ev.key !== "Enter" && ev.key !== " ")) return;
        ev.preventDefault();
        more();
      }}
    >
      ${layout === "tile"
        ? html`<div class="head">${icon}<span class="small">${name}</span></div>
            ${status}${controls}`
        : html`${icon}
            <div class="text"><span class="small">${name}</span>${status}</div>
            ${controls}`}
    </ha-card>${this._full.template()}`;
  }

  private _renderExtra(view: BlindsView) {
    switch (this._config!.extra_button ?? "shade") {
      case "shade":
        return view.canShade
          ? this._square(SHADE_ICON, this._t("bo_all_shade"), view.available, () => this._call(allShade(view)))
          : nothing;
      case "sun": {
        if (!view.sun.count) return nothing;
        const allOn = view.sun.on === view.sun.count;
        return this._square(
          SUN_ICON,
          this._t(allOn ? "bo_sun_off" : "bo_sun_on"),
          view.available,
          () => this._call(allSun(view)),
          allOn ? "active" : "",
        );
      }
      case "stop":
        return view.canStop
          ? this._square(STOP_ICON, this._t("bl_stop"), view.moving !== null, () => this._call(allStop(view)))
          : nothing;
      default:
        return nothing;
    }
  }

  private _square(icon: string, label: string, enabled: boolean, press: () => void, cls = "") {
    return html`<button
      class="square ${cls}"
      aria-label=${label}
      title=${label}
      ?disabled=${!enabled}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        press();
      }}
    >
      ${icon === SUN_ICON ? html`<span class="letter">A</span>` : html`<ha-icon .icon=${icon}></ha-icon>`}
    </button>`;
  }

  static styles = [
    pagerStyles,
    fullCardStyles,
    blindIconStyles,
    css`
      :host {
        display: block;
        height: 100%;
        --lx-green: #69c350;
        --lx-surface-2: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
        --lx-control: 40px;
        --lx-control-bg: rgba(0, 0, 0, 0.3);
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
      .square:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .small,
      .main,
      .member-name {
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
        flex: none;
        font-weight: 700;
      }
      .member-name {
        font-weight: 500;
      }
      .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .icon {
        color: var(--secondary-text-color);
      }
      .icon.on {
        color: var(--lx-green);
      }
      .mark {
        flex: none;
        --mdc-icon-size: 16px;
        color: var(--error-color);
      }
      .square {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 0;
        width: var(--lx-control);
        height: var(--lx-control);
        border-radius: 10px;
        background: var(--lx-control-bg);
        color: var(--primary-text-color);
        cursor: pointer;
        --mdc-icon-size: 22px;
      }
      .square:active:not(:disabled) {
        background: color-mix(in srgb, var(--lx-green) 35%, transparent);
      }
      .square.active {
        color: var(--lx-green);
        background: color-mix(in srgb, var(--lx-green) 20%, transparent);
      }
      .square:disabled {
        opacity: 0.4;
        cursor: default;
      }
      .controls {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }

      /* Full: the overview page, as the light overview. */
      .full {
        padding: 16px;
      }
      .title {
        text-align: center;
        color: var(--secondary-text-color);
        margin-bottom: 12px;
      }
      /* In a dialog, which has the name and the log button. */
      :host([in-dialog]) .title {
        display: none;
      }
      .all-buttons {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: 1fr;
        gap: 6px;
      }
      .all-buttons .square {
        width: auto;
        height: 44px;
        background: var(--lx-surface-2);
      }
      .all-buttons .square.active {
        background: color-mix(in srgb, var(--lx-green) 20%, transparent);
      }
      .stop {
        font-size: 0.9em;
        font-weight: 600;
        text-transform: uppercase;
      }
      .count {
        font-weight: 600;
        margin: 16px 0 10px;
      }
      :host([paged]) .all-buttons {
        margin-bottom: 8px;
      }
      :host([paged]) .count {
        margin-top: 10px;
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .member {
        display: flex;
        align-items: center;
        gap: 12px;
        height: 56px;
        box-sizing: border-box;
        padding: 0 8px 0 14px;
        border-radius: 10px;
        background: var(--lx-surface-2);
        cursor: pointer;
      }
      .member.unavailable {
        opacity: 0.5;
      }
      /* The blind's own card without a frame; its header has the back button. */
      .full:has(.detail) {
        padding: 0;
      }
      .detail {
        --ha-card-background: none;
        --ha-card-border-width: 0;
        --ha-card-box-shadow: none;
      }
      .detail > * {
        height: auto;
      }

      .tile,
      .row {
        display: flex;
        cursor: pointer;
      }
      .tile {
        flex-direction: column;
        gap: 2px;
        padding: 10px 12px;
        --lx-control: 36px;
      }
      .head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
      }
      .tile .controls {
        margin-top: auto;
      }
      .tile .square {
        flex: 1;
      }
      .row {
        align-items: center;
        gap: 12px;
        padding: 0 8px 0 14px;
      }
      .missing {
        padding: 16px;
        color: var(--secondary-text-color);
      }
    `,
    rowSizeStyles,
    iconStyles,
    tileTextStyles,
    css`
      :host([row-size="xs"]) .row .small {
        display: none;
      }
    `,
    narrowTileStyles,
    noTapZoom,
  ];
}
