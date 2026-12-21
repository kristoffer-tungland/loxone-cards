import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { localize, type StringKey } from "../localize";
import { GridSnapper } from "../grid";
import { composeName, type NameConfig } from "../name";
import { Pager, pagerStyles } from "../pager";
import { closedByButton, showFrom } from "../popover";
import { RowSize, TapHold, rowSizeStyles } from "../row-size";
import type { HomeAssistant, LovelaceCardConfig } from "../types";
import {
  LIGHT_CONTROLLER_MODEL,
  buildLightView,
  circuitNames,
  findCircuits,
  hsFromPoint,
  kelvinFromY,
  kelvinToRgb,
  pointFromHs,
  stepBrightness,
  yFromKelvin,
  type LightView,
} from "./model";
import { closeMoodMenu, moodStyles, openMoodMenu, renderMoodButton, renderMoodMenu } from "./moods";
import { withScenes, type SceneConfig } from "./scenes";
import { renderSlider, sliderStyles } from "./slider";
import { renderSwitch, switchStyles } from "./switch";

export const LC_CARD_TAG = "loxone-light-controller-card";
export const LC_EDITOR_TAG = "loxone-light-controller-card-editor";

/** Several presses on a sun make one change. */
const STEP_MS = 400;
/** Then the new value stands until the light has had time to report back. */
const SETTLE_MS = 1500;

export type LightControls = "toggle" | "slider" | "both";

export interface LightControllerCardConfig extends LovelaceCardConfig, SceneConfig {
  entity?: string;
  /** A string or composed parts, like the built-in cards (default: the area). */
  name?: NameConfig;
  /**
   * `tile` (like the Loxone favourites), `row` (like a Loxone room list) or
   * `full` (the controller's page: moods, and a page with the light circuits).
   */
  layout?: "tile" | "row" | "full";
  /** The switch, a dimmer slider, or both. The slider needs a dimmable light. */
  controls?: LightControls;
  show_moods?: boolean;
  /** Full layout: `individual` shows only the page of the individual lights. */
  page?: "moods" | "individual";
}

export class LoxoneLightControllerCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    back: { attribute: false },
    _config: { state: true },
    _drag: { state: true },
    _page: { state: true },
    _colorFor: { state: true },
    _wheel: { state: true },
    _pickerMode: { state: true },
    _kelvin: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view); the sizes are fixed rows. */
  layout?: string;
  /** Set by a card this one is opened in: the individual lights get a back button that calls it. */
  back?: () => void;
  private _config?: LightControllerCardConfig;
  /** Brightness per light while its slider is dragged, before the light reports back. */
  private _drag: Record<string, number> = {};
  /** The full layout's page: the moods, or the light circuits. */
  private _page: "moods" | "circuits" = "moods";
  /** The circuit whose colour picker is open. */
  private _colorFor: string | null = null;
  /** Hue and saturation while the colour wheel is dragged. */
  private _wheel: [number, number] | null = null;
  /** The colour picker shows the colour wheel or the white circle. */
  private _pickerMode: "color" | "white" = "color";
  /** White temperature while the white circle is dragged. */
  private _kelvin: number | null = null;
  private _grid = new GridSnapper(this);
  private _rowSize = new RowSize(this);
  private _press = new TapHold();
  private _stepTimer?: number;
  private _pager = new Pager(this, {
    card: "ha-card.full",
    body: ".full-body",
    items: ".mood-row, .section-title, .section-sub, .circuit-row",
    pinned: [".big-status", ".big-light", ".room", ".master"],
    heading: ".section-title, .section-sub",
    action: { part: ".footer", render: () => this._renderMore() },
  });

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
    this._page = config.page === "individual" ? "circuits" : "moods";
  }

  getCardSize(): number {
    if (this._config?.layout === "full") return 8;
    return this._config?.layout === "row" ? 1 : 2;
  }

  getGridOptions() {
    // The same cells as the built-in cards: a tile card is one row full width
    // or 6 x 2 with a feature; the full page is 12 wide and follows its content.
    if (this._config?.layout === "full") return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
    return this._config?.layout === "row"
      ? { columns: 12, rows: 1, min_columns: 3, min_rows: 1 }
      : { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._grid.disconnect();
    this._press.cancel();
    window.clearTimeout(this._stepTimer);
    this._drag = {};
  }

  protected willUpdate(): void {
    this._pager.show(this._page);
  }

  protected updated(): void {
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    // The full page follows its content; in a sections view it ends on a grid line.
    this._grid.update(
      this.shadowRoot?.querySelector<HTMLElement>("ha-card.full"),
      this.shadowRoot?.querySelector<HTMLElement>(".full-body"),
    );
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    const id = this._config?.entity;
    if (!old || !id || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    // The full page also shows the circuits.
    const ids = this._config?.layout === "full" ? [id, ...findCircuits(this.hass, id)] : [id];
    if (this._config?.mood_source === "scenes") {
      ids.push(...(this._view(this.hass)?.scenes?.values() ?? []));
      // A scene may be new, gone or moved to another area.
      if (old.entities !== this.hass.entities) return true;
    }
    return ids.some((entity) => old.states[entity] !== this.hass!.states[entity]);
  }

  private _view(hass: HomeAssistant): LightView | undefined {
    const view = this._config?.entity ? buildLightView(hass, this._config.entity) : undefined;
    return view && withScenes(hass, view, this._config!);
  }

  private _t(key: StringKey): string {
    return localize(this.hass, key);
  }

  private _moreInfo(entityId = this._config?.entity): void {
    if (!entityId) return;
    this.dispatchEvent(
      new CustomEvent("hass-more-info", {
        detail: { entityId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private _call(service: string, data: Record<string, unknown> = {}, entityId = this._config!.entity): void {
    this.hass?.callService?.("light", service, { entity_id: entityId, ...data });
  }

  private _toggle(view: LightView): void {
    this._dropStep(view.entityId);
    // Off switches the controller to its "Off" mood; on starts its default mood.
    this._call(view.on ? "turn_off" : "turn_on");
  }

  /** The smallest row is the light's button; hold it for more-info. */
  private _tapRow(view: LightView): void {
    if (this._rowSize.isButton && view.available) this._toggle(view);
    else this._moreInfo();
  }

  private _selectMood(view: LightView, mood: string): void {
    closeMoodMenu(this.shadowRoot);
    const scene = view.scenes?.get(mood);
    if (scene) {
      this._dropStep(view.entityId);
      this.hass?.callService?.("scene", "turn_on", { entity_id: scene });
      return;
    }
    if (mood === view.mood) return;
    this._dropStep(view.entityId);
    this._call("turn_on", { effect: mood });
  }

  private _openMoods(ev: Event): void {
    ev.stopPropagation();
    openMoodMenu(ev.currentTarget as HTMLElement, this.shadowRoot);
  }

  /** Mood, or on / off with the brightness for a circuit. */
  private _status(view: LightView, withBrightness = true): string {
    const brightness = this._drag[view.entityId] ?? view.brightness;
    const pct = withBrightness && view.on && brightness !== null ? `${brightness} %` : null;
    // A controller shows its mood, with the master brightness when on.
    if (view.mood) return pct ? `${view.mood} · ${pct}` : view.mood;
    if (!view.on) return this._t("lc_off");
    return pct ?? this._t("lc_on");
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const view = this._view(this.hass);
    if (!view) {
      return html`<ha-card><div class="missing">${this._t("lc_missing")}</div></ha-card>`;
    }
    const name = composeName(this.hass, view.entityId, this._config.name, () =>
      String(view.stateObj.attributes.friendly_name ?? view.entityId),
    );
    const parts = this._parts(view);
    const icon = html`<ha-state-icon
      class="icon ${view.on ? "on" : ""}"
      .hass=${this.hass}
      .stateObj=${view.stateObj}
    ></ha-state-icon>`;

    if (this._config.layout === "full") return this._renderFull(view, name);
    if (this._config.layout === "row") {
      // Row: text, then slider, switch to its right, and the mood button last.
      return html`
        <ha-card
          class="row ${view.on ? "on" : ""}"
          @pointerdown=${() => this._press.down(this._rowSize.isButton ? () => this._moreInfo() : undefined)}
          @pointerup=${this._press.cancel}
          @pointercancel=${this._press.cancel}
          @pointerleave=${this._press.cancel}
          @contextmenu=${this._press.contextmenu}
          @click=${() => this._press.click(() => this._tapRow(view))}
        >
          ${icon}
          <div class="text">
            <span class="name">${name}</span>
            <span class="status">${this._status(view, !parts.slider || !parts.toggle || !parts.moods)}</span>
          </div>
          <div class="controls">
            ${parts.slider ? this._renderSlider(view) : nothing}
            ${parts.toggle ? this._renderSwitch(view) : nothing}
            ${parts.moods ? this._renderMoodButton(view) : nothing}
          </div>
          ${this._renderMoodPopover(view)}
        </ha-card>
      `;
    }
    // Tile: the mood button next to the mood; at the bottom the slider fills
    // the space left of a right-aligned switch (or the whole width alone).
    return html`
      <ha-card class="tile ${view.on ? "on" : ""}" @click=${() => this._moreInfo()}>
        <div class="head">${icon}<span class="name">${name}</span></div>
        <div class="mood-line">
          <span class="status">${this._status(view)}</span>
          ${parts.moods ? this._renderMoodButton(view) : nothing}
        </div>
        <div class="bottom">
          ${parts.slider ? this._renderSlider(view) : nothing}
          ${parts.toggle ? this._renderSwitch(view) : nothing}
        </div>
        ${this._renderMoodPopover(view)}
      </ha-card>
    `;
  }

  /** Which controls the card shows; a slider needs a dimmable light. */
  private _parts(view: LightView): { toggle: boolean; slider: boolean; moods: boolean } {
    const wanted = this._config!.controls ?? "toggle";
    return {
      slider: view.dimmable && wanted !== "toggle",
      toggle: wanted !== "slider" || !view.dimmable,
      moods: this._config!.show_moods !== false && view.moods.length > 0,
    };
  }

  private _renderSwitch(view: LightView) {
    return this._switchFor(view.on, view.available, () => this._toggle(view));
  }

  /** A switch whose knob slides right when on and left when off. */
  private _switchFor(on: boolean, available: boolean, toggle: () => void, label?: string) {
    return renderSwitch(on, available, label ?? this._t(on ? "lc_on" : "lc_off"), toggle);
  }

  private _renderSlider(view: LightView) {
    return this._sliderFor(view.entityId, view.brightness, view.on, view.available);
  }

  /** A dimmer slider for any light: the controller's master brightness or a circuit. */
  private _sliderFor(entityId: string, brightness: number | null, on: boolean, available: boolean, label = this._t("lc_brightness")) {
    const value = this._drag[entityId] ?? brightness ?? 0;
    return renderSlider({
      value,
      on,
      available,
      label,
      drag: (pct) => {
        // The slider takes over from a step not sent yet.
        if (entityId === this._config?.entity) window.clearTimeout(this._stepTimer);
        this._drag = { ...this._drag, [entityId]: pct };
      },
      release: (service, data) => {
        this._endDrag(entityId);
        this._call(service, data, entityId);
      },
    });
  }

  private _renderMoodButton(view: LightView) {
    return renderMoodButton(this._t("lc_moods"), !view.available, (ev) => this._openMoods(ev));
  }

  // --- Full layout: the controller's page ----------------------------------------

  private _renderFull(view: LightView, name: string) {
    return html`
      <ha-card class="full ${view.on ? "on" : ""}" @pointerdown=${this._pager.pointerdown} @pointerup=${this._pager.pointerup} @click=${this._pager.click}>
        <div class="full-body">
          ${this._page === "circuits" ? this._renderCircuitsPage(view, name) : this._renderMoodsPage(view, name)}
        </div>
        ${this._renderColorPopover()}
        ${this._pager.template()}
      </ha-card>
    `;
  }

  /** Moods page: the light button, the master brightness and the moods. */
  private _renderMoodsPage(view: LightView, name: string) {
    const circuits = findCircuits(this.hass!, view.entityId);
    return html`
      <div class="room" @click=${() => this._moreInfo()}>${name}</div>
      <button
        class="big-light ${view.on ? "on" : ""}"
        role="switch"
        aria-checked=${view.on ? "true" : "false"}
        aria-label=${name}
        ?disabled=${!view.available}
        @click=${() => this._toggle(view)}
      >
        <ha-state-icon class="icon ${view.on ? "on" : ""}" .hass=${this.hass} .stateObj=${view.stateObj}></ha-state-icon>
      </button>
      <div class="big-status">${this._status(view, false)}</div>
      ${view.dimmable ? this._renderMaster(view) : nothing}
      ${view.moods.length
        ? html`<div class="mood-list" role="listbox" aria-label=${this._t("lc_moods")}>
            ${view.moods.map((mood) => {
              const selected = mood === view.mood;
              return html`<button
                class="mood-row ${selected ? "selected" : ""}"
                role="option"
                aria-selected=${selected ? "true" : "false"}
                ?disabled=${!view.available}
                @click=${() => this._selectMood(view, mood)}
              >
                <span class="radio">${selected ? html`<ha-icon icon="mdi:check"></ha-icon>` : nothing}</span>
                <span class="mood-name">${mood}</span>
              </button>`;
            })}
          </div>`
        : nothing}
      ${circuits.length
        ? html`<div class="footer">
            ${this._renderMore()}
          </div>`
        : nothing}
    `;
  }

  private _renderMore() {
    return html`<button class="more" @click=${() => (this._page = "circuits")}>
      ${this._t("lc_circuits_open")}<ha-icon icon="mdi:chevron-right"></ha-icon>
    </button>`;
  }

  /** Circuits page: the master brightness in the bar with the back button, and every light circuit. */
  private _renderCircuitsPage(view: LightView, name: string) {
    const ids = findCircuits(this.hass!, view.entityId);
    const names = circuitNames(this.hass!, ids);
    const mood = view.mood ?? "";
    const { value, on } = this._master(view);
    const back = this._config!.page === "individual" ? this.back : () => (this._page = "moods");
    return html`
      <div class="page-head">
        ${back
          ? html`<button class="back" aria-label=${this._t("lc_back")} @click=${() => back()}>
              <ha-icon icon="mdi:chevron-left"></ha-icon>
            </button>`
          : nothing}
        <div class="page-text">
          <span class="page-title">${name}</span>
          <span class="page-value">${!on ? this._t("lc_off") : value !== null ? `${value} %` : this._t("lc_on")}</span>
        </div>
        ${view.dimmable ? this._renderSunSlider(view) : nothing}
      </div>
      ${ids.length
        ? html`<div class="section-title">${this._t("lc_circuits")}</div>
            ${view.mood ? html`<div class="section-sub">${localize(this.hass, "lc_circuits_mood", { mood })}</div>` : nothing}
            <div class="circuits">${ids.map((id, i) => this._renderCircuit(id, names[i]))}</div>`
        : nothing}
    `;
  }

  /** A press on a sun: a small step, sent after a short pause. */
  private _stepMaster(view: LightView, direction: 1 | -1): void {
    const id = view.entityId;
    const pct = stepBrightness(this._drag[id] ?? view.brightness ?? 0, direction);
    this._drag = { ...this._drag, [id]: pct };
    window.clearTimeout(this._stepTimer);
    this._stepTimer = window.setTimeout(() => {
      this._call("turn_on", { brightness_pct: pct }, id);
      this._stepTimer = window.setTimeout(() => this._endDrag(id), SETTLE_MS);
    }, STEP_MS);
  }

  /** A mood or the switch replaces a step that is not sent yet. */
  private _dropStep(entityId: string): void {
    window.clearTimeout(this._stepTimer);
    this._endDrag(entityId);
  }

  /** Back to the brightness the light reports. */
  private _endDrag(entityId: string): void {
    const { [entityId]: _released, ...rest } = this._drag;
    this._drag = rest;
  }

  /** The controller's own brightness, or the one being set. */
  private _master(view: LightView): { value: number | null; on: boolean } {
    const pending = this._drag[view.entityId];
    return { value: pending ?? view.brightness, on: view.on || pending > 0 };
  }

  /** The master brightness's slider, between two suns that step it. */
  private _renderSunSlider(view: LightView) {
    const { value, on } = this._master(view);
    const sun = (direction: 1 | -1) => html`<button
      class="sun ${direction > 0 ? "big" : ""}"
      aria-label=${this._t(direction > 0 ? "lc_brighter" : "lc_dimmer")}
      ?disabled=${!view.available || (direction > 0 ? on && value === 100 : !on || (value ?? 0) <= 1)}
      @click=${() => this._stepMaster(view, direction)}
    >
      <ha-icon icon="mdi:white-balance-sunny"></ha-icon>
    </button>`;
    return html`<div class="sun-slider">
      ${sun(-1)}${this._sliderFor(view.entityId, view.brightness, on, view.available, this._t("lc_master"))}${sun(1)}
    </div>`;
  }

  /** Master brightness on the moods page: a named box with its value. */
  private _renderMaster(view: LightView) {
    const { value, on } = this._master(view);
    return html`<div class="circuit master">
      <div class="circuit-head">
        <span class="circuit-name">${this._t("lc_master")}</span>
        <span class="circuit-value">${on && value !== null ? `${value} %` : this._t("lc_off")}</span>
      </div>
      ${this._renderSunSlider(view)}
    </div>`;
  }

  /** A circuit, laid out like the row card: icon, name over status, slider and switch. */
  private _renderCircuit(entityId: string, name: string) {
    const circuit = buildLightView(this.hass!, entityId);
    if (!circuit) return nothing;
    const value = this._drag[entityId] ?? circuit.brightness;
    const status = !circuit.on ? this._t("lc_off") : value !== null ? `${value} %` : this._t("lc_on");
    const colour = circuit.color.hs || circuit.color.temp;
    // A colour light shows its colour button where other circuits show their icon.
    return html`<div class="circuit-row" @click=${() => this._moreInfo(entityId)}>
      ${colour
        ? this._renderSwatch(circuit, name)
        : html`<ha-state-icon class="icon ${circuit.on ? "on" : ""}" .hass=${this.hass} .stateObj=${circuit.stateObj}></ha-state-icon>`}
      <div class="text">
        <span class="name">${name}</span>
        <span class="status">${status}</span>
      </div>
      <div class="controls">
        ${circuit.dimmable ? this._sliderFor(entityId, circuit.brightness, circuit.on, circuit.available) : nothing}
        ${this._switchFor(
          circuit.on,
          circuit.available,
          () => this._call(circuit.on ? "turn_off" : "turn_on", {}, entityId),
          name,
        )}
      </div>
    </div>`;
  }


  /** The current colour of a light as CSS, for its swatch. */
  private _swatchColor(circuit: LightView): string {
    const { rgb, kelvin } = circuit.color;
    if (!circuit.on) return "transparent";
    if (rgb) return `rgb(${rgb.join(", ")})`;
    if (kelvin) return `rgb(${kelvinToRgb(kelvin).join(", ")})`;
    return "var(--lx-light)";
  }

  /** A round swatch with the light's colour; it opens the colour picker. */
  private _renderSwatch(circuit: LightView, name: string) {
    return html`<button
      class="swatch ${circuit.on ? "on" : ""}"
      style=${`--swatch: ${this._swatchColor(circuit)}`}
      aria-haspopup="dialog"
      aria-label=${`${this._t("lc_color")}: ${name}`}
      ?disabled=${!circuit.available}
      @click=${(ev: Event) => this._openColor(ev, circuit.entityId)}
    ></button>`;
  }

  private async _openColor(ev: Event, entityId: string): Promise<void> {
    ev.stopPropagation();
    const button = ev.currentTarget as HTMLElement;
    if (closedByButton(button, this.shadowRoot?.querySelector<HTMLElement>(".color-popover"))) return;
    this._colorFor = entityId;
    this._wheel = null;
    this._kelvin = null;
    const color = buildLightView(this.hass!, entityId)?.color;
    this._pickerMode = color && (color.white || !color.hs) && color.temp ? "white" : "color";
    await this.updateComplete;
    const popover = this.shadowRoot?.querySelector<HTMLElement>(".color-popover");
    if (!popover?.showPopover) return;
    const rect = button.getBoundingClientRect();
    popover.style.left = `${Math.round(rect.left)}px`;
    popover.style.top = `${Math.round(rect.bottom + 4)}px`;
    showFrom(button, popover);
    // Open from the button's left edge, kept on screen.
    const menu = popover.getBoundingClientRect();
    if (menu.right > window.innerWidth - 8) {
      popover.style.left = `${Math.max(8, Math.round(window.innerWidth - menu.width - 8))}px`;
    }
    if (menu.bottom > window.innerHeight - 8) {
      popover.style.top = `${Math.max(8, Math.round(rect.top - menu.height - 4))}px`;
    }
  }

  /** Hue and saturation under the pointer on the colour wheel. */
  private _wheelAt(ev: PointerEvent): [number, number] {
    const wheel = ev.currentTarget as HTMLElement;
    const rect = wheel.getBoundingClientRect();
    const radius = rect.width / 2;
    return hsFromPoint(ev.clientX - rect.left - radius, ev.clientY - rect.top - radius, radius);
  }

  /** Colour picker for an RGBW circuit: a hue/saturation wheel and a white slider. */
  /** White temperature under the pointer in the white circle. */
  private _whiteAt(ev: PointerEvent, minKelvin: number, maxKelvin: number): number {
    const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    return kelvinFromY(ev.clientY - rect.top, rect.height, minKelvin, maxKelvin);
  }

  /**
   * Colour picker for an RGBW circuit, as in the Loxone app: one circle that
   * is either the colour wheel or the white circle (cold at the top, warm at
   * the bottom), with a round button at its corner to switch between them.
   */
  private _renderColorPopover() {
    const id = this._colorFor;
    const circuit = id ? buildLightView(this.hass!, id) : undefined;
    const name = id && circuit ? circuitNames(this.hass!, [id])[0] : "";
    const color = circuit?.color;
    const mode = color && !color.hs ? "white" : color && !color.temp ? "color" : this._pickerMode;
    const canSwitch = Boolean(color?.hs && color?.temp);
    return html`<div class="color-popover" popover="auto" role="dialog" aria-label=${this._t("lc_color")}>
      ${circuit && color
        ? html`
            <div class="color-title">${name}</div>
            <div class="picker">
              ${mode === "white" ? this._renderWhiteCircle(circuit) : this._renderWheel(circuit)}
              ${canSwitch
                ? html`<button
                    class="mode-switch ${mode === "white" ? "to-color" : "to-white"}"
                    aria-label=${mode === "white" ? this._t("lc_color") : this._t("lc_white")}
                    @click=${() => (this._pickerMode = mode === "white" ? "color" : "white")}
                  ></button>`
                : nothing}
            </div>
          `
        : nothing}
    </div>`;
  }

  private _renderWheel(circuit: LightView) {
    const hs = this._wheel ?? (circuit.color.white ? null : circuit.color.hsColor);
    const [mx, my] = hs ? pointFromHs(hs[0], hs[1], 50) : [0, 0];
    return html`<div
      class="wheel"
      @pointerdown=${(ev: PointerEvent) => {
        (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
        this._wheel = this._wheelAt(ev);
      }}
      @pointermove=${(ev: PointerEvent) => {
        if (this._wheel) this._wheel = this._wheelAt(ev);
      }}
      @pointerup=${(ev: PointerEvent) => {
        const value = this._wheelAt(ev);
        this._wheel = null;
        this._call("turn_on", { hs_color: value }, circuit.entityId);
      }}
    >
      ${hs
        ? html`<span
            class="wheel-marker"
            style=${`left: ${50 + mx}%; top: ${50 + my}%; background: hsl(${hs[0]}, 100%, ${100 - hs[1] / 2}%)`}
          ></span>`
        : nothing}
    </div>`;
  }

  private _renderWhiteCircle(circuit: LightView) {
    const { minKelvin, maxKelvin } = circuit.color;
    const kelvin = this._kelvin ?? (circuit.color.white ? circuit.color.kelvin : null);
    const y = kelvin !== null ? yFromKelvin(kelvin, minKelvin, maxKelvin) : null;
    return html`<div
      class="white-circle"
      role="slider"
      aria-label=${this._t("lc_white")}
      aria-valuemin=${minKelvin}
      aria-valuemax=${maxKelvin}
      aria-valuenow=${kelvin ?? nothing}
      @pointerdown=${(ev: PointerEvent) => {
        (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
        this._kelvin = this._whiteAt(ev, minKelvin, maxKelvin);
      }}
      @pointermove=${(ev: PointerEvent) => {
        if (this._kelvin !== null) this._kelvin = this._whiteAt(ev, minKelvin, maxKelvin);
      }}
      @pointerup=${(ev: PointerEvent) => {
        const value = this._whiteAt(ev, minKelvin, maxKelvin);
        this._kelvin = null;
        this._call("turn_on", { color_temp_kelvin: value }, circuit.entityId);
      }}
    >
      ${y !== null
        ? html`<span
            class="wheel-marker"
            style=${`left: 50%; top: ${6 + y * 88}%; background: rgb(${kelvinToRgb(kelvin!).join(",")})`}
          ></span>`
        : nothing}
    </div>`;
  }


  private _renderMoodPopover(view: LightView) {
    if (!view.moods.length) return nothing;
    return renderMoodMenu(this._t("lc_moods"), view.moods, view.mood, (mood) => this._selectMood(view, mood));
  }

  static styles = [
    pagerStyles,
    sliderStyles,
    switchStyles,
    moodStyles,
    css`
    :host {
      display: block;
      height: 100%;
      /* Loxone's light yellow; only the icon of a light that is on glows. */
      --lx-light: #f7d21e;
      --lx-surface: var(--secondary-background-color, rgba(127, 127, 127, 0.18));
      /* Height of the switch and the slider (a tile uses less). */
      --lx-control: 40px;
      /* Loxone's darker inset behind the switch and the mood button. */
      --lx-control-bg: rgba(0, 0, 0, 0.3);
    }
    /* 30 % black is too heavy on a light theme. */
    :host([light-theme]) {
      --lx-control-bg: rgba(0, 0, 0, 0.08);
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
      gap: 2px;
      padding: 10px 12px;
    }
    .tile .head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .tile .mood-line {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    .tile .mood-line .status {
      flex: 1;
    }
    .tile .mood-line .moods {
      height: 30px;
    }
    .tile {
      /* Switch and slider height in a tile. */
      --lx-control: 36px;
    }
    .tile .bottom {
      margin-top: auto;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      min-width: 0;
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

    .row .controls {
      flex: none;
    }
    .row .slider {
      flex: none;
      width: 140px;
    }
    /* With the switch and the mood button as well, leave room for the mood. */
    .row .slider:has(+ .switch + .moods) {
      width: 96px;
    }
    /* Full layout: the controller's page. */
    .full {
      cursor: default;
      padding: 16px;
      /* Mood rows and circuit rows share one height. */
      --lx-row-height: 56px;
      --lx-green: #69c350;
      --lx-surface-2: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
    }
    .full .room {
      text-align: center;
      font-size: 0.9em;
      color: var(--secondary-text-color);
      cursor: pointer;
    }
    .big-light {
      all: unset;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 88px;
      height: 88px;
      margin: 12px auto 0;
      border-radius: 50%;
      background: var(--lx-surface);
      cursor: pointer;
    }
    .big-light .icon {
      --mdc-icon-size: 40px;
    }
    /* On pages: the status beside the button, to leave room for the brightness. */
    :host([paged]) .big-light {
      display: inline-flex;
      width: var(--size);
      height: var(--size);
      margin: 6px 0;
      vertical-align: top;
    }
    :host([paged]) .big-light .icon {
      --mdc-icon-size: calc(var(--size) / 2);
    }
    :host([paged]) .room {
      margin-bottom: 4px;
    }
    :host([paged]) .full-body {
      --size: clamp(44px, calc(var(--pager-room) * 0.22), 64px);
      text-align: center;
    }
    :host([paged]) .full-body > * {
      text-align: initial;
    }
    :host([paged]) .full-body > .room {
      text-align: center;
    }
    :host([paged]) .big-status {
      display: inline-flex;
      align-items: center;
      height: var(--size);
      margin: 6px 0 6px 12px;
      vertical-align: top;
    }
    .big-light:focus-visible,
    .mood-row:focus-visible,
    .more:focus-visible,
    .back:focus-visible,
    .dot:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .big-status {
      text-align: center;
      margin: 10px 0 14px;
      font-weight: 600;
      color: var(--primary-text-color);
    }
    .mood-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 12px;
    }
    .mood-row {
      all: unset;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      gap: 10px;
      height: var(--lx-row-height);
      padding: 0 14px;
      border-radius: 10px;
      background: var(--lx-surface-2);
      color: var(--primary-text-color);
      cursor: pointer;
    }
    .mood-row.selected {
      font-weight: 600;
    }
    .radio {
      flex: none;
      width: 20px;
      height: 20px;
      box-sizing: border-box;
      border-radius: 50%;
      border: 1.5px solid var(--secondary-text-color);
      display: flex;
      align-items: center;
      justify-content: center;
      --mdc-icon-size: 14px;
    }
    .mood-row.selected .radio {
      border-color: var(--lx-green);
      color: var(--lx-green);
    }
    .footer {
      display: flex;
      justify-content: flex-end;
      margin-top: 10px;
    }
    .more,
    .back {
      all: unset;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      cursor: pointer;
      color: var(--primary-text-color);
      font-size: 0.85em;
      font-weight: 600;
      text-transform: uppercase;
      padding: 6px 4px 6px 10px;
      border-radius: 8px;
    }
    .back {
      width: 36px;
      height: 36px;
      padding: 0;
      justify-content: center;
      border-radius: 50%;
      background: var(--lx-surface);
    }
    .page-head {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 12px;
      container-type: inline-size;
    }
    .page-head .back {
      flex: none;
    }
    .page-text {
      flex: 0 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    /* Beside the slider a long name is cut off, not the slider. */
    .page-text:has(+ .sun-slider) {
      max-width: 35%;
    }
    .page-title {
      font-weight: 700;
      color: var(--primary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .page-value {
      font-size: 0.85em;
      color: var(--secondary-text-color);
      white-space: nowrap;
    }
    .page-head .sun-slider {
      flex: 1;
      min-width: 0;
      margin-left: 4px;
    }
    /* No room for the suns: only the slider. */
    @container (max-width: 290px) {
      .page-head .sun-slider .sun {
        display: none;
      }
    }
    .section-title {
      margin-top: 18px;
      font-weight: 700;
      color: var(--primary-text-color);
    }
    .section-sub {
      font-size: 0.85em;
      color: var(--secondary-text-color);
      margin-bottom: 8px;
    }
    /* All circuit rows share one set of columns, so their sliders line up:
       icon, name (up to 120 px), slider (at least 64 px), switch. */
    .circuits {
      display: grid;
      grid-template-columns: auto fit-content(120px) minmax(64px, 1fr) auto;
      row-gap: 6px;
    }
    .circuit-row {
      grid-column: 1 / -1;
      display: grid;
      grid-template-columns: subgrid;
      align-items: center;
      gap: 12px;
      height: var(--lx-row-height);
      box-sizing: border-box;
      padding: 0 8px 0 14px;
      border-radius: 10px;
      background: var(--lx-surface-2);
      cursor: pointer;
    }
    .circuit-row .slider {
      grid-column: 3;
    }
    .circuit-row .switch {
      grid-column: 4;
    }
    /* Colour button: the light's colour in a ring, a hollow ring when off. */
    /* In the icon's place, the same size as the icon. */
    .swatch {
      all: unset;
      box-sizing: border-box;
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: var(--swatch);
      box-shadow:
        inset 0 0 0 2px var(--card-background-color, #1c1c1c),
        0 0 0 1.5px color-mix(in srgb, var(--primary-text-color) 35%, transparent);
      cursor: pointer;
    }
    .swatch:not(.on) {
      background:
        conic-gradient(from 90deg, #f44, #fd4, #4f4, #4ff, #44f, #f4f, #f44);
      opacity: 0.55;
    }
    .swatch:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .color-popover {
      position: fixed;
      inset: auto;
      margin: 0;
      width: 240px;
      box-sizing: border-box;
      padding: 14px;
      border-radius: 12px;
      border: 1px solid var(--divider-color);
      background: var(--card-background-color, #fff);
      color: var(--primary-text-color);
      box-shadow: var(--ha-card-box-shadow, 0 4px 16px rgba(0, 0, 0, 0.3));
    }
    .color-popover:popover-open {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .color-title {
      font-weight: 600;
    }
    /* Hue around the wheel (0 deg on the right, clockwise), white in the middle. */
    .wheel {
      position: relative;
      width: 100%;
      aspect-ratio: 1;
      border-radius: 50%;
      background:
        radial-gradient(closest-side, #fff, rgba(255, 255, 255, 0)),
        conic-gradient(from 90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
      cursor: crosshair;
      touch-action: none;
    }
    .wheel-marker {
      position: absolute;
      width: 20px;
      height: 20px;
      margin: -10px 0 0 -10px;
      border-radius: 50%;
      border: 3px solid #fff;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.4);
      pointer-events: none;
    }
    .picker {
      position: relative;
    }
    /* White as in the Loxone app: cold blue at the top, warm yellow at the bottom. */
    .white-circle {
      position: relative;
      width: 100%;
      aspect-ratio: 1;
      border-radius: 50%;
      background: linear-gradient(to bottom, #4aa8f2 0%, #bfe0fb 25%, #fff 42%, #fff 62%, #fbe7a4 80%, #f6d24a 100%);
      cursor: crosshair;
      touch-action: none;
    }
    /* The corner button shows the other mode: a rainbow to go to colour, the
       white gradient to go to white. */
    .mode-switch {
      all: unset;
      position: absolute;
      right: -4px;
      bottom: -4px;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      box-shadow:
        inset 0 0 0 3px var(--card-background-color, #1c1c1c),
        0 0 0 1px color-mix(in srgb, var(--primary-text-color) 25%, transparent);
      cursor: pointer;
    }
    .mode-switch.to-color {
      background: conic-gradient(from 90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
    }
    .mode-switch.to-white {
      background: linear-gradient(to bottom, #4aa8f2, #fff 45%, #fff 55%, #f6d24a);
    }
    .mode-switch:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .circuit-row .text {
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .circuit-row .controls {
      display: contents;
    }
    .circuit-row .slider {
      justify-self: end;
      width: 100%;
      max-width: 140px;
    }

    .circuit {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--lx-surface-2);
    }
    .circuit-head {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 28px;
    }
    .circuit .icon.small {
      --mdc-icon-size: 22px;
      cursor: pointer;
    }
    .circuit-name {
      flex: 1;
      min-width: 0;
      color: var(--primary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
    }
    :host([paged]) .master .circuit-head {
      min-height: 20px;
      margin-top: -2px;
    }
    :host([paged]) .circuit.master {
      padding-top: 8px;
      padding-bottom: 8px;
    }
    .master .circuit-name {
      cursor: default;
    }
    .circuit-value {
      font-size: 0.85em;
      color: var(--secondary-text-color);
    }
    /* The round switch of a circuit, yellow when on. */
    .dot {
      all: unset;
      flex: none;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--lx-surface);
      box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--primary-text-color) 30%, transparent);
      cursor: pointer;
    }
    .dot.on {
      background: var(--lx-light);
      box-shadow: none;
    }
    .sun-slider {
      display: flex;
      align-items: center;
      gap: 10px;
      color: var(--secondary-text-color);
    }
    .sun-slider .sun {
      all: unset;
      box-sizing: border-box;
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      /* Room for a finger, without moving the icon. */
      width: 36px;
      height: 40px;
      margin: 0 -9px;
      border-radius: 10px;
      cursor: pointer;
      --mdc-icon-size: 18px;
    }
    .sun-slider .sun.big {
      margin: 0 -5px;
    }
    .sun-slider .sun:active:not(:disabled) {
      color: var(--lx-light);
    }
    .sun-slider .sun:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .sun-slider .sun:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .sun-slider .sun.big {
      --mdc-icon-size: 26px;
    }
    .sun-slider .slider {
      flex: 1;
    }

    .missing {
      padding: 16px;
      color: var(--secondary-text-color);
    }
  `,
    rowSizeStyles,
    css`
      /* The smallest row shows one line. */
      :host([row-size="xs"]) .row .status {
        display: none;
      }
    `,
  ];
}
