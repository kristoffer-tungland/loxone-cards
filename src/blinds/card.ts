import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { ActivityLog, activityLogStyles } from "../activity-log/log";
import { ControlNotes, notesStyles } from "../notes/notes";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { domainOf, formatState, isAvailable, moveCall, type ServiceCall } from "../control/model";
import { GridSnapper } from "../grid";
import { renderSlider, sliderStyles } from "../light-controller/slider";
import { renderSwitch, switchStyles } from "../light-controller/switch";
import { localize, type StringKey } from "../localize";
import { composeName, type NameConfig } from "../name";
import { Pager, pagerStyles } from "../pager";
import { iconStyles } from "../icon-size";
import { narrowTileStyles, tileTextStyles } from "../tile-text";
import { RowSize, rowSizeStyles } from "../row-size";
import type { HassEntityState, HomeAssistant, LovelaceCardConfig } from "../types";
import { drawingStyles, renderDrawing } from "./drawing";
import { HoldToMove } from "./hold";
import { blindBadge, blindIconStyles, renderBlindIcon } from "./icon";
import {
  EXTRA_BUTTONS,
  SUN_ICON,
  blindStatus,
  blindView,
  directionLabels,
  extraButton,
  favoritePosition,
  fullCall,
  positionCall,
  shadeCall,
  slatsCall,
  slatsLevel,
  stepCall,
  stopCall,
  sunCall,
  type BlindView,
  type Direction,
  type ExtraButton,
} from "./model";

export const BL_CARD_TAG = "loxone-blinds-card";
export const BL_EDITOR_TAG = "loxone-blinds-card-editor";

export interface BlindsCardConfig extends LovelaceCardConfig {
  entity?: string;
  /** A string or composed parts, like the built-in cards (default: the entity's name). */
  name?: NameConfig;
  layout?: "full" | "tile" | "row";
  /** The third button of a tile or row (default: shade). */
  extra_button?: ExtraButton;
  /** Where `extra_button: position` goes: percent as Loxone counts it (default: 50). */
  favorite_position?: number;
  /** Full layout: the button for the control's activity log (default; needs PyLoxone 0.15.0). */
  activity_log?: boolean;
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
}

type SliderName = "position" | "slats";
/** What was asked for, shown until the blind has had time to report back. */
interface Wanted {
  value: number;
  until: number;
}

const REPORT_MS = 4000;

export class LoxoneBlindsCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _drag: { state: true },
    _wanted: { state: true },
    _sun: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view). */
  layout?: string;
  private _config?: BlindsCardConfig;
  /** Set by the overview: the header gets a back button. */
  back?: () => void;
  /** The slider under the finger. */
  private _drag: { name: SliderName; value: number } | null = null;
  private _wanted: Partial<Record<SliderName, Wanted>> = {};
  /** The automation as just switched. */
  private _sun: boolean | null = null;
  private _sunTimer?: number;
  private _wantedTimer?: number;
  private _hold = new HoldToMove();
  readonly log = new ActivityLog(this, () => (this._config?.activity_log === false ? undefined : this._config?.entity));
  private _notes = new ControlNotes(this, () => (this._config?.layout === "full" ? this._config.entity : undefined));
  private _grid = new GridSnapper(this);
  private _full = new FullCard(this);
  private _pager = new Pager(this, {
    card: "ha-card.full",
    body: ".full-body",
    items: ".banner, .stage, .setting, .control-note",
    pinned: [".banner"],
  });

  constructor() {
    super();
    new RowSize(this);
  }

  static getConfigElement(): HTMLElement {
    return document.createElement(BL_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): BlindsCardConfig {
    const covers = Object.values(hass.states).filter((item) => domainOf(item.entity_id) === "cover");
    const entity =
      covers.find((item) => item.attributes.device_type === "Jalousie") ??
      covers.find((item) => ["blind", "shutter", "curtain", "awning"].includes(String(item.attributes.device_class)));
    return { type: `custom:${BL_CARD_TAG}`, ...(entity ? { entity: entity.entity_id } : {}) };
  }

  setConfig(config: BlindsCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && domainOf(String(config.entity)) !== "cover") {
      throw new Error("'entity' must be a cover entity");
    }
    if (config.extra_button && !EXTRA_BUTTONS.includes(config.extra_button)) {
      throw new Error(`'extra_button' must be one of ${EXTRA_BUTTONS.join(", ")}`);
    }
    // What is held or asked for belongs to the old entity.
    this._reset();
    this._config = { layout: "full", ...config };
  }

  getCardSize(): number {
    return { full: 5, tile: 2, row: 1 }[this._config?.layout ?? "full"] ?? 5;
  }

  getGridOptions() {
    switch (this._config?.layout) {
      case "row":
        return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
      case "tile":
        return { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
      default:
        return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
    }
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._reset();
  }

  private _reset(): void {
    this._hold.end();
    window.clearTimeout(this._sunTimer);
    window.clearTimeout(this._wantedTimer);
    this._drag = null;
    this._wanted = {};
    this._sun = null;
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || !changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    if (old.formatEntityState !== this.hass.formatEntityState || old.services !== this.hass.services) return true;
    const id = this._config?.entity;
    return !!id && old.states[id] !== this.hass.states[id];
  }

  protected updated(): void {
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    this._grid.update(
      this.renderRoot.querySelector<HTMLElement>("ha-card.full"),
      this.renderRoot.querySelector<HTMLElement>(".full-body"),
    );
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _call(call: ServiceCall | null): void {
    if (call) void this.hass?.callService?.(call.domain, call.service, call.data);
  }

  /** Another movement than the sliders asked for: they follow the blind again. */
  private _move(call: ServiceCall | null): void {
    this._wanted = {};
    this._call(call);
  }

  private _moreInfo = (ev?: Event): void => {
    ev?.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("hass-more-info", {
        detail: { entityId: this._config!.entity },
        bubbles: true,
        composed: true,
      }),
    );
  };

  /** A tap on a small layout: the full card, or Home Assistant's dialog. */
  private _openFull(name: string): void {
    if (this._config!.opens === "more-info") this._moreInfo();
    else this._full.open(this._config!, this._config!.entity, name);
  }

  // --- Sliders and the automation --------------------------------------------------

  private _setSlider(view: BlindView, name: SliderName, value: number): void {
    const id = this._config!.entity!;
    this._drag = null;
    this._wanted = { ...this._wanted, [name]: { value, until: Date.now() + REPORT_MS } };
    window.clearTimeout(this._wantedTimer);
    this._wantedTimer = window.setTimeout(() => this.requestUpdate(), REPORT_MS + 50);
    this._call(name === "slats" ? slatsCall(id, value) : positionCall(id, view.kind, value));
  }

  /** The slider stays where it was put while the blind is on its way. */
  private _sliderValue(view: BlindView, name: SliderName): number {
    if (this._drag?.name === name) return this._drag.value;
    const wanted = this._wanted[name];
    if (wanted && (view.moving || Date.now() < wanted.until)) return wanted.value;
    return view[name] ?? 0;
  }

  private _setSun(on: boolean): void {
    this._sun = on;
    window.clearTimeout(this._sunTimer);
    this._sunTimer = window.setTimeout(() => (this._sun = null), REPORT_MS);
    this._call(sunCall(this._config!.entity!, on));
  }

  // --- Render ------------------------------------------------------------------------

  private _status(stateObj: HassEntityState, view: BlindView): string {
    const status = blindStatus(view);
    if (!status) return formatState(this.hass!, stateObj);
    const text = this._t(status.key, { value: status.value });
    return slatsLevel(view) ? `${text}, ${this._t("bl_slats_level")}` : text;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const { entity, layout } = this._config;
    const stateObj = entity ? this.hass.states[entity] : undefined;
    if (!entity || !stateObj) {
      return html`<ha-card
        ><div class="missing">${entity ? `${this._t("cc_missing")}: ${entity}` : this._t("bl_missing")}</div></ha-card
      >`;
    }
    const view = blindView(this.hass, stateObj);
    if (view.sun && this._sun !== null) view.sun = { ...view.sun, on: this._sun };
    const name = composeName(this.hass, entity, this._config.name, () =>
      String(stateObj.attributes.friendly_name ?? entity),
    );
    return layout === "tile" || layout === "row"
      ? this._renderSmall(stateObj, view, name, layout)
      : this._renderFull(stateObj, view, name);
  }

  private _renderFull(stateObj: HassEntityState, view: BlindView, name: string) {
    const id = stateObj.entity_id;
    const labels = directionLabels(view.kind);
    const full = (direction: Direction) =>
      this._button(this._t(labels[direction].full), view.available, () => this._move(fullCall(id, direction)));
    // As in the app: up at the left; for a window close is there.
    const [left, right]: Direction[] = view.kind === "window" ? ["close", "open"] : ["open", "close"];
    // Stop takes the place of shade while the blind moves. A blind without shade always has it.
    const stop = view.canStop && (view.moving !== null || !view.canShade);
    return html`
      <ha-card
        class="full ${view.available ? "" : "unavailable"}"
        @pointerdown=${this._pager.pointerdown}
        @pointerup=${this._pager.pointerup}
        @click=${this._pager.click}
      >
        <div class="full-body">
          <div class="top">
            ${this.back
              ? html`<button class="back" aria-label=${this._t("lc_back")} @click=${this.back}>
                  <ha-icon icon="mdi:chevron-left"></ha-icon>
                </button>`
              : nothing}
            <button class="header" @click=${this._moreInfo}>
              <span class="small">${name}</span>
              <span class="main">${this._status(stateObj, view)}</span>
            </button>
            ${this.log.button(name)}
          </div>
          ${view.locked !== null
            ? html`<div class="banner">
                <ha-icon icon="mdi:lock"></ha-icon>
                <span>${view.locked ? this._t("bl_locked_by", { reason: view.locked }) : this._t("bl_locked")}</span>
              </div>`
            : nothing}
          <div class="stage">
            <button class="picture" aria-label=${name} @click=${this._moreInfo}>${renderDrawing(view)}</button>
            <div class="buttons">
              ${view.canStep ? html`${this._stepButton(view, left)}${this._stepButton(view, right)}` : nothing}
              ${full(left)}${full(right)}
              ${stop
                ? this._button(this._t("bl_stop"), view.available, () => this._move(stopCall(id)), "wide")
                : view.canShade
                  ? this._button(this._t("bl_shade"), view.available, () => this._move(shadeCall(id)), "wide")
                  : nothing}
            </div>
          </div>
          ${view.canSetPosition ? this._renderSetting(view, "position", this._positionLabel(view)) : nothing}
          ${view.canSetSlats ? this._renderSetting(view, "slats", this._t("bl_slats")) : nothing}
          ${view.sun
            ? html`<div class="setting sun ${view.sun.on ? "on" : ""}">
                <ha-icon icon="mdi:weather-sunny"></ha-icon>
                <div class="text">
                  <span class="label">${this._t("bl_sun")}</span>
                  <span class="small">${view.sun.text || this._t(view.sun.on ? "bl_sun_on" : "bl_sun_off")}</span>
                </div>
                ${renderSwitch(view.sun.on, view.available, this._t("bl_sun"), () => this._setSun(!view.sun!.on))}
              </div>`
            : nothing}
          ${this._notes.template()}
        </div>
        ${this._pager.template()}
      </ha-card>
      ${this.log.template()}
    `;
  }

  private _positionLabel(view: BlindView): string {
    return this._t(view.kind === "window" ? "bl_open" : view.kind === "awning" ? "bl_extended" : "bl_closed");
  }

  private _renderSetting(view: BlindView, name: SliderName, label: string) {
    const value = this._sliderValue(view, name);
    return html`<div class="setting">
      <span class="label">${label}</span>
      ${renderSlider({
        value,
        on: value > 0,
        available: view.available,
        label,
        drag: (next) => (this._drag = { name, value: next }),
        commit: (next) => this._setSlider(view, name, next),
      })}
      <span class="value">${value} %</span>
    </div>`;
  }

  private _renderSmall(stateObj: HassEntityState, view: BlindView, name: string, layout: "tile" | "row") {
    const status = this._status(stateObj, view);
    const icon = renderBlindIcon(view, blindBadge(view), stateObj, this.hass);
    // The reason of a lock is on the full card and in the dialog.
    const mark =
      view.locked !== null
        ? html`<ha-icon class="mark" icon="mdi:lock" title=${this._t("bl_locked")}></ha-icon>`
        : nothing;
    const extra = extraButton(
      stateObj.entity_id,
      view,
      this._config!.extra_button ?? "shade",
      favoritePosition(this._config!.favorite_position),
    );
    const labels = directionLabels(view.kind);
    // As on the control card: either one stops it while it moves.
    const square = (direction: Direction) =>
      this._square(
        direction === "open" ? "mdi:chevron-up" : "mdi:chevron-down",
        this._t(view.moving && view.canStop ? "bl_stop" : labels[direction].full),
        view.available,
        () => this._move(moveCall(stateObj, direction === "open" ? "up" : "down")),
      );
    const controls = html`<div class="controls">
      ${square("close")}${square("open")}${extra
        ? this._square(
            extra.icon,
            this._t(extra.label, { value: extra.value ?? "" }),
            extra.enabled,
            () => (this._config!.extra_button === "sun" ? this._setSun(!view.sun!.on) : this._move(extra.call)),
            extra.active,
          )
        : nothing}
    </div>`;
    return html`
      <ha-card
        class="${layout} ${isAvailable(stateObj) ? "" : "unavailable"}"
        tabindex="0"
        @click=${() => this._openFull(name)}
        @keydown=${(ev: KeyboardEvent) => {
          if (ev.target !== ev.currentTarget || (ev.key !== "Enter" && ev.key !== " ")) return;
          ev.preventDefault();
          this._openFull(name);
        }}
      >
        ${layout === "tile"
          ? html`<div class="head">${icon}<span class="corner">${mark}<span class="small">${name}</span></span></div>
              <span class="main">${status}</span>
              ${controls}`
          : html`${icon}
              <div class="text">
                <span class="small">${name}</span>
                <span class="main">${status}</span>
              </div>
              ${mark}${controls}`}
      </ha-card>
      ${this._full.template()}
    `;
  }

  /** A step per tap; held, the blind moves until the button is released. */
  private _stepButton(view: BlindView, direction: Direction) {
    const id = this._config!.entity!;
    const label = this._t(directionLabels(view.kind)[direction].step);
    return html`<button
      class="button step"
      aria-label=${label}
      title=${this._t("bl_hold")}
      ?disabled=${!view.available}
      @pointerdown=${(ev: PointerEvent) => {
        ev.stopPropagation();
        this._hold.down(ev, (action) => this._move(stepCall(id, direction, action)));
      }}
      @contextmenu=${(ev: Event) => ev.preventDefault()}
      @click=${(ev: MouseEvent) => {
        // The pointer has been dealt with; this is the keyboard.
        if (ev.detail === 0) this._move(stepCall(id, direction, "pulse"));
      }}
    >
      <span class="caption">${label}</span>
    </button>`;
  }

  /** Words without an icon, as in the app. */
  private _button(label: string, enabled: boolean, press: () => void, cls = "") {
    return html`<button class="button ${cls}" title=${label} ?disabled=${!enabled} @click=${press}>
      <span class="caption">${label}</span>
    </button>`;
  }

  private _square(icon: string, label: string, enabled: boolean, press: () => void, active = false) {
    return html`<button
      class="square ${active ? "active" : ""}"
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
    sliderStyles,
    switchStyles,
    drawingStyles,
    blindIconStyles,
    css`
      :host {
        display: block;
        height: 100%;
        --lx-green: #69c350;
        --lx-light: var(--lx-green);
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
      button:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .unavailable .icon,
      .unavailable .picture,
      .unavailable .main {
        opacity: 0.5;
      }
      .small,
      .main,
      .caption,
      .label {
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

      .button,
      .square {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 0;
        height: var(--lx-control);
        border-radius: 10px;
        background: var(--lx-control-bg);
        color: var(--primary-text-color);
        cursor: pointer;
        --mdc-icon-size: 22px;
        -webkit-tap-highlight-color: transparent;
      }
      .button:active:not(:disabled),
      .square:active:not(:disabled) {
        background: color-mix(in srgb, var(--lx-green) 35%, transparent);
      }
      .square.active {
        color: var(--lx-green);
        background: color-mix(in srgb, var(--lx-green) 20%, transparent);
      }
      .button:disabled,
      .square:disabled {
        opacity: 0.4;
        cursor: default;
      }

      /* Full. */
      .full {
        container-type: inline-size;
        padding: 12px 16px 14px;
      }
      .full-body {
        display: flow-root;
      }
      .header,
      .picture {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        cursor: pointer;
      }
      .top {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .back {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: var(--lx-control-bg);
        cursor: pointer;
      }
      .header {
        display: flex;
        flex-direction: column;
        width: 100%;
        min-width: 0;
      }
      /* In a dialog, which has the name and the log button. */
      :host([in-dialog]) .header .small,
      :host([in-dialog]) .back,
      :host([in-dialog]) ha-card .log-button {
        display: none;
      }
      .header .main {
        font-size: 1.15em;
      }
      .banner {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 10px;
        padding: 8px 12px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--error-color) 18%, transparent);
        font-size: 0.9em;
        --mdc-icon-size: 18px;
      }
      .banner ha-icon {
        color: var(--error-color);
      }
      .stage {
        display: flex;
        gap: 16px;
        margin-top: 10px;
      }
      .picture {
        flex: none;
        width: 118px;
        height: 128px;
      }
      .buttons {
        flex: 1;
        min-width: 0;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        grid-auto-rows: minmax(var(--lx-control), 1fr);
        gap: 6px;
      }
      .button {
        height: auto;
        padding: 0 6px;
      }
      .button.wide {
        grid-column: 1 / -1;
      }
      /* Holding must not scroll the page or select the text. */
      .step {
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
      }
      .caption {
        font-size: 0.9em;
        font-weight: 600;
      }
      .setting {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 40px;
        margin-top: 6px;
      }
      .stage + .setting {
        margin-top: 10px;
      }
      .setting > .label {
        flex: none;
        width: 84px; /* "Geschlossen" */
        font-size: 0.9em;
      }
      .setting > .value {
        flex: none;
        width: 46px;
        text-align: right;
        font-size: 0.9em;
        font-variant-numeric: tabular-nums;
      }
      .sun > ha-icon {
        flex: none;
        color: var(--secondary-text-color);
      }
      .sun.on > ha-icon {
        color: var(--lx-green);
      }
      @container (max-width: 330px) {
        .stage {
          gap: 12px;
        }
        .picture {
          width: 104px;
          height: 113px;
        }
        .buttons {
          grid-auto-rows: minmax(33px, 1fr);
        }
        .button {
          padding: 0 4px;
        }
        /* Long words on two lines rather than cut off. */
        .caption {
          font-size: 0.8em;
          line-height: 1.1;
          white-space: normal;
          text-align: center;
        }
        .setting {
          gap: 8px;
        }
        .setting > .label {
          width: 74px;
          font-size: 0.8em;
        }
      }
      @container (max-width: 200px) {
        .picture {
          display: none;
        }
        .setting > .value {
          display: none;
        }
      }
      /* In the dialog there is room for the app's own order: the window, the status and wide buttons. */
      :host([in-dialog]) .full-body {
        display: flex;
        flex-direction: column;
      }
      :host([in-dialog]) .stage {
        display: contents;
      }
      :host([in-dialog]) .banner {
        order: -3;
        margin: 0 0 12px;
      }
      :host([in-dialog]) .picture {
        display: block;
        order: -2;
        align-self: center;
        width: 170px;
        height: 184px;
      }
      :host([in-dialog]) .top {
        order: -1;
        margin: 16px 0 24px;
      }
      :host([in-dialog]) .header {
        align-items: center;
      }
      :host([in-dialog]) .buttons {
        flex: none;
        grid-auto-rows: 56px;
        gap: 8px;
        margin-bottom: 14px;
      }
      :host([in-dialog]) .caption {
        font-size: 1em;
      }
      :host([in-dialog]) .sun {
        margin-top: 14px;
        padding: 8px 8px 8px 14px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
      }
      :host([paged]) .full {
        padding: 8px 16px;
      }
      :host([paged]) .stage {
        margin-top: 8px;
      }
      :host([paged]) .buttons {
        grid-auto-rows: minmax(33px, 1fr);
      }
      :host([paged]) .picture {
        width: 104px;
        height: 113px;
      }

      .controls {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        min-width: 0;
      }

      /* Tile: 6 columns x 2 rows, controls along the bottom. */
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
      .tile .main {
        flex: none;
      }
      .head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        min-height: var(--lx-icon);
        flex: none;
      }
      .corner {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
      }
      .tile .controls {
        margin-top: auto;
      }
      .tile .square {
        flex: 1;
      }

      /* Row: one grid row, square buttons on the right. */
      .row {
        align-items: center;
        gap: 12px;
        padding: 0 8px 0 14px;
      }
      .row .square {
        flex: none;
        width: var(--lx-control);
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
      :host([row-size="xs"]) .row .mark {
        display: none;
      }
      :host([row-size="xs"]) .row .small {
        display: none;
      }
    `,
    pagerStyles,
    notesStyles,
    activityLogStyles,
    fullCardStyles,
    narrowTileStyles,
    noTapZoom,
  ];
}
