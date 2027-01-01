import { LitElement, css, html, nothing, svg, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { ActivityLog, activityLogStyles } from "../activity-log/log";
import { FullCard, fullCardStyles } from "../full-card/dialog";
import { fullCardFor } from "../full-card/model";
import {
  MOODS_ICON,
  closeMoodMenu,
  moodStyles,
  openMoodMenu,
  renderMoodButton,
  renderMoodMenu,
} from "../light-controller/moods";
import { renderSlider, sliderStyles } from "../light-controller/slider";
import { renderSwitch, switchStyles } from "../light-controller/switch";
import { entityIcon } from "../loxone-icon";
import { localize, type StringKey } from "../localize";
import { composeName, namePart, type NameConfig } from "../name";
import { iconStyles } from "../icon-size";
import { narrowTileStyles, tileTextStyles } from "../tile-text";
import { RowSize, TapHold, rowSizeStyles } from "../row-size";
import type { HassEntityState, HomeAssistant, LovelaceCardConfig } from "../types";
import {
  cssColor,
  defaultShowStatus,
  domainOf,
  formatState,
  hasActiveState,
  isActive,
  isAvailable,
  isTemplate,
  moveCall,
  pressCall,
  relativeTime,
  resolveControls,
  sceneSpec,
  selectSpec,
  statusText,
  stepOption,
  stepValue,
  toggleCall,
  valueSpec,
  type ControlKind,
  type SelectSpec,
  type ServiceCall,
  type ValueSpec,
} from "./model";
import { Templates } from "./templates";

export const CC_CARD_TAG = "loxone-control-card";
export const CC_EDITOR_TAG = "loxone-control-card-editor";

/** A Home Assistant action ("more-info", "navigate", "perform-action" …), or our own "activity-log". */
export interface ActionConfig {
  action: string;
  [key: string]: unknown;
}

/** An own button on the card. */
export interface ButtonConfig {
  /** Pressed without a `tap_action`, and lights the button up while active. */
  entity?: string;
  name?: string;
  icon?: string;
  color?: string;
  /** States (of the button's or the card's entity) that light the button up. */
  active_states?: string | string[];
  tap_action?: ActionConfig;
  hold_action?: ActionConfig;
}

export interface ControlCardConfig extends LovelaceCardConfig {
  entity?: string;
  /** Text, a template or composed parts. */
  name?: NameConfig;
  /** An icon or a template; default: the entity's. */
  icon?: string;
  /** Colour when active: a theme colour name, a CSS colour or a template. */
  color?: string;
  /** Small text at the top right of a tile instead of the name (or the area). */
  label?: string;
  /** Own status text, or a template. */
  status?: string;
  /** What the status shows otherwise: the state, attributes, last changed … */
  state_content?: string | string[];
  show_status?: boolean;
  /** The states that count as active; default: what Home Assistant counts as on. */
  active_states?: string | string[];
  /** `tile`, `row`, or `button` (a centred icon and name; the whole card is the button). */
  layout?: "tile" | "row" | "button";
  /** Default: what fits the entity. An empty list shows none. */
  controls?: ControlKind[];
  /** The dropdown's entity (default: the card's); shows the dropdown without `select` in `controls`. */
  dropdown_entity?: string;
  /** What it sets: "state", "preset_mode", "fan_mode", "percentage" …; default: the first there is. */
  dropdown_attribute?: string;
  /** Home Assistant scenes in the dropdown, instead of an entity's choices. */
  dropdown_scenes?: string[];
  /** Default: the three circles for lights and scenes, else a list. */
  dropdown_icon?: string;
  buttons?: ButtonConfig[];
  tap_action?: ActionConfig;
  hold_action?: ActionConfig;
}

/** Several − / + taps make one change. */
const STEP_MS = 1200;

/** Loxone's symbol on a push button. */
const PUSH_ICON = svg`<svg class="push" viewBox="0 0 24 24" aria-hidden="true">
  <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6"></circle>
</svg>`;

const list = (value: string | string[] | undefined): string[] =>
  (Array.isArray(value) ? value.map(String) : String(value ?? "").split(",")).map((part) => part.trim()).filter(Boolean);

export class LoxoneControlCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _drag: { state: true },
    _pending: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view); the sizes are fixed rows. */
  layout?: string;
  private _config?: ControlCardConfig;
  /** The slider's value while dragged. */
  private _drag: number | null = null;
  /** The value or option picked with − / +, until the entity reports back. */
  private _pending: number | string | null = null;
  private _stepTimer?: number;
  private _clock?: number;
  /** Whose activity log was asked for. */
  private _logEntity?: string;
  private _log = new ActivityLog(this, () => this._logEntity);
  private _press = new TapHold();
  private _full = new FullCard(this);
  private _rowSize = new RowSize(this);
  private _templates = new Templates(() => this.requestUpdate());

  static getConfigElement(): HTMLElement {
    return document.createElement(CC_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): ControlCardConfig {
    const ids = Object.keys(hass.states);
    const entity = ["switch", "input_boolean", "cover", "light", "sensor"]
      .map((domain) => ids.find((id) => domainOf(id) === domain))
      .find(Boolean);
    return { type: `custom:${CC_CARD_TAG}`, ...(entity ? { entity } : {}) };
  }

  setConfig(config: ControlCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.buttons && !Array.isArray(config.buttons)) throw new Error("'buttons' must be a list");
    if (config.controls && !Array.isArray(config.controls)) throw new Error("'controls' must be a list");
    // A change that is not sent yet belongs to the old entity.
    this._dropPending();
    this._drag = null;
    this._logEntity = undefined;
    this._config = { layout: "tile", ...config };
  }

  getCardSize(): number {
    return this._config?.layout === "row" ? 1 : 2;
  }

  getGridOptions() {
    switch (this._config?.layout) {
      case "row":
        return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
      case "button":
        return { columns: 3, rows: 2, min_columns: 2, min_rows: 1 };
      default:
        return { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
    }
  }

  connectedCallback(): void {
    super.connectedCallback();
    // Keeps "5 minutes ago" right.
    this._clock = window.setInterval(() => this.requestUpdate(), 30_000);
    this.requestUpdate();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._clock);
    this._press.cancel();
    this._templates.clear();
    this._dropPending();
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || !changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    if (old.formatEntityState !== this.hass.formatEntityState || old.connection !== this.hass.connection) return true;
    const ids = [this._config?.entity, this._config?.dropdown_entity, ...(this._config?.dropdown_scenes ?? []), ...(this._config?.buttons ?? []).map((button) => button.entity)];
    return ids.some((id) => id && old.states[id] !== this.hass!.states[id]);
  }

  protected updated(): void {
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    if (!this.hass || !this._config || !this.isConnected) return;
    const { name, icon, color, label, status, entity, buttons } = this._config;
    const texts: unknown[] = [name, icon, color, label, status];
    for (const button of buttons ?? []) texts.push(button.name, button.icon, button.color);
    this._templates.update(this.hass, [...new Set(texts.filter(isTemplate))], entity);
  }

  private _t(key: StringKey): string {
    return localize(this.hass, key);
  }

  private _text(value: string | undefined): string {
    return isTemplate(value) ? this._templates.get(value) : (value ?? "");
  }

  private _call(call: ServiceCall | null): void {
    if (call) void this.hass?.callService?.(call.domain, call.service, call.data);
  }

  /** Home Assistant runs its own actions, with confirmation and navigation. */
  private _action(
    config: { entity?: string; tap_action?: ActionConfig; hold_action?: ActionConfig },
    action: "tap" | "hold",
  ): void {
    if (config[`${action}_action`]?.action === "activity-log") {
      this._logEntity = config.entity;
      if (this._log.available) {
        this._log.open(String(this.hass!.states[config.entity!]?.attributes.friendly_name ?? config.entity));
        return;
      }
      // No log to show: the entity's own dialog.
      config = { entity: config.entity, [`${action}_action`]: { action: "more-info" } };
    }
    this.dispatchEvent(new CustomEvent("hass-action", { detail: { config, action }, bubbles: true, composed: true }));
  }

  private _name(stateObj: HassEntityState | undefined): string {
    const { name, entity } = this._config!;
    if (typeof name === "string") return this._text(name);
    return composeName(this.hass!, entity ?? "", name, () => String(stateObj?.attributes.friendly_name ?? entity ?? ""));
  }

  /** Without a configured action: the full card of a Loxone control, else more-info. */
  private _openEntity(entity: string, action: "tap" | "hold"): void {
    const full = fullCardFor(this.hass!, entity);
    if (!full) return this._action({ entity, [`${action}_action`]: { action: "more-info" } }, action);
    const stateObj = this.hass!.states[entity];
    // The same name on both, with templates as text.
    const name = entity === this._config!.entity ? this._name(stateObj) : String(stateObj.attributes.friendly_name ?? entity);
    this._full.open({ ...full, name }, entity, name);
  }

  // --- Taps --------------------------------------------------------------------

  /** A tap on the card: the configured action, else press or open. */
  private _tap(): void {
    const { entity, tap_action } = this._config!;
    if (tap_action) return this._action({ entity, tap_action }, "tap");
    const stateObj = entity ? this.hass!.states[entity] : undefined;
    if (stateObj && this._isButton(stateObj)) {
      // Locks and covers are not moved by a tap nobody configured.
      const safe = !["lock", "cover", "valve"].includes(domainOf(stateObj.entity_id));
      const press = safe && isAvailable(stateObj) ? pressCall(stateObj) : null;
      if (press) return this._call(press);
    }
    if (entity) this._openEntity(entity, "tap");
  }

  /** The button layout, or a row so small that its switch or push button is the card itself. */
  private _isButton(stateObj: HassEntityState | undefined): boolean {
    const { layout, controls } = this._config!;
    if (layout === "button") return true;
    if (layout !== "row" || !this._rowSize.isButton) return false;
    return resolveControls(stateObj, controls).some((kind) => kind === "toggle" || kind === "push");
  }

  /** The hold action, or nothing to do on hold. */
  private _hold(): (() => void) | undefined {
    const { entity, hold_action } = this._config!;
    if (hold_action) return () => this._action({ entity, hold_action }, "hold");
    // A card that is a button keeps a way to the rest.
    if (entity && this._isButton(this.hass!.states[entity]))
      return () => this._openEntity(entity, "hold");
    return undefined;
  }

  private _pressButton(button: ButtonConfig): void {
    const entity = button.entity ?? this._config!.entity;
    if (button.tap_action) return this._action({ entity, tap_action: button.tap_action }, "tap");
    const stateObj = button.entity ? this.hass!.states[button.entity] : undefined;
    if (!stateObj) return;
    const press = pressCall(stateObj);
    if (press) this._call(press);
    else this._openEntity(stateObj.entity_id, "tap");
  }

  private _keydown(ev: KeyboardEvent): void {
    if (ev.target !== ev.currentTarget || (ev.key !== "Enter" && ev.key !== " ")) return;
    ev.preventDefault();
    this._tap();
  }

  // --- − / + -------------------------------------------------------------------

  private _dropPending(): void {
    window.clearTimeout(this._stepTimer);
    this._pending = null;
  }

  private _step(stateObj: HassEntityState, direction: 1 | -1): void {
    const value = valueSpec(stateObj);
    const select = value ? null : selectSpec(stateObj);
    let call: ServiceCall;
    if (value) {
      const from = typeof this._pending === "number" ? this._pending : value.value;
      const next = stepValue(value, from, direction);
      this._pending = next;
      call = value.set(next);
    } else if (select) {
      const from = typeof this._pending === "string" ? this._pending : select.selected;
      const next = stepOption(select, from, direction);
      this._pending = next;
      call = select.set(next);
    } else return;
    window.clearTimeout(this._stepTimer);
    this._stepTimer = window.setTimeout(() => {
      this._call(call);
      // Keep showing it until the entity has had time to report back.
      this._stepTimer = window.setTimeout(() => this._dropPending(), 1500);
    }, STEP_MS);
  }

  // --- Render ------------------------------------------------------------------

  private get _language(): string {
    return this.hass?.locale?.language ?? this.hass?.language ?? "en";
  }

  private _optionLabel(stateObj: HassEntityState, spec: SelectSpec, option: string): string {
    if (spec.labels) return spec.labels.get(option) ?? option;
    if (spec.attribute === "percentage") return option === "0" ? this._t("lc_off") : `${option} %`;
    if (spec.attribute) return this.hass!.formatEntityAttributeValue?.(stateObj, spec.attribute, option) ?? option;
    return formatState(this.hass!, stateObj, option);
  }

  private _formatValue(spec: ValueSpec, value: number): string {
    const space = spec.unit === "°" || !spec.unit ? "" : " ";
    return `${value.toLocaleString(this._language, { maximumFractionDigits: 3 })}${space}${spec.unit}`;
  }

  private _dropdown(stateObj: HassEntityState | undefined, controls: ControlKind[]) {
    const { layout, dropdown_entity, dropdown_attribute, dropdown_scenes } = this._config!;
    if (layout === "button") return null;
    if (dropdown_scenes?.length) {
      const spec = sceneSpec(this.hass!, dropdown_scenes, stateObj);
      return spec ? { stateObj: this.hass!.states[spec.options[0]], spec } : null;
    }
    const source = dropdown_entity ? this.hass!.states[dropdown_entity] : controls.includes("select") ? stateObj : undefined;
    const spec = source ? selectSpec(source, dropdown_attribute || undefined) : null;
    return source && spec ? { stateObj: source, spec } : null;
  }

  /** The dropdown's choice, where the card's own status does not say it. */
  private _choice(stateObj: HassEntityState | undefined, controls: ControlKind[]): string {
    const dropdown = this._dropdown(stateObj, controls);
    if (!dropdown || dropdown.spec.selected === null) return "";
    if (dropdown.stateObj === stateObj && !dropdown.spec.attribute) return "";
    // A fan's own speed is its status already.
    if (dropdown.stateObj === stateObj && dropdown.spec.attribute === "percentage") return "";
    return this._optionLabel(dropdown.stateObj, dropdown.spec, dropdown.spec.selected);
  }

  private _renderDropdown(dropdown: { stateObj: HassEntityState; spec: SelectSpec }) {
    const { dropdown_icon } = this._config!;
    const icon = dropdown_icon
      ? this._icon(dropdown_icon)
      : ["light", "scene"].includes(domainOf(dropdown.stateObj.entity_id))
        ? MOODS_ICON
        : this._icon("mdi:format-list-bulleted");
    return renderMoodButton(
      this._t("cc_choose"),
      !isAvailable(dropdown.stateObj),
      (ev) => {
        ev.stopPropagation();
        openMoodMenu(ev.currentTarget as HTMLElement, this.shadowRoot);
      },
      false,
      html`<span class="choice-icon">${icon}</span>`,
    );
  }

  private _status(stateObj: HassEntityState | undefined, controls: ControlKind[]): string {
    const config = this._config!;
    const value = stateObj ? valueSpec(stateObj) : null;
    // While choosing, the new value always shows.
    if (stateObj && typeof this._pending === "number" && value) return `→ ${this._formatValue(value, this._pending)}`;
    if (stateObj && typeof this._pending === "string") {
      const select = selectSpec(stateObj);
      if (select) return `→ ${this._optionLabel(stateObj, select, this._pending)}`;
    }
    if (this._drag !== null && value) return this._formatValue(value, this._drag);
    if (config.show_status === false) return "";
    if (config.status) return this._text(config.status);
    const show = config.show_status ?? (config.state_content !== undefined || defaultShowStatus(stateObj, controls));
    const choice = config.state_content === undefined ? this._choice(stateObj, controls) : "";
    if (!stateObj || !show) return choice;
    return [choice, this._ownStatus(stateObj, value)].filter(Boolean).join(" • ");
  }

  private _ownStatus(stateObj: HassEntityState, value: ValueSpec | null): string {
    const config = this._config!;
    // A dimmed light shows its brightness, a thermostat its target beside the state.
    if (config.state_content === undefined && isActive(stateObj) && value && value.value !== null) {
      const text = this._formatValue(value, value.value);
      const domain = domainOf(stateObj.entity_id);
      if (domain === "light" || domain === "fan") return text;
      if (domain === "climate" || domain === "water_heater") return `${formatState(this.hass!, stateObj)} • ${text}`;
    }
    return statusText(this.hass!, stateObj, config.state_content, (iso) => relativeTime(iso, this._language));
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const config = this._config;
    const stateObj = config.entity ? this.hass.states[config.entity] : undefined;
    if (config.entity && !stateObj) {
      return html`<ha-card><div class="missing">${this._t("cc_missing")}: ${config.entity}</div></ha-card>`;
    }
    const layout = config.layout ?? "tile";
    const available = !stateObj || isAvailable(stateObj);
    const activeStates = list(config.active_states);
    const active = !!stateObj && available && isActive(stateObj, activeStates);
    // Something without on and off takes the colour as it is.
    const plain = !stateObj || (!hasActiveState(stateObj) && !activeStates.length);
    const color = cssColor(this._text(config.color));
    const isLight = !!stateObj && domainOf(stateObj.entity_id) === "light";
    const accent = color ?? (isLight ? "var(--lx-yellow)" : "var(--lx-green)");
    const lit = active || (plain && !!color && available);

    const controls = layout === "button" ? [] : resolveControls(stateObj, config.controls);
    const buttons = layout === "button" ? [] : (config.buttons ?? []);
    const name = this._name(stateObj);
    // The button layout is itself the switch.
    const status = this._status(stateObj, layout === "button" ? ["toggle"] : controls);
    const iconName = this._text(config.icon);
    const icon = iconName
      ? html`<ha-icon class="icon ${lit ? "on" : ""}" .icon=${iconName}></ha-icon>`
      : stateObj
        ? entityIcon(this.hass, stateObj, `icon ${lit ? "on" : ""}`)
        : html`<span></span>`;
    const dropdown = this._dropdown(stateObj, controls);
    const dropdownButton = dropdown ? this._renderDropdown(dropdown) : nothing;
    const squares = controls.filter((kind) => kind !== "select");
    const hasControls = squares.length + buttons.length > 0;
    // A row's dropdown stands last among its controls, a tile's beside the status.
    const inRow = layout === "row";
    const controlRow = hasControls || (inRow && dropdown)
      ? html`<div class="controls">
          ${squares.map((kind) => this._renderControl(kind, stateObj!, name, available))}${buttons.map((button) =>
            this._renderButton(button, stateObj),
          )}${inRow ? dropdownButton : nothing}
        </div>`
      : nothing;
    const tappable = config.tap_action ? config.tap_action.action !== "none" : !!config.entity;

    // The smallest row shows the name when the icon's colour tells the state, else the value.
    const byName = !!stateObj && hasActiveState(stateObj) && !config.status && config.state_content === undefined;
    // Beside a status the name is the small text; alone it is the bold one.
    const area = config.entity ? namePart(this.hass, config.entity, { type: "area" }) : "";
    const label = this._text(config.label);
    const corner = label || (!status ? area : hasControls ? name : "");
    const main = html`<span class="main ${status ? "" : "alone"}">${status || name}</span>`;
    const tileMain = dropdown ? html`<div class="line">${main}${dropdownButton}</div>` : main;

    return html`
      <ha-card
        class="${layout} ${byName ? "by-name" : ""} ${active ? "active" : ""} ${available ? "" : "unavailable"} ${tappable ? "tappable" : ""}"
        style=${`--lx-light: ${accent}`}
        tabindex=${tappable ? 0 : nothing}
        @pointerdown=${() => this._press.down(this._hold())}
        @pointerup=${this._press.cancel}
        @pointercancel=${this._press.cancel}
        @pointerleave=${this._press.cancel}
        @contextmenu=${this._press.contextmenu}
        @click=${() => this._press.click(() => this._tap())}
        @keydown=${this._keydown}
      >
        ${layout === "tile"
          ? html`
              <div class="head">${icon}<span class="small">${corner === name && !status ? "" : corner}</span></div>
              ${hasControls
                ? html`${tileMain}${controlRow}`
                : html`<div class="tile-text">${status ? html`<span class="small">${name}</span>` : nothing}${tileMain}</div>`}
            `
          : html`
              ${icon}
              <div class="text">
                ${status ? html`<span class="small">${name}</span>` : nothing}
                <span class="main">${status || name}</span>
              </div>
              ${controlRow}
            `}
        ${dropdown
          ? renderMoodMenu(
              name,
              dropdown.spec.options,
              dropdown.spec.selected,
              (option) => {
                closeMoodMenu(this.shadowRoot);
                // A scene can be set again.
                if (option !== dropdown.spec.selected || dropdown.spec.labels) this._call(dropdown.spec.set(option));
              },
              (option) => this._optionLabel(dropdown.stateObj, dropdown.spec, option),
            )
          : nothing}
      </ha-card>
      ${this._log.template()} ${this._full.template()}
    `;
  }

  private _renderControl(kind: ControlKind, stateObj: HassEntityState, name: string, available: boolean) {
    switch (kind) {
      case "toggle":
        return renderSwitch(isActive(stateObj), available, name, () => this._call(toggleCall(stateObj)));
      case "push":
        return this._square(PUSH_ICON, name, available, () => this._call(pressCall(stateObj)));
      case "up_down":
        return html`${this._square(this._icon("mdi:chevron-down"), this._t("cc_down"), available, () =>
          this._call(moveCall(stateObj, "down")),
        )}${this._square(this._icon("mdi:chevron-up"), this._t("cc_up"), available, () =>
          this._call(moveCall(stateObj, "up")),
        )}`;
      case "plus_minus":
        return html`${this._square(this._icon("mdi:minus"), this._t("cc_less"), available, () =>
          this._step(stateObj, -1),
        )}${this._square(this._icon("mdi:plus"), this._t("cc_more"), available, () => this._step(stateObj, 1))}`;
      case "select":
        return nothing; // The dropdown has its own place.
      case "slider": {
        const spec = valueSpec(stateObj)!;
        const value = this._drag ?? spec.value ?? spec.min;
        return renderSlider({
          value,
          min: spec.min,
          max: spec.max,
          step: spec.step,
          on: this._drag !== null || (spec.value !== null && (value > spec.min || isActive(stateObj))),
          available,
          label: name,
          drag: (next) => (this._drag = next),
          commit: (next) => {
            this._drag = null;
            this._call(spec.set(next));
          },
        });
      }
    }
  }

  private _icon(icon: string) {
    return html`<ha-icon .icon=${icon}></ha-icon>`;
  }

  private _square(content: unknown, label: string, available: boolean, press: (ev: Event) => void) {
    return html`<button
      class="square"
      aria-label=${label}
      ?disabled=${!available}
      @pointerdown=${(ev: Event) => ev.stopPropagation()}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        press(ev);
      }}
    >
      ${content}
    </button>`;
  }

  private _renderButton(button: ButtonConfig, cardState: HassEntityState | undefined) {
    const own = button.entity ? this.hass!.states[button.entity] : undefined;
    const states = list(button.active_states);
    const stateObj = own ?? (states.length && !button.entity ? cardState : undefined);
    const active = !!stateObj && isAvailable(stateObj) && isActive(stateObj, states);
    const color = cssColor(this._text(button.color));
    const icon = this._text(button.icon);
    const name = this._text(button.name);
    const content = icon
      ? this._icon(icon)
      : name
        ? html`<span class="button-name">${name}</span>`
        : own
          ? entityIcon(this.hass, own)
          : PUSH_ICON;
    // Nothing to light up for: the colour is simply the button's colour.
    const lit = active || (!!color && !stateObj);
    const { hold_action } = button;
    const hold = hold_action
      ? () => this._action({ entity: button.entity ?? this._config!.entity, hold_action }, "hold")
      : undefined;
    return html`<button
      class="square ${!icon && name ? "named" : ""} ${lit ? "lit" : ""} ${active ? "active" : ""}"
      style=${color ? `--lx-button: ${color}` : nothing}
      aria-label=${name || String(own?.attributes.friendly_name ?? this._t("cc_button"))}
      title=${name || nothing}
      ?disabled=${!!button.entity && (!own || !isAvailable(own))}
      @pointerdown=${(ev: Event) => {
        ev.stopPropagation();
        this._press.down(hold);
      }}
      @pointerup=${this._press.cancel}
      @pointercancel=${this._press.cancel}
      @pointerleave=${this._press.cancel}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        this._press.click(() => this._pressButton(button));
      }}
    >
      ${content}
    </button>`;
  }

  static styles = [
    activityLogStyles,
    fullCardStyles,
    sliderStyles,
    switchStyles,
    moodStyles,
    css`
      :host {
        display: block;
        height: 100%;
        --lx-yellow: #f7d21e;
        --lx-green: #69c350;
        --lx-surface: var(--secondary-background-color, rgba(127, 127, 127, 0.18));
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
        display: flex;
      }
      .tappable {
        cursor: pointer;
      }
      ha-card:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .unavailable .icon,
      .unavailable .main {
        opacity: 0.5;
      }
      .icon {
        color: var(--secondary-text-color);
        transition:
          color 0.2s ease,
          filter 0.2s ease;
      }
      .icon.on {
        color: var(--lx-light);
      }
      .active .icon.on {
        filter: drop-shadow(0 0 6px color-mix(in srgb, var(--lx-light) 70%, transparent));
      }
      .small,
      .main,
      .button-name {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
      }
      .small {
        font-size: 0.85em;
        color: var(--secondary-text-color);
      }
      .main {
        flex: none;
        max-width: 100%;
        font-weight: 700;
        color: var(--primary-text-color);
      }
      .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }

      .controls {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        min-width: 0;
      }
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
      }
      .square:active:not(:disabled) {
        background: color-mix(in srgb, var(--lx-light) 35%, transparent);
      }
      .square:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .square:disabled {
        opacity: 0.4;
        cursor: default;
      }
      .square.lit {
        color: var(--lx-button, var(--lx-light));
      }
      .square.active {
        background: color-mix(in srgb, var(--lx-button, var(--lx-light)) 20%, transparent);
      }
      /* A light colour is hard to read as text on a light theme. */
      :host([light-theme]) .square.lit .button-name {
        color: color-mix(in srgb, currentcolor 50%, #000);
      }
      .square .push {
        width: 22px;
        height: 22px;
      }
      .button-name {
        font-size: 0.85em;
        font-weight: 600;
        padding: 0 8px;
      }

      /* Tile: 6 columns x 2 rows, controls along the bottom. */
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
        min-height: var(--lx-icon);
        flex: none;
      }
      /* The dropdown beside the status, as the light card's mood button. */
      .line {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-width: 0;
      }
      .line .main {
        flex: 1;
      }
      .tile .line .moods {
        height: 30px;
      }
      .choice-icon {
        display: flex;
        --mdc-icon-size: 22px;
      }
      .tile .controls {
        margin-top: auto;
      }
      .tile .square {
        flex: 1;
      }
      /* Beside a slider the buttons keep their square. */
      .tile .slider ~ .square {
        flex: none;
        width: var(--lx-control);
      }

      /* Row: one grid row, square buttons on the right. */
      .row {
        align-items: center;
        gap: 12px;
        padding: 0 8px 0 14px;
      }
      .row .text {
        flex: 1 1 72px;
      }
      .row .controls {
        flex: 0 1 auto;
      }
      .row .square {
        flex: none;
        width: var(--lx-control);
      }
      .row .square.named {
        flex: 0 1 auto;
        width: auto;
        max-width: 96px;
        min-width: var(--lx-control);
      }
      .row .slider {
        flex: 0 1 140px;
        width: 140px;
        min-width: 42px;
      }

      /* Button: a centred icon over the name; the card is the button. */
      .button {
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 8px 4px;
        text-align: center;
      }
      .button .text {
        flex: none;
        max-width: 100%;
      }
      .button .main {
        font-weight: 500;
        /* Two lines for a long name. */
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        white-space: normal;
        font-size: 0.9em;
        line-height: 1.2;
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
      /* The smallest row shows one line. */
      :host([row-size="xs"]) .row.by-name .small + .main,
      :host([row-size="xs"]) .row:not(.by-name) .small {
        display: none;
      }
    `,
    narrowTileStyles,
    css`
      :host([tile-size]) .tile .button-name {
        padding: 0 2px;
        font-size: 0.75em;
      }
    `,
    noTapZoom,
  ];
}
