import { LitElement, html, nothing } from "lit";

import { dropOpens, opensSchema } from "../full-card/editor";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { LightOverviewCardConfig } from "./card";
import { dropScenes, sceneSchema } from "../light-controller/scene-editor";
import { findLightGroups } from "./model";

const LABELS: Record<string, StringKey> = {
  entity: "editor_group",
  entities: "editor_lights",
  name: "editor_name",
  layout: "editor_layout",
  opens: "editor_opens",
  controls: "editor_controls",
  show_moods: "editor_show_moods",
  mood_chips: "editor_mood_chips",
  edit_moods: "editor_edit_moods",
  activity_log: "editor_activity_log",
  group_controls: "editor_group_controls",
  mood_source: "editor_mood_source",
  scenes: "editor_scenes_all",
};

/** Visual editor, built on Home Assistant's own `ha-form` and pickers. */
export class LoxoneLightOverviewCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: LightOverviewCardConfig;

  setConfig(config: LightOverviewCardConfig): void {
    this._config = config;
  }

  private _schema() {
    const t = (key: StringKey) => localize(this.hass, key);
    return [
      { name: "entity", selector: { entity: { include_entities: findLightGroups(this.hass!) } } },
      // Without a group: any lights.
      ...(this._config!.entity
        ? []
        : [{ name: "entities", selector: { entity: { multiple: true, filter: [{ domain: "light" }] } } }]),
      { name: "name", selector: { entity_name: {} }, context: { entity: "entity" } },
      {
        name: "layout",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "full", label: t("editor_layout_full") },
              { value: "tile", label: t("editor_layout_tile") },
              { value: "row", label: t("editor_layout_row") },
            ],
          },
        },
      },
      {
        name: "controls",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "none", label: t("editor_controls_none") },
              { value: "toggle", label: t("editor_controls_toggle") },
              { value: "slider", label: t("editor_controls_slider") },
              { value: "both", label: t("editor_controls_both") },
            ],
          },
        },
      },
      { name: "show_moods", selector: { boolean: {} } },
      ...(this._config!.layout === "tile" || this._config!.layout === "row" ? [] : [
            {
              name: "group_controls",
              selector: {
                select: {
                  mode: "dropdown",
                  options: [
                    { value: "buttons", label: t("editor_group_buttons") },
                    { value: "toggle", label: t("editor_controls_toggle") },
                    { value: "slider", label: t("editor_controls_slider") },
                    { value: "both", label: t("editor_controls_both") },
                  ],
                },
              },
            },
            { name: "mood_chips", selector: { boolean: {} } },
            ...(this._config!.mood_source === "scenes" ? [] : [{ name: "edit_moods", selector: { boolean: {} } }]),
            { name: "activity_log", selector: { boolean: {} } },
          ]),
      ...opensSchema(this.hass, this._config!.layout === "tile" || this._config!.layout === "row"),
      ...sceneSchema(this.hass, this._config!.mood_source),
    ];
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ layout: "full", opens: "full", controls: "none", show_moods: false, mood_chips: false, edit_moods: true, activity_log: true, group_controls: "buttons", mood_source: "effects", ...this._config }}
        .schema=${this._schema()}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: LightOverviewCardConfig }>): void {
    ev.stopPropagation();
    const config = { ...ev.detail.value };
    if (!config.name) delete config.name;
    if (config.activity_log !== false) delete config.activity_log;
    dropOpens(config);
    if (config.edit_moods !== false) delete config.edit_moods;
    dropScenes(config);
    if (!config.entity) delete config.entity;
    if (!config.entities?.length) delete config.entities;
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
