import { LitElement, html, nothing } from "lit";

import { dropOpens, opensSchema } from "../full-card/editor";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { MediaPlayerCardConfig } from "./card";
import { VOLUME_DOMAINS } from "./model";

const schema = (hass: HomeAssistant, config: MediaPlayerCardConfig) => [
  { name: "entity", selector: { entity: { filter: [{ domain: "media_player" }] } } },
  { name: "volume_entity", selector: { entity: { filter: [{ domain: VOLUME_DOMAINS }] } } },
  // The built-in name picker: entity, device, area, floor or own text.
  { name: "name", selector: { entity_name: {} }, context: { entity: "entity" } },
  {
    name: "layout",
    selector: {
      select: {
        mode: "dropdown",
        options: [
          { value: "wide", label: localize(hass, "mp_editor_layout_wide") },
          { value: "full", label: localize(hass, "mp_editor_layout_full") },
          { value: "tile", label: localize(hass, "editor_layout_tile") },
          { value: "row", label: localize(hass, "editor_layout_row") },
        ],
      },
    },
  },
  ...(config.layout === "full" ? [{ name: "activity_log", selector: { boolean: {} } }] : []),
  ...opensSchema(hass, config.layout !== "full"),
];

const LABELS: Record<string, StringKey> = {
  entity: "mp_editor_entity",
  volume_entity: "mp_editor_volume_entity",
  name: "editor_name",
  layout: "editor_layout",
  opens: "editor_opens",
  activity_log: "editor_activity_log",
};

/** Visual editor, built on Home Assistant's own `ha-form`. */
export class LoxoneMediaPlayerCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: MediaPlayerCardConfig;

  setConfig(config: MediaPlayerCardConfig): void {
    this._config = config;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ layout: "wide", opens: "full", activity_log: true, ...this._config }}
        .schema=${schema(this.hass, this._config)}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        .computeHelper=${(field: { name: string }) =>
          field.name === "volume_entity" ? localize(this.hass, "mp_editor_volume_help") : undefined}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: MediaPlayerCardConfig }>): void {
    ev.stopPropagation();
    const config = { ...ev.detail.value };
    if (config.activity_log !== false) delete config.activity_log;
    dropOpens(config);
    for (const key of ["name", "volume_entity"] as const) {
      if (!config[key]) delete config[key];
    }
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
