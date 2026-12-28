import { LitElement, html, nothing } from "lit";

import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { BlindsCardConfig } from "./card";

const schema = (hass: HomeAssistant) => [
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
];

const LABELS: Record<string, StringKey> = {
  entity: "bl_editor_entity",
  name: "editor_name",
  layout: "editor_layout",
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
        .data=${{ layout: "full", ...this._config }}
        .schema=${schema(this.hass)}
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
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
