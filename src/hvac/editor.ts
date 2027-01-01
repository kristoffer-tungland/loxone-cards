import { LitElement, html, nothing } from "lit";

import { dropOpens, opensSchema } from "../full-card/editor";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { HvacCardConfig } from "./card";

const schema = (hass: HomeAssistant, config: HvacCardConfig) => [
  {
    name: "entity",
    selector: { entity: { filter: [{ domain: "sensor", integration: "loxone" }] } },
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
  ...(config.layout === "tile" || config.layout === "row"
    ? opensSchema(hass, true)
    : [
        { name: "controls", selector: { boolean: {} } },
        { name: "rooms", selector: { boolean: {} } },
        { name: "activity_log", selector: { boolean: {} } },
      ]),
];

const LABELS: Record<string, StringKey> = {
  entity: "hv_editor_entity",
  name: "editor_name",
  layout: "editor_layout",
  opens: "editor_opens",
  controls: "hv_editor_controls",
  rooms: "hv_editor_rooms",
  activity_log: "editor_activity_log",
};

/** Visual editor, built on Home Assistant's own `ha-form`. */
export class LoxoneHvacCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: HvacCardConfig;

  setConfig(config: HvacCardConfig): void {
    this._config = config;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ layout: "full", opens: "full", controls: true, rooms: true, activity_log: true, ...this._config }}
        .schema=${schema(this.hass, this._config)}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: HvacCardConfig }>): void {
    ev.stopPropagation();
    const config = { ...ev.detail.value };
    if (!config.name) delete config.name;
    // The form fills in the defaults; only what differs belongs in the YAML.
    if (config.controls !== false) delete config.controls;
    if (config.rooms !== false) delete config.rooms;
    if (config.activity_log !== false) delete config.activity_log;
    dropOpens(config);
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
