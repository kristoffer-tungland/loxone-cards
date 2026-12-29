import { LitElement, html, nothing } from "lit";

import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { GateCardConfig } from "./card";

const SCHEMA = [
  {
    name: "entity",
    selector: { entity: { filter: [{ domain: "cover", device_class: ["garage", "gate", "door"] }] } },
  },
  // The built-in name picker: entity, device, area, floor or own text.
  { name: "name", selector: { entity_name: {} }, context: { entity: "entity" } },
  { name: "activity_log", selector: { boolean: {} } },
];

const LABELS: Record<string, StringKey> = {
  entity: "gt_editor_entity",
  name: "editor_name",
  activity_log: "editor_activity_log",
};

/** Visual editor, built on Home Assistant's own `ha-form`. */
export class LoxoneGateCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: GateCardConfig;

  setConfig(config: GateCardConfig): void {
    this._config = config;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ activity_log: true, ...this._config }}
        .schema=${SCHEMA}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: GateCardConfig }>): void {
    ev.stopPropagation();
    const config = { ...ev.detail.value };
    if (!config.name) delete config.name;
    if (config.activity_log !== false) delete config.activity_log;
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
