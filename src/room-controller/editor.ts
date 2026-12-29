import { LitElement, html, nothing } from "lit";

import { dropOpens, opensSchema } from "../full-card/editor";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { RoomControllerCardConfig } from "./card";
import { ROOM_CONTROLLER_MODEL } from "./model";

const schema = (hass: HomeAssistant, t: (key: StringKey) => string, small: boolean) => [
  {
    name: "entity",
    selector: {
      entity: {
        filter: [{ domain: "climate", integration: "loxone", device: { model: ROOM_CONTROLLER_MODEL } }],
      },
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
          { value: "full", label: t("editor_layout_full") },
          { value: "tile", label: t("editor_layout_tile") },
          { value: "row", label: t("editor_layout_row") },
        ],
      },
    },
  },
  ...opensSchema(hass, small),
  { name: "heating_power", selector: { entity: { filter: [{ domain: "sensor", device_class: "power" }] } } },
  { name: "heating_energy", selector: { entity: { filter: [{ domain: "sensor", device_class: "energy" }] } } },
  {
    type: "grid",
    name: "",
    schema: [
      { name: "show_insights", selector: { boolean: {} } },
      { name: "hours", selector: { number: { min: 1, max: 168, mode: "box" } } },
    ],
  },
  { name: "activity_log", selector: { boolean: {} } },
];

const LABELS: Record<string, StringKey> = {
  entity: "editor_entity",
  name: "editor_name",
  heating_power: "editor_heating_power",
  heating_energy: "editor_heating_energy",
  show_insights: "editor_show_insights",
  layout: "editor_layout",
  opens: "editor_opens",
  hours: "editor_hours",
  activity_log: "editor_activity_log",
};

/** Visual editor, built on Home Assistant's own `ha-form`. */
export class LoxoneRoomControllerCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: RoomControllerCardConfig;

  setConfig(config: RoomControllerCardConfig): void {
    this._config = config;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const layout = this._config.layout ?? (this._config.compact ? "tile" : "full");
    const data = { show_insights: true, hours: 24, opens: "full", activity_log: true, ...this._config, layout };
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${schema(this.hass, (key) => localize(this.hass, key), layout !== "full")}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: RoomControllerCardConfig }>): void {
    ev.stopPropagation();
    const config = { ...ev.detail.value };
    delete config.compact; // replaced by `layout`
    if (config.activity_log !== false) delete config.activity_log;
    dropOpens(config);
    for (const key of ["name", "heating_power", "heating_energy"] as const) {
      if (!config[key]) delete config[key];
    }
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
