import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { ActivityLog, activityLogStyles } from "../activity-log/log";
import type { ServiceCall } from "../control/model";
import { ColorPage, colorOf, colorPageStyles } from "./color-page";
import { circuitCall, circuitView, lightCircuitNames, lightCircuits } from "./circuits";
import { MASTER, isListed, masterCall, masterColor, masterView, running, stripes } from "./colors";
import { ControlNotes, notesStyles } from "../notes/notes";
import { dialogButton, dialogPageChanged, type DialogPage } from "../dialog/dialog";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { localize, type StringKey } from "../localize";
import { GridSnapper } from "../grid";
import { composeName, type NameConfig } from "../name";
import { Pager, pagerStyles } from "../pager";
import { iconStyles } from "../icon-size";
import { narrowTileStyles, tileTextStyles } from "../tile-text";
import { entityIcon } from "../loxone-icon";
import { RowSize, TapHold, rowSizeStyles } from "../row-size";
import type { HomeAssistant, LovelaceCardConfig } from "../types";
import {
  LIGHT_CONTROLLER_MODEL,
  buildLightView,
  moodText,
  findCircuits,
  hasFullPage,
  kelvinToRgb,
  stepBrightness,
  type LightView,
} from "./model";
import { FEW_MOODS, fewMoods, loxoneMoods, type Mood } from "./mood-edit";
import { MoodEditor, moodEditorStyles } from "./mood-editor";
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
   * `full` (the controller's page: brightness, moods and light circuits).
   */
  layout?: "tile" | "row" | "full";
  /** The switch, a dimmer slider, or both. The slider needs a dimmable light. */
  controls?: LightControls;
  show_moods?: boolean;
  /** Full layout: save the light as a mood and edit the moods (default; needs PyLoxone 0.15.0). */
  edit_moods?: boolean;
  /** Full layout: `individual` shows only the page of the individual lights. */
  page?: "moods" | "individual";
  /** Full layout: the button for the control's activity log (default; needs PyLoxone 0.15.0). */
  activity_log?: boolean;
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
}

export class LoxoneLightControllerCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    back: { attribute: false },
    _config: { state: true },
    _drag: { state: true },
    _page: { state: true },
    _allMoods: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view); the sizes are fixed rows. */
  layout?: string;
  /** Set by a card this one is opened in: it gets a back button that calls it. */
  back?: () => void;
  private _config?: LightControllerCardConfig;
  /** Brightness per light while its slider is dragged, before the light reports back. */
  private _drag: Record<string, number> = {};
  /** The full layout's page: the light, all moods to edit, one of them (or a new one), or the colour of a light. */
  private _page: "main" | "edit" | "mood" | "colors" = "main";
  private _colors = new ColorPage(this, {
    entity: () => this._config!.entity!,
    view: (id) => this._colorView(id),
    set: (id, data) => this._callCircuit("turn_on", data, id),
    call: (call) => this._send(call),
    started: () => this._touched(),
    close: () => this._go(this._colorFrom),
    turned: () => {
      this.requestUpdate();
      dialogPageChanged(this);
    },
  });
  /** Where the page for a colour was opened. */
  private _colorFrom: "main" | "mood" = "main";
  /** Every mood is in view, not only the first ones. */
  private _allMoods = false;
  /** Where the page for one mood was opened. */
  private _moodFrom: "main" | "edit" = "main";
  private _editor = new MoodEditor(
    this,
    () => this._config?.entity,
    () => this._go(this._moodFrom),
  );
  readonly log = new ActivityLog(this, () => (this._config?.activity_log === false ? undefined : this._config?.entity));
  private _notes = new ControlNotes(this, () => (this._config?.layout === "full" ? this._config.entity : undefined));
  private _grid = new GridSnapper(this);
  private _rowSize = new RowSize(this);
  private _press = new TapHold();
  private _full = new FullCard(this);
  private _stepTimer?: number;
  private _pager = new Pager(this, {
    card: "ha-card.full",
    body: ".full-body",
    items: ".mood-tile, .mood-all, .edit-tile, .edit-option, .section-head, .section-sub, .circuit-row, .presence, .control-note, .cx-block, .cx-tile, .cx-tiles + .cx-hint",
    pinned: [".edit-field", ".room", ".no-contact", ".light-bar", ".cx-tabs"],
    heading: ".section-head, .section-sub",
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
    if (config.entity !== this._config?.entity) this._editor.reset();
    this._config = { layout: "tile", controls: "toggle", show_moods: true, ...config };
    this._page = "main";
    this._allMoods = false;
  }

  getCardSize(): number {
    if (this._config?.layout === "full") return 10;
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
    this._page = "main";
    this._allMoods = false;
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
    if (this._full.active || !changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    const id = this._config?.entity;
    if (!old || !id || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes || old.services !== this.hass.services) return true;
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

  /** A tap on a small layout: the full card, or Home Assistant's dialog. */
  private _openFull(entityId: string | undefined, name: string): void {
    if (this._config!.opens === "more-info" || !entityId) this._moreInfo(entityId);
    else if (!hasFullPage(this.hass!, entityId)) this._full.openEntity(entityId, name);
    else this._full.open(this._config!, entityId, name);
  }

  private _call(service: string, data: Record<string, unknown> = {}, entityId = this._config!.entity): void {
    this.hass?.callService?.("light", service, { entity_id: entityId, ...data });
  }

  private _toggle(view: LightView): void {
    this._dropStep(view.entityId);
    // Off switches the controller to its "Off" mood; on starts its default mood.
    this._call(view.on ? "turn_off" : "turn_on");
  }

  /** The smallest row is the light's button; hold it for the full card. */
  private _tapRow(view: LightView, name: string): void {
    if (this._rowSize.isButton && view.available) this._toggle(view);
    else this._openFull(view.entityId, name);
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
    // Without contact, "Off" would be a guess.
    if (!view.available) return this._t("lo_unavailable");
    const brightness = this._drag[view.entityId] ?? view.brightness;
    const pct = withBrightness && view.on && brightness !== null ? `${brightness} %` : null;
    // A controller shows its mood, with the master brightness when on.
    const mood = moodText(view, this._t("lc_manual"));
    if (mood) return pct ? `${mood} · ${pct}` : mood;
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
    const icon = entityIcon(this.hass, view.stateObj, `icon ${view.on ? "on" : ""}`);

    if (this._config.layout === "full") return this._renderFull(view, name);
    if (this._config.layout === "row") {
      // Row: text, then slider, switch to its right, and the mood button last.
      return html`
        <ha-card
          class="row ${view.on ? "on" : ""} ${view.available ? "" : "unavailable"}"
          @pointerdown=${() => this._press.down(this._rowSize.isButton ? () => this._openFull(view.entityId, name) : undefined)}
          @pointerup=${this._press.cancel}
          @pointercancel=${this._press.cancel}
          @pointerleave=${this._press.cancel}
          @contextmenu=${this._press.contextmenu}
          @click=${() => this._press.click(() => this._tapRow(view, name))}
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
        ${this._full.template()}
      `;
    }
    // Tile: the mood button next to the mood; at the bottom the slider fills
    // the space left of a right-aligned switch (or the whole width alone).
    return html`
      <ha-card class="tile ${view.on ? "on" : ""} ${view.available ? "" : "unavailable"}" @click=${() => this._openFull(view.entityId, name)}>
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
      ${this._full.template()}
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
          ${this._renderPage(view, name)}
        </div>
        ${this._pager.template()}
      </ha-card>
      ${this.log.template()} ${this._full.template()}
    `;
  }

  private _renderPage(view: LightView, name: string) {
    const light = this._colors.light;
    if (this._page === "colors" && light && this._colorView(light)) return this._renderColorsPage(light, name);
    if (this._canEdit && this._page === "edit") return this._renderEditPage(name);
    if (this._canEdit && this._page === "mood") return this._renderMoodPage(view, name);
    return this._config!.page === "individual" ? this._renderIndividual(view, name) : this._renderMain(view, name);
  }

  /** The moods can be edited: Loxone's own, on a controller, with PyLoxone's actions for it. */
  private get _canEdit(): boolean {
    return this._config!.edit_moods !== false && this._config!.mood_source !== "scenes" && this._editor.moods !== null;
  }

  private _editMood(mood: Mood | null): void {
    this._moodFrom = this._page === "edit" ? "edit" : "main";
    this._editor.start(mood);
    this._go("mood");
  }

  private _leave(page: "main" | "edit"): void {
    this._editor.start();
    this._go(page);
  }

  private _go(page: "main" | "edit" | "mood" | "colors"): void {
    if (page !== "colors") this._colors.open(null);
    this._page = page;
    dialogPageChanged(this);
  }

  private _openColor(light: string): void {
    this._colorFrom = this._page === "mood" ? "mood" : "main";
    this._colors.open(light);
    this._go("colors");
  }

  /** In the dialog around the card. */
  dialogPage(): DialogPage | undefined {
    if (!this._config) return undefined;
    if (this._page === "colors") {
      if (this._colors.inRoom) return { title: this._t("lc_daylight"), back: this._colors.back };
      const apply = dialogButton("mdi:check", this._t("lc_apply"), this._colors.apply);
      return { title: this._t("lc_edit_color"), back: this._colors.cancel, cancel: true, actions: apply };
    }
    if (!this._canEdit || this._page === "main") return undefined;
    if (this._page === "edit") return { title: this._t("le_edit"), back: () => this._go("main") };
    return { title: this._t(this._editor.mood ? "le_edit_mood" : "le_new"), back: () => this._leave(this._moodFrom) };
  }

  private _back(back: () => void, icon = "mdi:chevron-left", label = this._t("lc_back")) {
    return html`<button class="back" aria-label=${label} @click=${back}><ha-icon icon=${icon}></ha-icon></button>`;
  }

  private _renderEditPage(name: string) {
    return html`
      <div class="page-head">
        ${this._back(() => this._go("main"))}
        <div class="page-text">
          <span class="page-title">${this._t("le_edit")}</span>
          <span class="page-value">${name}</span>
        </div>
      </div>
      ${this._editor.renderAll((mood) => this._editMood(mood))}
    `;
  }

  /** The colour of one circuit, or of all. */
  private _renderColorsPage(light: string, controller: string) {
    const room = this._colors.inRoom;
    const name = room ? controller : light === MASTER ? this._t("lc_master_color") : this._circuitName(light);
    return html`
      <div class="page-head">
        ${room ? this._back(this._colors.back) : this._back(this._colors.cancel, "mdi:close", this._t("le_cancel"))}
        <div class="page-text">
          <span class="page-title">${this._t(room ? "lc_daylight" : "lc_edit_color")}</span>
          <span class="page-value">${name}</span>
        </div>
        ${room ? nothing : html`<button class="back apply" aria-label=${this._t("lc_apply")} title=${this._t("lc_apply")} @click=${this._colors.apply}><ha-icon icon="mdi:check"></ha-icon></button>`}
      </div>
      ${this._colors.template()}
    `;
  }

  private _circuitName(light: string): string {
    return lightCircuitNames(this.hass!, this._config!.entity!, [light])[0];
  }

  /** The way to it for all circuits. */
  private _renderColorOpen(view: LightView) {
    if (!masterColor(this.hass!, view.stateObj)) return nothing;
    return html`<button class="color-open" aria-label=${this._t("lc_master_color")} title=${this._t("lc_master_color")} ?disabled=${!view.available} @click=${() => this._openColor(MASTER)}>
      <span></span>
    </button>`;
  }

  /** One mood: its name and, as the moods hold the light of the room, the light circuits. */
  private _renderMoodPage(view: LightView, name: string) {
    return html`
      <div class="page-head">
        ${this._back(() => this._leave(this._moodFrom), "mdi:close", this._t("le_cancel"))}
        <div class="page-text">
          <span class="page-title">${this._t(this._editor.mood ? "le_edit_mood" : "le_new")}</span>
          <span class="page-value">${name}</span>
        </div>
        ${this._editor.renderSave()}
      </div>
      ${this._editor.renderOne(view.on, (mood) => this._selectMood(view, mood.name))}
      ${this._renderCircuits(view, html`<div class="section-sub">${this._t("le_circuits_hint")}</div>`)}
    `;
  }

  /** The controller's page, as in the Loxone app: brightness, moods, light circuits and presence. */
  private _renderMain(view: LightView, name: string) {
    return html`
      <div class="room">
        ${this.back ? this._back(this.back) : nothing}
        <button class="room-name" @click=${() => this._moreInfo()}>${name}</button>
        ${this.log.button(name)}
      </div>
      <div class="light-bar">
        <button
          class="power ${view.on ? "on" : ""}"
          role="switch"
          aria-checked=${view.on ? "true" : "false"}
          aria-label=${name}
          ?disabled=${!view.available}
          @click=${() => this._toggle(view)}
        >
          <ha-icon icon="mdi:power"></ha-icon>
        </button>
        ${view.dimmable ? this._renderMaster(view) : nothing} ${this._renderColorOpen(view)}
      </div>
      ${view.available ? nothing : html`<div class="no-contact" role="status">${this._t("lo_unavailable")}</div>`}
      ${this._renderMoods(view)} ${this._renderCircuits(view)}
      ${this._renderPresence(view)}
      ${this._notes.template()}
    `;
  }

  /** Loxone's own moods by id when PyLoxone tells them, else the names it offers. */
  private _renderMoods(view: LightView) {
    const own = view.scenes ? null : loxoneMoods(this.hass!, view.entityId);
    if (!view.moods.length) return nothing;
    const canEdit = this._canEdit;
    const { saved } = this._editor;
    const several = (own?.filter((mood) => mood.active).length ?? 0) > 1;
    const moods: Array<{ name: string; active: boolean; mood?: Mood }> = own
      ? (canEdit ? (this._editor.moods ?? own) : own).map((mood) => ({ name: mood.name, active: mood.active, mood }))
      : view.moods.map((name) => ({ name, active: view.active.includes(name) }));
    const tiles = (this._allMoods ? moods : fewMoods(moods, ({ active }) => active)).map(({ name, active, mood }) =>
      this._renderMood(view, name, active, mood, several),
    );
    return html`<div class="section-head">
        <span class="section-title">${this._t("lc_moods")}${view.manual ? ` · ${this._t("lc_manual")}` : nothing}</span>
        ${saved ? this._renderSaved(saved) : nothing}
        ${canEdit
          ? html`<button class="more" aria-label=${this._t("le_edit")} @click=${() => this._leave("edit")}>
              <ha-icon icon="mdi:tune-variant"></ha-icon>${this._t("le_edit_short")}
            </button>`
          : nothing}
      </div>
      <div class="mood-box">
        <div class="mood-grid ${tiles.length === FEW_MOODS ? "four" : ""}" role="group" aria-label=${this._t("lc_moods")}>${tiles}</div>
      </div>
      ${/* The number is the moods behind the button, as in the app. */ moods.length > FEW_MOODS
        ? html`<button class="mood-all" aria-expanded=${this._allMoods ? "true" : "false"} @click=${() => (this._allMoods = !this._allMoods)}>
            ${this._allMoods ? this._t("lc_moods_few") : localize(this.hass, "lc_moods_all", { count: moods.length - tiles.length })}
            <ha-icon icon=${this._allMoods ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon>
          </button>`
        : nothing}`;
  }

  private _renderSaved(mood: string) {
    return html`<span class="saved" role="status">${localize(this.hass, "le_saved", { mood })}</span>`;
  }

  /** A mood to choose; its corner button mixes it into the active ones, or takes it out. */
  private _renderMood(view: LightView, name: string, active: boolean, mood?: Mood, several = false) {
    const mix = mood && view.on && (!active || several);
    const label = `${this._t(active ? "lc_mood_remove" : "lc_mood_add")}: ${name}`;
    const icon = this.hass!.states[view.scenes?.get(name) ?? ""]?.attributes.icon;
    return html`<div class="mood-tile ${active ? "selected" : ""}">
      <button class="mood-pick" aria-pressed=${active ? "true" : "false"} ?disabled=${!view.available} @click=${() => this._selectMood(view, name)}>
        <ha-icon icon=${typeof icon === "string" ? icon : active ? "mdi:lightbulb-on" : "mdi:lightbulb-on-outline"}></ha-icon>
        <span class="mood-name">${name}</span>
      </button>
      ${mix
        ? html`<button
            class="mood-mix"
            aria-label=${label}
            title=${label}
            ?disabled=${!view.available}
            @click=${() => {
              this._dropStep(view.entityId);
              this._loxone(active ? "remove_mood" : "add_mood", { mood_id: mood.id });
            }}
          >
            <ha-icon icon=${active ? "mdi:minus" : "mdi:plus"}></ha-icon>
          </button>`
        : nothing}
    </div>`;
  }

  /** An action of PyLoxone; Home Assistant shows its errors itself. */
  private _loxone(service: string, data: Record<string, unknown>): void {
    this.hass?.callService?.("loxone", service, { entity_id: this._config!.entity, ...data })?.catch(() => undefined);
  }

  private _send(call: ServiceCall): void {
    this.hass?.callService?.(call.domain, call.service, call.data)?.catch(() => undefined);
  }

  /** The light circuits in one box; `sub` stands under the title. */
  private _renderCircuits(view: LightView, sub: unknown = nothing, action: unknown = nothing) {
    const ids = lightCircuits(this.hass!, view.entityId);
    if (!ids.length) return nothing;
    const names = lightCircuitNames(this.hass!, view.entityId, ids);
    return html`<div class="section-head"><span class="section-title">${this._t("lc_circuits")}</span>${action}</div>
      ${sub}
      <div class="circuits">${ids.map((id, i) => this._renderCircuit(id, names[i]))}</div>`;
  }

  /** Whether the controller follows its presence detectors: bit 2 of PyLoxone's `presence`. */
  private _renderPresence(view: LightView) {
    const { presence } = view.stateObj.attributes;
    if (typeof presence !== "number" || !this.hass!.services?.loxone?.set_presence_detection) return nothing;
    const on = (presence & 2) !== 0;
    const label = this._t("lc_presence");
    return html`<div class="presence">
      <ha-icon icon="mdi:motion-sensor"></ha-icon><span>${label}</span>
      ${this._switchFor(on, view.available, () => this._loxone("set_presence_detection", { enabled: !on }), label)}
    </div>`;
  }

  /** Only the individual lights: the master brightness in the bar with the back button, and the light circuits. */
  private _renderIndividual(view: LightView, name: string) {
    const { value, on } = this._master(view);
    const { saved } = this._editor;
    const save = saved
      ? this._renderSaved(saved)
      : this._canEdit
        ? html`<button class="more" @click=${() => this._editMood(null)}><ha-icon icon="mdi:plus"></ha-icon>${this._t("le_save_as")}</button>`
        : nothing;
    return html`
      <div class="page-head">
        ${this.back ? this._back(this.back) : nothing}
        <div class="page-text">
          <span class="page-title">${name}</span>
          <span class="page-value">${!view.available ? this._t("lo_unavailable") : !on ? this._t("lc_off") : value !== null ? `${value} %` : this._t("lc_on")}</span>
        </div>
        ${view.dimmable ? this._renderMasterSlider(view) : nothing}
        ${this.log.button(name)}
      </div>
      ${this._renderCircuits(
        view,
        view.active.length ? html`<div class="section-sub">${localize(this.hass, "lc_circuits_mood", { mood: view.active.join(" + ") })}</div>` : nothing,
        save,
      )}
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

  private _renderMasterSlider(view: LightView) {
    return this._sliderFor(view.entityId, view.brightness, this._master(view).on, view.available, this._t("lc_master"));
  }

  /** The master brightness: its value between two suns that step it. Drag anywhere between them. */
  private _renderMaster(view: LightView) {
    const { value, on } = this._master(view);
    const sun = (direction: 1 | -1) => html`<button
      class="sun ${direction > 0 ? "big" : ""}"
      aria-label=${this._t(direction > 0 ? "lc_brighter" : "lc_dimmer")}
      ?disabled=${!view.available || (direction > 0 ? on && value === 100 : !on || (value ?? 0) <= 1)}
      @click=${() => this._stepMaster(view, direction)}
    >
      <ha-icon icon="mdi:white-balance-sunny"></ha-icon>
    </button>`;
    return html`<div class="master">
      ${sun(-1)}
      <div class="master-value">
        ${this._renderMasterSlider(view)}
        <span>${!view.available ? "–" : on && value !== null ? `${value} %` : this._t("lc_off")}</span>
      </div>
      ${sun(1)}
    </div>`;
  }

  /** A light circuit: its name and brightness over the slider, or its switch. */
  private _renderCircuit(entityId: string, name: string) {
    const circuit = circuitView(this.hass!, this._config!.entity!, entityId);
    if (!circuit) return nothing;
    const value = this._drag[entityId] ?? circuit.brightness;
    const on = circuit.on || this._drag[entityId] > 0;
    const status = !on ? this._t("lc_off") : value !== null ? `${value} %` : this._t("lc_on");
    const colour = circuit.color.hs || circuit.color.temp;
    return html`<div class="circuit-row ${circuit.dimmable ? "" : "switched"}">
      <div class="circuit-head">
        <button class="circuit-name" ?disabled=${isListed(entityId)} @click=${() => this._full.openEntity(entityId, name)}>${name}</button>
        ${colour ? this._renderSwatch(circuit, name) : nothing}
        ${circuit.dimmable
          ? html`<span class="circuit-value">${circuit.available ? status : this._t("lo_unavailable")}</span>`
          : this._switchFor(circuit.on, circuit.available, () => this._callCircuit(circuit.on ? "turn_off" : "turn_on", {}, entityId), name)}
      </div>
      ${circuit.dimmable
        ? renderSlider({
            value: value ?? 0,
            on,
            available: circuit.available,
            label: `${name}: ${this._t("lc_brightness")}`,
            drag: (pct) => (this._drag = { ...this._drag, [entityId]: pct }),
            release: (service, data) => {
              this._endDrag(entityId);
              this._callCircuit(service, data, entityId);
            },
          })
        : nothing}
    </div>`;
  }

  /** The light of the colour page: a circuit, or the master colour. */
  private _colorView(id: string): LightView | undefined {
    if (id !== MASTER) return circuitView(this.hass!, this._config!.entity!, id);
    const stateObj = this.hass!.states[this._config!.entity!];
    const master = stateObj && masterColor(this.hass!, stateObj);
    return master ? masterView(stateObj, master) : undefined;
  }

  /** A change to one light; on the page for a mood it is what the mood shall hold. */
  private _callCircuit(service: string, data: Record<string, unknown>, entityId: string): void {
    if (entityId === MASTER) {
      const view = this._colorView(MASTER);
      if (!view) return;
      const brightness = Number(data.brightness_pct ?? view.brightness ?? 0);
      const { hs_color: hs, color_temp_kelvin: kelvin } = data as { hs_color?: [number, number]; color_temp_kelvin?: number };
      // Only the brightness: the colour stays, and is white where none is known.
      const color = hs
        ? ({ mode: "color", hue: hs[0], saturation: hs[1] } as const)
        : kelvin
          ? ({ mode: "white", kelvin } as const)
          : (colorOf(view) ?? (view.color.temp ? ({ mode: "white", kelvin: view.color.minKelvin } as const) : ({ mode: "color", hue: 0, saturation: 0 } as const)));
      this._send(masterCall(this._config!.entity!, { ...color, brightness }));
      return;
    }
    const listed = isListed(entityId) ? this._colorView(entityId) : undefined;
    if (listed) this._send(circuitCall(this._config!.entity!, listed, service, data));
    else this._call(service, data, entityId);
    this._touched();
  }

  /** While a mood is edited, also on the colour page opened from it. */
  private _touched(): void {
    if (this._page === "mood" || (this._page === "colors" && this._colorFrom === "mood")) this._editor.touched();
  }

  /** The current colour of a light as CSS, for its swatch. */
  private _swatchColor(circuit: LightView): string {
    const { rgb, hsColor, kelvin } = circuit.color;
    if (!circuit.on) return "transparent";
    if (!rgb && hsColor && !circuit.color.white) return `hsl(${hsColor[0]} 100% ${100 - hsColor[1] / 2}%)`;
    if (rgb) return `rgb(${rgb.join(", ")})`;
    if (kelvin) return `rgb(${kelvinToRgb(kelvin).join(", ")})`;
    return "var(--lx-light)";
  }

  /** A pill with the light's colour, or those of its sequence; it opens the page for it. */
  private _renderSwatch(circuit: LightView, name: string) {
    const runs = running(this.hass!, this._config!.entity!, circuit.entityId);
    const colors = circuit.on && runs.sequence ? stripes(runs.sequence.colors) : this._swatchColor(circuit);
    return html`<button
      class="swatch ${circuit.on ? "on" : ""}"
      style=${`--swatch: ${colors}`}
      aria-label=${`${this._t("lc_color")}: ${name}`}
      ?disabled=${!circuit.available}
      @click=${() => this._openColor(circuit.entityId)}
    >
      ${circuit.on && runs.daylight ? html`<ha-icon icon="mdi:weather-sunset-up"></ha-icon>` : nothing}
    </button>`;
  }

  private _renderMoodPopover(view: LightView) {
    if (!view.moods.length) return nothing;
    return renderMoodMenu(this._t("lc_moods"), view.moods, view.active, (mood) => this._selectMood(view, mood));
  }

  static styles = [
    notesStyles,
    colorPageStyles,
    activityLogStyles,
    fullCardStyles,
    pagerStyles,
    sliderStyles,
    switchStyles,
    moodStyles,
    moodEditorStyles,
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

    .unavailable .icon,
    .unavailable .status {
      opacity: 0.5;
    }
    .no-contact {
      margin-top: 12px;
      text-align: center;
      font-weight: 600;
      color: var(--secondary-text-color);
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
      --lx-surface-2: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
    }
    .room {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 14px;
    }
    /* In a dialog, which has the name and the log button. */
    :host([in-dialog]) .room,
    :host([in-dialog]) .page-head > .back:first-child,
    :host([in-dialog]) .page-head > .apply,
    :host([in-dialog]) .page-title,
    :host([in-dialog]) ha-card .log-button {
      display: none;
    }
    .room-name {
      all: unset;
      touch-action: manipulation;
      min-width: 0;
      font-size: 1.3em;
      font-weight: 700;
      color: var(--primary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
    }
    /* The switch, and the master brightness between two suns. */
    .light-bar {
      display: flex;
      gap: 8px;
      height: 56px;
    }
    .power,
    .master {
      box-sizing: border-box;
      border-radius: 12px;
      background: var(--lx-surface-2);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary-text-color) 7%, transparent);
    }
    .power {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      flex: none;
      width: 68px;
      border-radius: 12px;
      background: var(--lx-surface-2);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary-text-color) 7%, transparent);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--secondary-text-color);
      cursor: pointer;
    }
    .power.on {
      color: var(--lx-light);
    }
    .power:only-child {
      flex: 1;
    }
    .master {
      flex: 1;
      min-width: 0;
      display: flex;
      overflow: hidden;
    }
    .master-value {
      position: relative;
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.15em;
      font-weight: 700;
      color: var(--primary-text-color);
    }
    .master-value > span {
      position: relative;
      pointer-events: none;
    }
    /* The whole field is the slider, with a faint fill. */
    .master-value .slider {
      position: absolute;
      inset: 0;
      height: auto;
      border-radius: 0;
      background: none;
    }
    .master-value .slider-fill {
      width: calc(100% * var(--value) / 100);
      border-radius: 0;
      background: color-mix(in srgb, var(--lx-light) 22%, transparent);
    }
    .master-value .slider-grip {
      display: none;
    }
    .sun {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      flex: none;
      width: 52px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      color: var(--primary-text-color);
      --mdc-icon-size: 18px;
    }
    .sun.big {
      --mdc-icon-size: 26px;
    }
    .sun:active:not(:disabled) {
      color: var(--lx-light);
    }
    .full button:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .power:focus-visible,
    .sun:focus-visible,
    .room-name:focus-visible,
    .mood-pick:focus-visible,
    .mood-mix:focus-visible,
    .circuit-name:focus-visible,
    .more:focus-visible,
    .back:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: -2px;
    }

    /* Moods: two tiles beside each other on a phone, more on a wider card. */
    .mood-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(max(104px, 28%, min(132px, 45%)), 1fr));
      gap: 8px;
    }
    .mood-tile {
      position: relative;
      min-width: 0;
      height: 104px;
      border-radius: 14px;
      background: var(--lx-surface-2);
      color: var(--primary-text-color);
    }
    .mood-tile.selected {
      background: color-mix(in srgb, var(--lx-light) 26%, transparent);
    }
    .mood-pick {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      width: 100%;
      height: 100%;
      padding: 0 10px;
      border-radius: inherit;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      cursor: pointer;
      --mdc-icon-size: 32px;
    }
    .mood-tile.selected ha-icon {
      color: var(--lx-light);
    }
    .mood-name {
      max-width: 100%;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mood-mix {
      all: unset;
      touch-action: manipulation;
      position: absolute;
      top: 8px;
      right: 8px;
      width: 32px;
      height: 32px;
      border-radius: 8px;
      background: var(--lx-control-bg);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      --mdc-icon-size: 18px;
    }
    .mood-box {
      container-type: inline-size;
    }
    .mood-all {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      gap: 6px;
      width: fit-content;
      height: 36px;
      margin: 10px auto 0;
      padding: 0 12px 0 16px;
      border-radius: 18px;
      background: var(--lx-surface-2);
      color: var(--primary-text-color);
      font-size: 0.9em;
      font-weight: 600;
      cursor: pointer;
      --mdc-icon-size: 18px;
    }
    .mood-all:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    /* On pages the tiles are lower, the icon beside the name, which needs its room. */
    :host([paged]) .mood-grid:not(.edit-grid) {
      grid-template-columns: repeat(auto-fill, minmax(max(28%, min(160px, 100%)), 1fr));
    }
    :host([paged]) .mood-tile {
      height: 56px;
    }
    /* Four are never three and one. */
    @container (min-width: 230px) {
      :host(:not([paged])) .mood-grid.four {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @container (min-width: 600px) {
      :host .mood-grid.four:not(.edit-grid) {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
    }
    :host([paged]) .mood-pick {
      flex-direction: row;
      justify-content: flex-start;
      --mdc-icon-size: 24px;
    }
    :host([paged]) .mood-tile:has(.mood-mix) .mood-pick {
      padding-right: 44px;
    }
    /* A long name takes two lines. */
    :host([paged]) .mood-pick .mood-name {
      min-width: 0;
      white-space: normal;
      overflow-wrap: anywhere;
      line-height: 1.2;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }
    :host([paged]) .section-head {
      padding: 4px 2px 0;
    }
    :host([paged]) .mood-mix {
      top: 12px;
    }
    :host([paged]) .room {
      margin-bottom: 8px;
    }
    :host([paged]) .light-bar {
      height: 48px;
    }

    /* A light on a light theme needs a darker yellow to be seen. */
    :host([light-theme]) .mood-tile.selected ha-icon,
    :host([light-theme]) .power.on {
      color: color-mix(in srgb, var(--lx-light) 70%, #7a4a00);
    }

    .section-head {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 36px;
      padding: 12px 2px 4px;
    }
    .section-title {
      flex: 1 0 auto;
      font-size: 0.85em;
      font-weight: 600;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      color: var(--secondary-text-color);
    }
    .section-sub {
      font-size: 0.85em;
      color: var(--secondary-text-color);
      margin: 0 2px 8px;
    }
    .saved {
      min-width: 0;
      font-size: 0.85em;
      color: var(--secondary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .more,
    .back {
      all: unset;
      touch-action: manipulation;
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      color: var(--primary-text-color);
      font-size: 0.9em;
      font-weight: 600;
      padding: 8px 4px;
      border-radius: 8px;
      --mdc-icon-size: 20px;
    }
    .back {
      all: unset;
      touch-action: manipulation;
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
      --mdc-icon-size: 24px;
    }
    .page-head {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 12px;
    }
    .page-head .back {
      flex: none;
    }
    .page-text {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    /* Beside the slider a long name is cut off, not the slider. */
    .page-text:has(+ .slider) {
      flex-grow: 0;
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
    .page-head .slider {
      margin-left: 4px;
    }
    /* The circuits in one box: a name with its value over a thin slider with a round knob. */
    .circuits {
      padding: 6px 14px;
      border-radius: 14px;
      background: var(--lx-surface-2);
    }
    /* On pages: no empty box where all rows are on another page. */
    .circuits:not(:has(.circuit-row:not([paged-out]))) {
      display: none;
    }
    .circuit-row {
      padding: 6px 0;
    }
    .circuit-head {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 28px;
    }
    .circuit-name {
      all: unset;
      touch-action: manipulation;
      flex: 1;
      min-width: 0;
      color: var(--primary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
    }
    .circuits .circuit-name:disabled {
      opacity: 1;
      color: inherit;
      cursor: default;
    }
    .circuit-value {
      font-size: 0.9em;
      color: var(--secondary-text-color);
      font-variant-numeric: tabular-nums;
    }
    .circuits .slider {
      height: 32px;
      background: none;
      border-radius: 0;
      --grip-space: 20px;
    }
    .circuits .slider::before {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      top: 14px;
      height: 4px;
      border-radius: 2px;
      background: color-mix(in srgb, var(--primary-text-color) 16%, transparent);
    }
    .circuits .slider .slider-fill {
      display: block;
      inset: 14px auto auto 0;
      height: 4px;
      border-radius: 2px;
      background: var(--primary-text-color);
    }
    .circuits .slider .slider-grip {
      display: block;
      top: 6px;
      left: calc((100% - var(--grip-space)) * var(--value) / 100);
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: var(--primary-text-color);
    }
    .circuits .slider:not(.on) .slider-fill {
      display: none;
    }
    .circuits .slider:not(.on) .slider-grip {
      background: var(--secondary-text-color);
    }
    .presence {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-top: 12px;
      padding: 8px 8px 8px 14px;
      border-radius: 14px;
      background: var(--lx-surface-2);
      color: var(--primary-text-color);
    }
    .presence span:not(.knob) {
      flex: 1;
      min-width: 0;
    }

    /* Colour button: a pill in the light's colour, a faint rainbow when off.
       The room around it makes it easier to hit. */
    .swatch {
      all: unset;
      touch-action: manipulation;
      flex: none;
      position: relative;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 22px;
      border-radius: 11px;
      background: var(--swatch);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary-text-color) 30%, transparent);
      color: #000;
      cursor: pointer;
      --mdc-icon-size: 16px;
    }
    .swatch::after {
      content: "";
      position: absolute;
      inset: -9px -4px;
    }
    .swatch:not(.on) {
      background: linear-gradient(90deg, #f44, #fd4, #4f4, #4ff, #44f, #f4f);
      opacity: 0.45;
    }
    .swatch:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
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
      :host([row-size="xs"]) .row .status {
        display: none;
      }
    `,
    narrowTileStyles,
    noTapZoom,
  ];
}
