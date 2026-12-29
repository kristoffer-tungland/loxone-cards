import { LitElement, html, nothing } from "lit";

import { dropOpens, opensSchema } from "../full-card/editor";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { LightControllerCardConfig } from "./card";
import { LIGHT_CONTROLLER_MODEL } from "./model";
import { dropScenes, sceneSchema } from "./scene-editor";

const LABELS: Record<string, StringKey> = {
  name: "editor_name",
  entity: "editor_light",
  layout: "editor_layout",
  opens: "editor_opens",
  controls: "editor_controls",
  show_moods: "editor_show_moods",
  edit_moods: "editor_edit_moods",
  activity_log: "editor_activity_log",
  mood_source: "editor_mood_source",
  scenes: "editor_scenes",
};

/** Visual editor, built on Home Assistant's own `ha-form` and pickers. */
export class LoxoneLightControllerCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: LightControllerCardConfig;

  setConfig(config: LightControllerCardConfig): void {
    this._config = config;
  }

  private _schema() {
    const t = (key: StringKey) => localize(this.hass, key);
    return [
      {
        name: "entity",
        selector: {
          // With scenes, any light has moods.
          entity: {
            filter: [
              this._config!.mood_source === "scenes"
                ? { domain: "light" }
                : { domain: "light", integration: "loxone", device: { model: LIGHT_CONTROLLER_MODEL } },
            ],
          },
        },
      },
      // The built-in name picker: entity, device, area, floor or own text.
      { name: "name", selector: { entity_name: {} }, context: { entity: "entity" } },
      {
        type: "grid",
        name: "",
        schema: [
          {
            name: "layout",
            selector: {
              select: {
                mode: "dropdown",
                options: [
                  { value: "tile", label: t("editor_layout_tile") },
                  { value: "row", label: t("editor_layout_row") },
                  { value: "full", label: t("editor_layout_full") },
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
                  { value: "toggle", label: t("editor_controls_toggle") },
                  { value: "slider", label: t("editor_controls_slider") },
                  { value: "both", label: t("editor_controls_both") },
                ],
              },
            },
          },
        ],
      },
      { name: "show_moods", selector: { boolean: {} } },
      ...(this._config!.layout === "full" && this._config!.mood_source !== "scenes"
        ? [{ name: "edit_moods", selector: { boolean: {} } }]
        : []),
      ...(this._config!.layout === "full" ? [{ name: "activity_log", selector: { boolean: {} } }] : []),
      ...opensSchema(this.hass, this._config!.layout !== "full"),
      ...sceneSchema(this.hass, this._config!.mood_source),
    ];
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const data = { layout: "tile", controls: "toggle", show_moods: true, opens: "full", edit_moods: true, activity_log: true, mood_source: "effects", ...this._config };
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${this._schema()}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: LightControllerCardConfig }>): void {
    ev.stopPropagation();
    const config = { ...ev.detail.value };
    if (!config.name) delete config.name;
    if (config.activity_log !== false) delete config.activity_log;
    dropOpens(config);
    if (config.edit_moods !== false) delete config.edit_moods;
    dropScenes(config);
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
