import { LitElement, html, nothing } from "lit";

import { dropOpens, opensSchema } from "../full-card/editor";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { BlindsCardConfig } from "./card";
import { EXTRA_BUTTONS, type ExtraButton } from "./model";

export const EXTRA_LABELS: Record<ExtraButton, StringKey> = {
  shade: "bl_shade",
  sun: "bl_sun",
  stop: "bl_stop",
  slats: "bl_editor_slats",
  position: "bl_editor_position",
  none: "editor_controls_none",
};

/** The dropdown for the extra button of a tile or row. */
export const extraSchema = (hass: HomeAssistant, options: readonly ExtraButton[]) => ({
  name: "extra_button",
  selector: {
    select: {
      mode: "dropdown",
      options: options.map((value) => ({ value, label: localize(hass, EXTRA_LABELS[value]) })),
    },
  },
});

const schema = (hass: HomeAssistant, config: BlindsCardConfig) => [
  {
    name: "entity",
    selector: {
      entity: { filter: [{ domain: "cover", device_class: ["blind", "shutter", "curtain", "awning", "window", "shade"] }] },
    },
  },
  // The built-in name picker: entity, device, area, floor or own text.
  { name: "name", selector: { entity_name: {} }, context: { entity: "entity" } },
  {
    name: "layout",
    selector: {
      select: {
        mode: "dropdown",
        options: [
          { value: "full", label: localize(hass, "editor_layout_full") },
          { value: "tile", label: localize(hass, "editor_layout_tile") },
          { value: "row", label: localize(hass, "editor_layout_row") },
        ],
      },
    },
  },
  ...(config.layout === "tile" || config.layout === "row" ? [extraSchema(hass, EXTRA_BUTTONS), ...opensSchema(hass, true)] : [{ name: "activity_log", selector: { boolean: {} } }]),
  ...(config.extra_button === "position"
    ? [
        {
          name: "favorite_position",
          selector: { number: { min: 0, max: 100, step: 5, mode: "slider", unit_of_measurement: "%" } },
        },
      ]
    : []),
];

const LABELS: Record<string, StringKey> = {
  entity: "bl_editor_entity",
  name: "editor_name",
  layout: "editor_layout",
  opens: "editor_opens",
  extra_button: "bl_editor_extra",
  favorite_position: "bl_editor_favorite",
  activity_log: "editor_activity_log",
};

/** Visual editor, built on Home Assistant's own `ha-form`. */
export class LoxoneBlindsCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: BlindsCardConfig;

  setConfig(config: BlindsCardConfig): void {
    this._config = config;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ layout: "full", opens: "full", extra_button: "shade", favorite_position: 50, activity_log: true, ...this._config }}
        .schema=${schema(this.hass, this._config)}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: BlindsCardConfig }>): void {
    ev.stopPropagation();
    const config = { ...ev.detail.value };
    if (!config.name) delete config.name;
    if (config.activity_log !== false) delete config.activity_log;
    dropOpens(config);
    // The form fills in the defaults; only what differs belongs in the YAML.
    if (config.extra_button === "shade") delete config.extra_button;
    if (config.extra_button !== "position") delete config.favorite_position;
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
