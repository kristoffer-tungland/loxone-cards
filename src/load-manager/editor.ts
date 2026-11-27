import { LitElement, html, nothing } from "lit";

import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { LoadManagerCardConfig } from "./card";

const SCHEMA = [
  {
    name: "device",
    selector: {
      device: { filter: [{ integration: "loxone", model: "LoadManager" }] },
    },
  },
  { name: "title", selector: { text: {} } },
  { name: "show_loads", selector: { boolean: {} } },
  { name: "shorten_names", selector: { boolean: {} } },
];

const LABELS: Record<string, StringKey> = {
  device: "editor_device",
  title: "editor_title",
  show_loads: "editor_show_loads",
  shorten_names: "editor_shorten_names",
};

/** Visual editor, built on Home Assistant's own `ha-form`. */
export class LoxoneLoadManagerCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: LoadManagerCardConfig;

  setConfig(config: LoadManagerCardConfig): void {
    this._config = config;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const data = { show_loads: true, shorten_names: true, ...this._config };
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${SCHEMA}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: LoadManagerCardConfig }>): void {
    ev.stopPropagation();
    const config = { ...ev.detail.value };
    if (!config.title) delete config.title;
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
