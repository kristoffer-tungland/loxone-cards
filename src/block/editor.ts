/** The visual editor of the cards in `BlockCard`, on Home Assistant's own `ha-form`. */

import { LitElement, html, nothing } from "lit";

import { dropOpens, opensSchema } from "../full-card/editor";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { BlockCardConfig } from "./card";

export interface EditorField {
  name: string;
  label: StringKey;
  selector: Record<string, unknown>;
}

const LABELS: Record<string, StringKey> = {
  name: "editor_name",
  layout: "editor_layout",
  opens: "editor_opens",
  activity_log: "editor_activity_log",
};

export abstract class BlockCardEditor<Config extends BlockCardConfig = BlockCardConfig> extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  protected _config?: Config;

  /** The fields over the name, and those of the full layout. */
  protected abstract first(hass: HomeAssistant, config: Config): EditorField[];
  /** The label of `controls`; none for a card without. */
  protected readonly controls?: StringKey;
  /** Without one there is no log and no dialog of Home Assistant. */
  protected readonly hasEntity: boolean = true;
  /** Of the card's own fields: shown in the form, left out of the YAML. */
  protected readonly defaults: Record<string, unknown> = {};

  setConfig(config: Config): void {
    this._config = config;
  }

  protected render() {
    const { hass, _config: config } = this;
    if (!hass || !config) return nothing;
    const small = config.layout === "tile" || config.layout === "row";
    const first = this.first(hass, config);
    const labels: Record<string, StringKey> = {
      ...LABELS,
      ...Object.fromEntries(first.map(({ name, label }) => [name, label])),
      ...(this.controls ? { controls: this.controls } : {}),
    };
    const schema = [
      ...first.map(({ name, selector }) => ({ name, selector })),
      // The built-in name picker: entity, device, area, floor or own text.
      { name: "name", selector: this.hasEntity ? { entity_name: {} } : { text: {} }, ...(this.hasEntity ? { context: { entity: "entity" } } : {}) },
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
      ...opensSchema(hass, small && this.hasEntity),
      ...(!small && this.controls ? [{ name: "controls", selector: { boolean: {} } }] : []),
      ...(!small && this.hasEntity ? [{ name: "activity_log", selector: { boolean: {} } }] : []),
    ];
    return html`
      <ha-form
        .hass=${hass}
        .data=${{ layout: "full", opens: "full", controls: true, activity_log: true, ...this.defaults, ...config }}
        .schema=${schema}
        .computeLabel=${(field: { name: string }) => (labels[field.name] ? localize(this.hass, labels[field.name]) : field.name)}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: Config }>): void {
    ev.stopPropagation();
    const config = { ...ev.detail.value } as Record<string, unknown>;
    for (const [key, value] of Object.entries(config)) {
      if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete config[key];
    }
    // The form fills in the defaults; only what differs belongs in the YAML.
    for (const [key, value] of Object.entries(this.defaults)) if (config[key] === value) delete config[key];
    if (config.controls !== false) delete config.controls;
    if (config.activity_log !== false) delete config.activity_log;
    dropOpens(config);
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }
}
