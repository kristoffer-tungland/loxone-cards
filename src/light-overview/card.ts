import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { fitDetail } from "../fit-detail";
import { ActivityLog } from "../activity-log/log";
import { dialogPageChanged, type DialogPage, type PagedCard } from "../dialog/dialog";
import { ControlNotes, notesStyles } from "../notes/notes";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { GridSnapper } from "../grid";
import { LC_CARD_TAG, type LightControls } from "../light-controller/card";
import { buildLightView, moodText, type LightView } from "../light-controller/model";
import { closeMoodMenu, moodStyles, openMoodMenu, renderMoodButton, renderMoodMenu } from "../light-controller/moods";
import { activeScene, findScenes, sceneNames, type SceneConfig } from "../light-controller/scenes";
import { renderSlider, sliderStyles } from "../light-controller/slider";
import { renderSwitch, switchStyles } from "../light-controller/switch";
import { localize, type StringKey } from "../localize";
import { composeName, type NameConfig } from "../name";
import { Pager, pagerStyles } from "../pager";
import { iconStyles } from "../icon-size";
import { entityIcon } from "../loxone-icon";
import { RowSize, rowSizeStyles } from "../row-size";
import { narrowTileStyles } from "../tile-text";
import type { HassEntityState, HomeAssistant, LovelaceCardConfig } from "../types";
import {
  buildOverview,
  commonMood,
  findLightGroups,
  selectMembers,
  sharedMoods,
  type OverviewMember,
  type OverviewView,
} from "./model";

export const LO_CARD_TAG = "loxone-light-overview-card";
export const LO_EDITOR_TAG = "loxone-light-overview-card-editor";

export interface LightOverviewCardConfig extends LovelaceCardConfig, Pick<SceneConfig, "mood_source"> {
  /** A light group. */
  entity?: string;
  /** Lights to show when there is no group. */
  entities?: string[];
  /** A string or composed parts, like the built-in cards (default: the group's name). */
  name?: NameConfig;
  /** `full` (default, the overview page), `tile` or `row`. */
  layout?: "full" | "tile" | "row";
  /**
   * Controls on every row of the full layout; in a tile or row they control
   * the group, instead of "all on" and "all off". `none` is the default.
   */
  controls?: "none" | LightControls;
  /** The mood button on every Loxone room, and for all rooms at once. */
  show_moods?: boolean;
  /** Full layout: the moods (or scenes) for all rooms as chips under all on / all off, in place of their button. */
  mood_chips?: boolean;
  /**
   * Full layout: the controls for all lights at the top. `buttons` (default):
   * Loxone's all on and all off; or a switch, a dimmer slider or both, as on
   * the other cards.
   */
  group_controls?: "buttons" | LightControls;
  /** Scenes for all rooms at once; default: the scenes without an area. */
  scenes?: string[];
  /** Full layout: the button for the activity log, of Loxone's central lighting and in an opened light (default). */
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

export class LoxoneLightOverviewCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    // Set by Home Assistant: "grid" when the card sits in a sections view.
    layout: { attribute: false },
    _config: { state: true },
    _detail: { state: true },
    _drag: { state: true },
    _menu: { state: true },
    _selected: { state: true },
  };

  hass?: HomeAssistant;
  layout?: string;
  private _config?: LightOverviewCardConfig;
  /** The member's own card, while its page is open. */
  private _detail: EmbeddedCard | null = null;
  /** Brightness per light while its slider is dragged, before the light reports back. */
  private _drag: Record<string, number> = {};
  /** The moods in the menu that is open. */
  private _menu: { moods: string[]; selected: string | string[] | null; pick: (mood: string) => void } | null = null;
  /** The rooms the controls at the top act on, by entity; all of them when empty. */
  private _selected: ReadonlySet<string> = new Set();
  private _grid = new GridSnapper(this);
  private _full = new FullCard(this);
  /** Only Loxone's central lighting has one. */
  readonly log = new ActivityLog(this, () => (this._config?.activity_log === false ? undefined : this._config?.entity));
  private _notes = new ControlNotes(this, () => (this._config?.layout === "full" ? this._config.entity : undefined));

  private _pager = new Pager(this, {
    card: "ha-card.full",
    body: ".full-body:not(.detail)",
    items: ".member, .control-note",
    pinned: [".count", ".mood-chips", ".title", ".all-buttons"],
  });
  /** The opened room fills a card of fixed height, and pages itself. */
  private _detailSize = new ResizeObserver(() => fitDetail(this, this._detail));

  constructor() {
    super();
    new RowSize(this);
  }

  connectedCallback(): void {
    super.connectedCallback();
    this._detailSize.observe(this);
  }

  static getConfigElement(): HTMLElement {
    return document.createElement(LO_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): LightOverviewCardConfig {
    const [entity] = findLightGroups(hass);
    return { type: `custom:${LO_CARD_TAG}`, ...(entity ? { entity } : {}) };
  }

  setConfig(config: LightOverviewCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && !String(config.entity).startsWith("light.")) {
      throw new Error("'entity' must be a light group");
    }
    if (config.entities !== undefined && !Array.isArray(config.entities)) {
      throw new Error("'entities' must be a list of lights");
    }
    this._detail = null;
    this._selected = new Set();
    this._config = { layout: "full", controls: "none", ...config };
  }

  getCardSize(): number {
    if (this._config?.layout === "row") return 1;
    if (this._config?.layout === "tile") return 2;
    return 3 + (this._view()?.members.length ?? 0);
  }

  getGridOptions() {
    // The same cells as the built-in tile card; the full page follows its content.
    if (this._config?.layout === "row") return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
    if (this._config?.layout === "tile") return { columns: 6, rows: 2, min_columns: 3, min_rows: 2 };
    return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    // Nobody remembers a selection when they come back to the page.
    this._selected = new Set();
    this._grid.disconnect();
    this._detailSize.disconnect();
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has("hass") && this._detail) this._detail.hass = this.hass;
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has("_detail")) {
      this.removeAttribute("fixed-height");
      fitDetail(this, this._detail);
    }
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    this._grid.update(
      this.shadowRoot?.querySelector<HTMLElement>("ha-card.full"),
      this.shadowRoot?.querySelector<HTMLElement>(".full-body"),
    );
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!changed.has("hass") || changed.size > 1 || this._detail || this._full.active) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    const view = this._view();
    if (!view) return true;
    const ids = view.members.map((member) => member.view.entityId).concat(view.targets);
    if (this._config?.mood_source === "scenes") {
      if (old.entities !== this.hass.entities) return true;
      for (const member of view.members) ids.push(...(member.view.scenes?.values() ?? []));
      ids.push(...this._groupScenes());
    }
    return ids.some((id) => old.states[id] !== this.hass!.states[id]);
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _view(): OverviewView | undefined {
    return this.hass && this._config ? buildOverview(this.hass, this._config) : undefined;
  }

  private _call(on: boolean, ids: string[], data: Record<string, unknown> = {}): void {
    this.hass?.callService?.("light", on ? "turn_on" : "turn_off", { entity_id: ids, ...data });
  }

  /** The configured controls that fit the light; a slider needs a dimmable light. */
  private _parts(view: LightView): { toggle: boolean; slider: boolean } {
    const wanted = this._config!.controls ?? "none";
    const slider = view.dimmable && (wanted === "slider" || wanted === "both");
    return { slider, toggle: wanted === "toggle" || wanted === "both" || (wanted === "slider" && !slider) };
  }

  private _renderControls(view: LightView, name: string) {
    const parts = this._parts(view);
    const id = view.entityId;
    return html`${parts.slider
      ? renderSlider({
          value: this._drag[id] ?? view.brightness ?? 0,
          on: view.on,
          available: view.available,
          label: `${this._t("lc_brightness")}: ${name}`,
          drag: (pct) => (this._drag = { ...this._drag, [id]: pct }),
          release: (service, data) => {
            const { [id]: _released, ...rest } = this._drag;
            this._drag = rest;
            this._call(service === "turn_on", [id], data);
          },
        })
      : nothing}${parts.toggle
      ? renderSwitch(view.on, view.available, name, () => this._call(!view.on, [id]))
      : nothing}`;
  }

  private async _openMenu(ev: Event, menu: NonNullable<LoxoneLightOverviewCard["_menu"]>): Promise<void> {
    ev.stopPropagation();
    const button = ev.currentTarget as HTMLElement;
    this._menu = menu;
    await this.updateComplete;
    openMoodMenu(button, this.shadowRoot);
  }

  private _renderMenu() {
    const menu = this._menu;
    return renderMoodMenu(this._t("lc_moods"), menu?.moods ?? [], menu?.selected ?? null, (mood) => {
      closeMoodMenu(this.shadowRoot);
      menu?.pick(mood);
    });
  }

  /** The moods of one room. */
  private _renderMemberMoods(member: OverviewMember, compact: boolean) {
    const { view } = member;
    return renderMoodButton(
      `${this._t("lc_moods")}: ${member.name}`,
      !view.available,
      (ev) =>
        this._openMenu(ev, {
          moods: view.moods,
          selected: view.active,
          pick: (mood) => {
            const scene = view.scenes?.get(mood);
            if (scene) this._scene(scene);
            else if (mood !== view.mood) this._call(true, [view.entityId], { effect: mood });
          },
        }),
      compact,
    );
  }

  private _scene(scene: string): void {
    this.hass?.callService?.("scene", "turn_on", { entity_id: scene });
  }

  /** The scenes for all rooms at once. */
  private _groupScenes(): string[] {
    const { scenes } = this._config!;
    return scenes?.length ? scenes.filter((id) => this.hass!.states[id]) : findScenes(this.hass!, undefined);
  }

  /** A mood for these rooms: their own, or the scenes of their areas. */
  private _setMood(members: OverviewMember[], mood: string): void {
    const rooms = members.filter((member) => member.view.moods.includes(mood));
    for (const { view } of rooms) {
      const scene = view.scenes?.get(mood);
      if (scene) this._scene(scene);
    }
    const ids = rooms.filter(({ view }) => !view.scenes?.has(mood)).map(({ view }) => view.entityId);
    if (ids.length) this._call(true, ids, { effect: mood });
  }

  /** The moods for the selected rooms, else for all at once: the scenes, or a mood for all rooms that have it. */
  private _groupMoods(view: OverviewView, selected: boolean): NonNullable<LoxoneLightOverviewCard["_menu"]> | null {
    if (!selected && this._config!.mood_source === "scenes") {
      const ids = this._groupScenes();
      if (!ids.length) return null;
      const names = sceneNames(this.hass!, ids);
      const active = activeScene(this.hass!, ids, view.stateObj);
      return {
        moods: [...names.keys()],
        selected: [...names].find(([, id]) => id === active)?.[0] ?? null,
        pick: (mood) => this._scene(names.get(mood)!),
      };
    }
    const moods = sharedMoods(view.members);
    if (!moods.size) return null;
    return {
      moods: [...moods.keys()],
      selected: commonMood(view.members),
      pick: (mood) => this._setMood(view.members, mood),
    };
  }

  /** The mood button at the top; selected rooms always bring it, as in the app. */
  private _renderGroupMoods(view: OverviewView, compact: boolean, chips = false, selected = false) {
    if (!(this._config!.show_moods || selected) || chips) return nothing;
    const menu = this._groupMoods(view, selected);
    if (!menu) return nothing;
    return renderMoodButton(this._t("lc_moods"), !view.available, (ev) => this._openMenu(ev, menu), compact);
  }

  /** The moods for all (or the selected) rooms as chips, the active one marked. */
  private _renderMoodChips(view: OverviewView, selected: boolean) {
    const menu = this._config!.mood_chips ? this._groupMoods(view, selected) : null;
    if (!menu) return nothing;
    // A sideways scroll of its own, so the pager does not take it for a swipe.
    return html`<div
      class="mood-chips"
      role="listbox"
      aria-label=${this._t("lc_moods")}
      @pointerdown=${(ev: Event) => ev.stopPropagation()}
    >
      ${menu.moods.map((mood) => {
        const selected = mood === menu.selected;
        return html`<button
          class="mood-chip ${selected ? "selected" : ""}"
          role="option"
          aria-selected=${selected ? "true" : "false"}
          ?disabled=${!view.available}
          @click=${(ev: Event) => {
            ev.stopPropagation();
            menu.pick(mood);
          }}
        >
          ${mood}
        </button>`;
      })}
    </div>`;
  }

  private _moreInfo(entityId: string): void {
    this.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }),
    );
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

  /** The chevron: the light's own page inside this card, or a dialog for a plain light. */
  private _open(member: OverviewMember): void {
    const entity = member.view.entityId;
    if (member.opens === "nothing") return;
    if (member.opens === "dialog") {
      this._full.openEntity(entity, member.name);
      return;
    }
    const tag = member.opens === "controller" ? LC_CARD_TAG : LO_CARD_TAG;
    const card = document.createElement(tag) as EmbeddedCard;
    card.setConfig({ type: `custom:${tag}`, entity, layout: "full", name: member.name, ...(this._config!.mood_source ? { mood_source: this._config!.mood_source } : {}), ...(this._config!.edit_moods === false ? { edit_moods: false } : {}), ...(this._config!.activity_log === false ? { activity_log: false } : {}) });
    card.hass = this.hass;
    // A light controller has the back button beside its name.
    if (member.opens === "controller") card.back = () => this._show(null);
    this._show(card, { title: member.name, entity });
  }

  /** A tap on a row: selects it for the controls at the top, or lets it go. */
  private _select(member: OverviewMember): void {
    if (member.opens === "nothing") return;
    const selected = new Set(this._selected);
    if (!selected.delete(member.view.entityId)) selected.add(member.view.entityId);
    this._selected = selected;
  }

  private _count(view: OverviewView, selection: OverviewView | null = null): string {
    const { onCount: count, rooms } = view;
    if (!(selection ?? view).available) return this._t("lo_unavailable");
    if (selection) return this._withBrightness(selection, this._t("lo_selected", { count: selection.members.length }));
    if (!count) return this._t("lc_off");
    const text = rooms
      ? this._t(count === 1 ? "lo_room" : "lo_rooms", { count })
      : this._t(count === 1 ? "lo_light" : "lo_lights", { count });
    return this._withBrightness(view, text);
  }

  /** With the group's slider: its brightness too, as the slider has no number. */
  private _withBrightness(view: OverviewView, text: string): string {
    const wanted = this._config!.group_controls;
    const pct = this._drag.__group ?? view.brightness;
    return (wanted === "slider" || wanted === "both") && view.dimmable && pct ? `${text} · ${pct} %` : text;
  }

  private _status(member: OverviewMember): string {
    const { view } = member;
    if (!view.available) return this._t("lo_unavailable");
    if (!view.on) return this._t("lc_off");
    const brightness = this._drag[view.entityId] ?? view.brightness;
    const pct = brightness !== null ? `${brightness} %` : null;
    // Beside a slider or the mood button there is only room for "Evening · 40 %".
    const mood = moodText(view, this._t("lc_manual"));
    if (mood && (!view.mood || this._parts(view).slider || this._config!.show_moods || view.scenes)) return pct ? `${mood} · ${pct}` : mood;
    if (view.mood) return this._t("lo_mood", { mood: view.mood });
    return pct ?? this._t("lc_on");
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const view = this._view();
    if (!view) return html`<ha-card><div class="missing">${this._t("lo_missing")}</div></ha-card>`;
    const config = this._config;
    const main = config.entity ?? "";
    const name = composeName(this.hass, main, config.name, () =>
      String(this.hass!.states[main]?.attributes.friendly_name ?? this._t("lo_title")),
    );
    if (config.layout === "tile" || config.layout === "row") return this._renderSmall(view, name, config.layout);
    return html`<ha-card class="full" @pointerdown=${this._pager.pointerdown} @pointerup=${this._pager.pointerup} @click=${this._pager.click}>
      <div class="full-body ${this._detail ? "detail" : ""} ${this._detail?.back || this.hasAttribute("in-dialog") ? "own-bar" : ""}">
        ${this._detail ? this._renderDetail(this._detail) : this._renderOverview(view, name)}
      </div>
      ${this._renderMenu()}
      ${this._pager.template()}
    </ha-card>${this.log.template()} ${this._full.template()}`;
  }

  /** A switch and/or a dimmer slider for all lights, in the place of all on / all off. */
  private _renderGroupControls(view: OverviewView, wanted: LightControls, chips: boolean, selected: boolean) {
    const key = "__group";
    const pending = this._drag[key];
    const on = pending !== undefined ? pending > 0 : view.onCount > 0;
    const slider = view.dimmable && (wanted === "slider" || wanted === "both");
    const toggle = wanted === "toggle" || wanted === "both" || !slider;
    const label = this._t(selected ? "lo_selected" : "lo_all", { count: view.members.length });
    return html`<div class="all-buttons group-controls">
      ${slider
        ? renderSlider({
            value: pending ?? view.brightness ?? 0,
            on,
            available: view.available,
            label: this._t("lc_master"),
            drag: (pct) => (this._drag = { ...this._drag, [key]: pct }),
            release: (service, data) => {
              const { [key]: _released, ...rest } = this._drag;
              this._drag = rest;
              this._call(service === "turn_on", view.dimTargets, data);
            },
          })
        : html`<span class="group-label">${label}</span>`}
      ${toggle ? renderSwitch(on, view.available, label, () => this._call(!on, view.targets)) : nothing}
      ${this._renderGroupMoods(view, true, chips, selected)}
    </div>`;
  }

  /** All on and all off, as at the top of Loxone's overview; or the group's switch and slider. For the selected rooms when there are any. */
  private _renderAll(view: OverviewView, chips = false, selected = false) {
    const wanted = this._config!.group_controls ?? "buttons";
    if (wanted !== "buttons" && this._config!.layout !== "tile" && this._config!.layout !== "row") {
      return this._renderGroupControls(view, wanted, chips, selected);
    }
    const label = (on: boolean) =>
      selected ? this._t(on ? "lo_selected_on" : "lo_selected_off") : this._t(on ? "lo_all_on" : "lo_all_off");
    const button = (on: boolean) => html`<button
      class="all"
      aria-label=${label(on)}
      title=${label(on)}
      ?disabled=${!view.available}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        this._call(on, view.targets);
      }}
    >
      <ha-icon icon=${on ? "mdi:lightbulb-on-outline" : "mdi:lightbulb-off-outline"}></ha-icon>
    </button>`;
    return html`<div class="all-buttons">${button(true)}${button(false)}${this._renderGroupMoods(view, true, chips, selected)}</div>`;
  }

  private _icon(on: boolean, stateObj: HassEntityState) {
    return entityIcon(this.hass, stateObj, `icon ${on ? "on" : ""}`);
  }

  private _renderSmall(view: OverviewView, name: string, layout: "tile" | "row") {
    const icon = this._icon(view.onCount > 0, view.stateObj);
    const title = html`<span class="name">${name}</span>`;
    const status = html`<span class="status">${this._count(view)}</span>`;
    const group = this._config!.entity ? buildLightView(this.hass!, this._config!.entity) : undefined;
    const controls =
      group && this._config!.controls !== "none"
        ? html`<div class="controls">${this._renderControls(group, name)}${this._renderGroupMoods(view, true)}</div>`
        : this._renderAll(view);
    return html`<ha-card class="small ${layout} ${view.available ? "" : "unavailable"}" @click=${() => this._openFull(view.stateObj.entity_id, name)}>
      ${layout === "tile"
        ? html`<div class="head">${icon}${title}</div>
            ${status}${controls}`
        : html`${icon}
            <div class="text">${title}${status}</div>
            ${controls}`}
      ${this._renderMenu()}
    </ha-card>${this._full.template()}`;
  }

  private _renderOverview(view: OverviewView, name: string) {
    const selection = selectMembers(view, this._selected);
    return html`
      <div class="title">${name}${this.log.button(name)}</div>
      ${this._renderAll(selection ?? view, Boolean(this._config!.mood_chips), selection !== null)}
      ${this._renderMoodChips(selection ?? view, selection !== null)}
      <div class="count">
        <span aria-live="polite">${this._count(view, selection)}</span>
        ${selection
          ? html`<button
              class="clear"
              aria-label=${this._t("lo_clear")}
              title=${this._t("lo_clear")}
              @click=${() => (this._selected = new Set())}
            >
              <ha-icon icon="mdi:close"></ha-icon>
            </button>`
          : nothing}
      </div>
      <div class="list">${view.members.map((member) => this._renderMember(member))}</div>
      ${this._notes.template()}
    `;
  }

  private _renderMember(member: OverviewMember) {
    const { view } = member;
    const { controls } = this._config!;
    const sliders = controls === "slider" || controls === "both";
    const moods = Boolean(this._config!.show_moods) && member.opens === "controller" && view.moods.length > 0;
    // The row selects the light; only the chevron opens it.
    const operable = member.opens !== "nothing";
    const selected = operable && this._selected.has(view.entityId);
    const text = html`<span class="member-name">${member.name}</span>
      <span class="member-status">${this._status(member)}</span>`;
    return html`<div
      class="member ${view.available ? "" : "unavailable"} ${operable ? "" : "fixed"} ${selected ? "selected" : ""}"
      @click=${() => this._select(member)}
    >
      ${this._icon(view.on, view.stateObj)}
      ${operable
        ? html`<button class="text" aria-pressed=${selected ? "true" : "false"}>${text}</button>`
        : html`<div class="text">${text}</div>`}
      ${operable ? this._renderControls(view, member.name) : nothing}
      ${moods ? this._renderMemberMoods(member, sliders) : nothing}
      ${!operable
        ? nothing
        : html`<button
        class="chevron"
        aria-label=${`${this._t("lc_more")}: ${member.name}`}
        @click=${(ev: Event) => {
          ev.stopPropagation();
          this._open(member);
        }}
      >
        <ha-icon icon="mdi:chevron-right"></ha-icon>
      </button>`}
    </div>`;
  }

  private _renderDetail(card: EmbeddedCard) {
    // In a dialog the back button is in its header.
    if (card.back || this.hasAttribute("in-dialog")) return card;
    return html`
      <div class="detail-bar">
        <button class="back" aria-label=${this._t("lc_back")} @click=${() => this._show(null)}>
          <ha-icon icon="mdi:chevron-left"></ha-icon>
        </button>
        <span>${this._t("lo_overview")}</span>
      </div>
      ${card}
    `;
  }

  static styles = [
    pagerStyles,
    notesStyles,
    fullCardStyles,
    sliderStyles,
    switchStyles,
    moodStyles,
    css`
    :host {
      display: block;
      height: 100%;
      --lx-light: #f7d21e;
      --lx-green: #69c350;
      --lx-surface: var(--secondary-background-color, rgba(127, 127, 127, 0.18));
      --lx-surface-2: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
      --lx-control-bg: rgba(0, 0, 0, 0.3);
      /* Height of the switch and the slider (a tile uses less). */
      --lx-control: 40px;
    }
    /* 30 % black is too heavy on a light theme. */
    :host([light-theme]) {
      --lx-control-bg: rgba(0, 0, 0, 0.08);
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
    }
    button:disabled {
      opacity: 0.4;
      cursor: default;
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
    .name,
    .status,
    .member-name,
    .member-status {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .name,
    .member-status {
      font-size: 0.85em;
      color: var(--secondary-text-color);
    }
    .status {
      font-weight: 700;
      color: var(--primary-text-color);
    }
    .text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .all-buttons {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: 1fr;
      gap: 6px;
    }
    .all {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 44px;
      border-radius: 10px;
      background: var(--lx-surface-2);
      --mdc-icon-size: 22px;
    }

    /* The group's switch and slider: as high as those of the members, the slider filling the row. */
    .group-controls {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    /* Without a slider: a named bar like the buttons, the switch at its end. */
    .group-label {
      flex: 1;
      min-width: 0;
      height: var(--lx-control);
      box-sizing: border-box;
      display: flex;
      align-items: center;
      padding: 0 14px;
      border-radius: 10px;
      background: var(--lx-surface-2);
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
    }
    .group-controls.all-buttons .moods {
      width: var(--lx-control);
      height: var(--lx-control);
    }
    /* The moods for all rooms: one line of chips that scrolls sideways. */
    .mood-chips {
      display: flex;
      gap: 6px;
      margin-top: 8px;
      overflow-x: auto;
      scrollbar-width: none;
    }
    .mood-chips::-webkit-scrollbar {
      display: none;
    }
    .mood-chip {
      flex: none;
      height: 32px;
      padding: 0 14px;
      border-radius: 16px;
      background: var(--lx-surface-2);
      border: 1.5px solid transparent;
      font-size: 0.9em;
      white-space: nowrap;
      line-height: 29px;
    }
    .mood-chip.selected {
      border-color: var(--lx-green);
      font-weight: 600;
    }
    :host([paged]) .mood-chips {
      margin: 0 0 8px;
    }
    .all-buttons .moods {
      width: auto;
      height: 44px;
      border-radius: 10px;
      background: var(--lx-surface-2);
    }
    .small .all-buttons .moods {
      height: 36px;
      background: var(--lx-control-bg);
    }
    .row .all-buttons .moods {
      width: 44px;
      height: 40px;
    }

    /* Tile: 6 columns x 2 rows. */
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
    .tile .all-buttons,
    .tile .controls {
      margin-top: auto;
    }
    .tile {
      --lx-control: 36px;
    }
    .controls {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      min-width: 0;
    }
    .row .slider {
      flex: none;
      width: 110px;
    }
    .row:has(.controls .moods) .slider {
      width: 56px;
    }
    .small .all {
      height: 36px;
      background: var(--lx-control-bg);
    }

    /* Row: 12 columns x 1 row. */
    .row {
      align-items: center;
      gap: 12px;
      padding: 0 8px 0 14px;
    }
    .row .all {
      width: 44px;
      height: 40px;
    }

    /* Full: the overview page. */
    .full {
      padding: 16px;
    }
    .title {
      text-align: center;
      color: var(--secondary-text-color);
      margin-bottom: 12px;
    }
    .title:has(.log-button) {
      position: relative;
      padding: 0 32px;
    }
    .title .log-button {
      position: absolute;
      top: 0;
      right: 0;
    }
    /* In a dialog, which has the name and the log button. */
    :host([in-dialog]) .title {
      display: none;
    }
    :host([paged]) .all-buttons {
      margin-bottom: 8px;
    }
    :host([paged]) .count {
      margin-top: 10px;
    }
    .count {
      display: flex;
      align-items: center;
      gap: 4px;
      font-weight: 600;
      margin: 16px 0 10px;
    }
    /* Larger than the line, without making it higher. */
    .clear {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      margin: -10px 0;
      color: var(--secondary-text-color);
      --mdc-icon-size: 18px;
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
    .member.fixed {
      cursor: default;
    }
    /* A selected room is lighter and bold, as in the app. */
    .member.selected {
      background: color-mix(in srgb, var(--primary-text-color) 18%, transparent);
    }
    .member.selected .member-name {
      font-weight: 700;
    }
    .member .slider {
      flex: none;
      width: clamp(42px, 100% - 226px, 140px);
    }
    .member .slider:has(+ .chevron) {
      width: clamp(48px, 100% - 200px, 140px);
    }
    /* Slider, switch and mood button: the slider takes what the name leaves. */
    .member:has(.slider + .switch + .moods) .slider {
      width: clamp(42px, 100% - 273px, 140px);
    }
    .member .slider:has(+ .moods) {
      width: clamp(42px, 100% - 221px, 140px);
    }
    .member .slider + .switch,
    .member .switch + .moods,
    .member .slider + .moods,
    .member .slider + .chevron,
    .member .switch + .chevron,
    .member .moods + .chevron {
      margin-left: -5px;
    }
    .small.unavailable .icon,
    .small.unavailable .status {
      opacity: 0.5;
    }
    .member.unavailable {
      opacity: 0.5;
    }
    .member-name {
      font-weight: 500;
    }
    .chevron {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      border-radius: 10px;
      background: var(--lx-control-bg);
      --mdc-icon-size: 22px;
    }
    /* A member's own page: its card without a frame, under our back button. */
    .detail {
      margin: 0 -16px -16px;
      --ha-card-background: none;
      --ha-card-border-width: 0;
      --ha-card-box-shadow: none;
    }
    .detail.own-bar {
      margin-top: -16px;
    }
    .detail > :not(.detail-bar) {
      height: auto;
    }
    .detail-bar {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 0 16px;
      color: var(--secondary-text-color);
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
    .missing {
      padding: 16px;
      color: var(--secondary-text-color);
    }
  `,
    rowSizeStyles,
    iconStyles,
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
