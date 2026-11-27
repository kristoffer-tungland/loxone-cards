import { LitElement, css, html, nothing, svg, type PropertyValues } from "lit";

import { localize, type StringKey } from "../localize";
import { composeName, type NameConfig } from "../name";
import type { HomeAssistant, LovelaceCardConfig } from "../types";
import { LIGHT_CONTROLLER_MODEL, brightnessPct, buildLightView, type LightView } from "./model";

export const LC_CARD_TAG = "loxone-light-controller-card";
export const LC_EDITOR_TAG = "loxone-light-controller-card-editor";

export type LightControls = "toggle" | "slider" | "both";

export interface LightControllerCardConfig extends LovelaceCardConfig {
  entity?: string;
  /** A string or composed parts, like the built-in cards (default: the area). */
  name?: NameConfig;
  /** `tile` (like the Loxone favourites) or `row` (like a Loxone room list). */
  layout?: "tile" | "row";
  /** The switch, a dimmer slider, or both. The slider needs a dimmable light. */
  controls?: LightControls;
  show_moods?: boolean;
}

/** Three overlapping circles, the Loxone symbol for the mood list. */
const MOODS_ICON = svg`<svg viewBox="0 0 24 24" aria-hidden="true">
  <circle cx="9" cy="9.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"></circle>
  <circle cx="15" cy="9.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"></circle>
  <circle cx="12" cy="14.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"></circle>
</svg>`;

export class LoxoneLightControllerCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _dragging: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view); the sizes are fixed rows. */
  layout?: string;
  private _config?: LightControllerCardConfig;
  /** Brightness shown while the slider is dragged, before the light reports back. */
  private _dragging?: number;

  static getConfigElement(): HTMLElement {
    return document.createElement(LC_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): LightControllerCardConfig {
    // Prefer a controller with moods; any Loxone light works.
    const lights = Object.values(hass.entities).filter(
      (entry) =>
        entry.entity_id.startsWith("light.") &&
        entry.device_id &&
        hass.devices[entry.device_id]?.model === LIGHT_CONTROLLER_MODEL,
    );
    const entity =
      lights.find((entry) => Array.isArray(hass.states[entry.entity_id]?.attributes.effect_list))?.entity_id ??
      lights[0]?.entity_id;
    return { type: `custom:${LC_CARD_TAG}`, ...(entity ? { entity } : {}) };
  }

  setConfig(config: LightControllerCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && !String(config.entity).startsWith("light.")) {
      throw new Error("'entity' must be a light entity");
    }
    this._config = { layout: "tile", controls: "toggle", show_moods: true, ...config };
  }

  getCardSize(): number {
    return this._config?.layout === "row" ? 1 : 2;
  }

  getGridOptions() {
    // The same cells as the built-in tile card: one row full width, or 6 × 2 with a feature.
    return this._config?.layout === "row"
      ? { columns: 12, rows: 1, min_columns: 6, min_rows: 1 }
      : { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    const id = this._config?.entity;
    return !old || !id || old.states[id] !== this.hass?.states[id] || old.locale !== this.hass?.locale;
  }

  private _t(key: StringKey): string {
    return localize(this.hass, key);
  }

  private _moreInfo(): void {
    if (!this._config?.entity) return;
    this.dispatchEvent(
      new CustomEvent("hass-more-info", {
        detail: { entityId: this._config.entity },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private _call(service: string, data: Record<string, unknown> = {}): void {
    this.hass?.callService?.("light", service, { entity_id: this._config!.entity, ...data });
  }

  private _toggle(view: LightView): void {
    // Off switches the controller to its "Off" mood; on starts its default mood.
    this._call(view.on ? "turn_off" : "turn_on");
  }

  private _selectMood(view: LightView, mood: string): void {
    this.shadowRoot?.querySelector<HTMLElement>(".mood-popover")?.hidePopover?.();
    if (mood === view.mood) return;
    this._call("turn_on", { effect: mood });
  }

  private _openMoods(ev: Event): void {
    ev.stopPropagation();
    const button = ev.currentTarget as HTMLElement;
    const popover = this.shadowRoot?.querySelector<HTMLElement>(".mood-popover");
    if (!popover?.showPopover) return;
    const rect = button.getBoundingClientRect();
    popover.style.left = `${Math.round(rect.left)}px`;
    popover.style.top = `${Math.round(rect.bottom + 4)}px`;
    popover.showPopover();
    // Open upwards and keep it on screen.
    const menu = popover.getBoundingClientRect();
    if (menu.bottom > window.innerHeight - 8) {
      popover.style.top = `${Math.max(8, Math.round(rect.top - menu.height - 4))}px`;
    }
    if (menu.right > window.innerWidth - 8) {
      popover.style.left = `${Math.max(8, Math.round(window.innerWidth - menu.width - 8))}px`;
    }
  }

  /** Mood, or on / off with the brightness for a circuit. */
  private _status(view: LightView): string {
    if (view.mood) return view.mood;
    if (!view.on) return this._t("lc_off");
    return view.brightness !== null ? `${view.brightness} %` : this._t("lc_on");
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const view = this._config.entity ? buildLightView(this.hass, this._config.entity) : undefined;
    if (!view) {
      return html`<ha-card><div class="missing">${this._t("lc_missing")}</div></ha-card>`;
    }
    const name = composeName(this.hass, view.entityId, this._config.name, () =>
      String(view.stateObj.attributes.friendly_name ?? view.entityId),
    );
    const controls = this._renderControls(view);
    const icon = html`<ha-state-icon
      class="icon ${view.on ? "on" : ""}"
      .hass=${this.hass}
      .stateObj=${view.stateObj}
    ></ha-state-icon>`;

    if (this._config.layout === "row") {
      return html`
        <ha-card class="row ${view.on ? "on" : ""}" @click=${this._moreInfo}>
          ${icon}
          <div class="text">
            <span class="name">${name}</span>
            <span class="status">${this._status(view)}</span>
          </div>
          <div class="controls">${controls}</div>
          ${this._renderMoodPopover(view)}
        </ha-card>
      `;
    }
    return html`
      <ha-card class="tile ${view.on ? "on" : ""}" @click=${this._moreInfo}>
        <div class="head">${icon}<span class="name">${name}</span></div>
        <span class="status">${this._status(view)}</span>
        <div class="controls ${this._crowded(view) ? "crowded" : ""}">${controls}</div>
        ${this._renderMoodPopover(view)}
      </ha-card>
    `;
  }

  /** Switch, slider and mood button all at once. */
  private _crowded(view: LightView): boolean {
    return (
      this._config!.controls === "both" && view.dimmable && this._config!.show_moods !== false && view.moods.length > 0
    );
  }

  private _renderControls(view: LightView) {
    const stop = (fn: () => void) => (ev: Event) => {
      ev.stopPropagation();
      fn();
    };
    const wanted = this._config!.controls ?? "toggle";
    // A slider needs a dimmable light; fall back to the switch otherwise.
    const slider = view.dimmable && wanted !== "toggle";
    const toggle = wanted !== "slider" || !view.dimmable;
    const moods = this._config!.show_moods !== false && view.moods.length > 0;
    const value = this._dragging ?? view.brightness ?? 0;
    return html`
      ${toggle
        ? html`<button
            class="switch ${view.on ? "on" : ""}"
            role="switch"
            aria-checked=${view.on ? "true" : "false"}
            aria-label=${view.on ? this._t("lc_on") : this._t("lc_off")}
            ?disabled=${!view.available}
            @click=${stop(() => this._toggle(view))}
          >
            <span class="knob"></span>
          </button>`
        : nothing}
      ${slider
        ? html`<div class="slider ${view.on ? "on" : ""}" @click=${(ev: Event) => ev.stopPropagation()}>
            <div class="slider-fill" style=${`width: ${value}%`}></div>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              .value=${String(value)}
              aria-label=${this._t("lc_brightness")}
              ?disabled=${!view.available}
              @input=${(ev: Event) => (this._dragging = Number((ev.target as HTMLInputElement).value))}
              @change=${(ev: Event) => {
                const pct = Number((ev.target as HTMLInputElement).value);
                this._dragging = undefined;
                if (pct <= 0) this._call("turn_off");
                else this._call("turn_on", { brightness_pct: brightnessPct(pct) });
              }}
            />
            <span class="slider-label">${value} %</span>
          </div>`
        : nothing}
      ${moods
        ? html`<button
            class="moods"
            aria-haspopup="listbox"
            aria-label=${this._t("lc_moods")}
            ?disabled=${!view.available}
            @click=${(ev: Event) => this._openMoods(ev)}
          >
            ${MOODS_ICON}<ha-icon icon="mdi:chevron-down"></ha-icon>
          </button>`
        : nothing}
    `;
  }

  private _renderMoodPopover(view: LightView) {
    if (!view.moods.length) return nothing;
    return html`<div class="mood-popover" popover="auto" role="listbox" aria-label=${this._t("lc_moods")}>
      ${view.moods.map(
        (mood) => html`<button
          class="mood ${mood === view.mood ? "selected" : ""}"
          role="option"
          aria-selected=${mood === view.mood ? "true" : "false"}
          @click=${(ev: Event) => {
            ev.stopPropagation();
            this._selectMood(view, mood);
          }}
        >
          ${mood}
        </button>`,
      )}
    </div>`;
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
      /* Loxone's light yellow, with a soft glow for a light that is on. */
      --lx-light: #f7d21e;
      --lx-surface: var(--secondary-background-color, rgba(127, 127, 127, 0.18));
    }
    ha-card {
      box-sizing: border-box;
      height: 100%;
      cursor: pointer;
      overflow: hidden;
    }
    button {
      font: inherit;
      color: inherit;
    }
    .icon {
      flex: none;
      --mdc-icon-size: 26px;
      color: var(--secondary-text-color);
      transition:
        color 0.2s ease,
        filter 0.2s ease;
    }
    .icon.on {
      color: var(--lx-light);
      filter: drop-shadow(0 0 6px color-mix(in srgb, var(--lx-light) 70%, transparent));
    }
    .name {
      font-size: 0.85em;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .status {
      font-weight: 700;
      color: var(--primary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }

    /* Tile: 6 columns x 2 rows. */
    .tile {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 10px 12px;
    }
    .tile .head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .tile .controls {
      margin-top: auto;
    }

    /* Row: 12 columns x 1 row. */
    .row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 0 8px 0 14px;
    }
    .row .text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }

    .controls {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    /* The Loxone switch: an upright pill, yellow when on. */
    .switch {
      all: unset;
      box-sizing: border-box;
      flex: none;
      width: 36px;
      height: 40px;
      border-radius: 8px;
      background: var(--lx-surface);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .switch .knob {
      width: 12px;
      height: 28px;
      border-radius: 6px;
      border: 2px solid var(--primary-text-color);
      box-sizing: border-box;
      transition:
        background 0.2s ease,
        border-color 0.2s ease;
    }
    .switch.on .knob {
      background: var(--lx-light);
      border-color: var(--lx-light);
      box-shadow: 0 0 8px color-mix(in srgb, var(--lx-light) 60%, transparent);
    }

    /* The mood list button: three circles and a chevron. */
    .moods {
      all: unset;
      box-sizing: border-box;
      flex: none;
      height: 40px;
      padding: 0 6px 0 10px;
      border-radius: 8px;
      background: var(--lx-surface);
      display: flex;
      align-items: center;
      gap: 2px;
      cursor: pointer;
      color: var(--primary-text-color);
      --mdc-icon-size: 18px;
    }
    .moods svg {
      width: 22px;
      height: 22px;
    }
    .switch:focus-visible,
    .moods:focus-visible,
    .mood:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .switch:disabled,
    .moods:disabled {
      opacity: 0.4;
      cursor: default;
    }

    /* Dimmer slider, filled in yellow up to the brightness. */
    .slider {
      position: relative;
      flex: 1;
      min-width: 0;
      height: 40px;
      border-radius: 8px;
      background: var(--lx-surface);
      overflow: hidden;
    }
    .row .controls {
      flex: none;
    }
    .row .slider {
      flex: none;
      width: 140px;
    }
    .slider-fill {
      position: absolute;
      inset: 0 auto 0 0;
      background: color-mix(in srgb, var(--lx-light) 55%, transparent);
      transition: width 0.15s ease;
    }
    .slider:not(.on) .slider-fill {
      background: color-mix(in srgb, var(--primary-text-color) 12%, transparent);
    }
    .slider input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      opacity: 0;
      cursor: pointer;
    }
    /* A narrow tile with switch, slider and moods has no room for the number. */
    .tile .controls.crowded .slider-label {
      display: none;
    }
    .slider-label {
      position: absolute;
      right: 10px;
      top: 50%;
      transform: translateY(-50%);
      font-size: 0.85em;
      color: var(--primary-text-color);
      pointer-events: none;
    }

    /* Mood menu: a popover in the top layer, so the grid cannot clip it. */
    .mood-popover {
      position: fixed;
      inset: auto;
      margin: 0;
      min-width: 180px;
      max-height: 60vh;
      overflow-y: auto;
      padding: 4px;
      border-radius: 10px;
      border: 1px solid var(--divider-color);
      background: var(--card-background-color, #fff);
      color: var(--primary-text-color);
      box-shadow: var(--ha-card-box-shadow, 0 4px 16px rgba(0, 0, 0, 0.3));
    }
    .mood-popover:popover-open {
      display: flex;
      flex-direction: column;
    }
    .mood {
      all: unset;
      padding: 10px 12px;
      border-radius: 6px;
      cursor: pointer;
    }
    .mood:hover,
    .mood.selected {
      background: var(--lx-surface);
    }
    .mood.selected {
      font-weight: 700;
    }
    .missing {
      padding: 16px;
      color: var(--secondary-text-color);
    }
  `;
}
