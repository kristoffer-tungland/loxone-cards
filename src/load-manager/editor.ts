import { LitElement, html, nothing } from "lit";

import { dropOpens, opensSchema } from "../full-card/editor";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { LoadManagerCardConfig } from "./card";

const schema = (hass: HomeAssistant, t: (key: StringKey) => string, small: boolean) => [
  {
    name: "device",
    selector: {
      device: { filter: [{ integration: "loxone", model: "LoadManager" }] },
    },
  },
  { name: "title", selector: { text: {} } },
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
  { name: "show_loads", selector: { boolean: {} } },
  {
    name: "loads",
    selector: {
      select: {
        mode: "dropdown",
        options: [
          { value: "list", label: t("editor_loads_list") },
          { value: "chips", label: t("editor_loads_chips") },
        ],
      },
    },
  },
  { name: "shorten_names", selector: { boolean: {} } },
  { name: "activity_log", selector: { boolean: {} } },
];

const LABELS: Record<string, StringKey> = {
  device: "editor_device",
  title: "editor_title",
  layout: "editor_layout",
  opens: "editor_opens",
  show_loads: "editor_show_loads",
  loads: "editor_loads",
  shorten_names: "editor_shorten_names",
  activity_log: "editor_activity_log",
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
    const data = { layout: "full", opens: "full", show_loads: true, loads: "list", shorten_names: true, activity_log: true, ...this._config };
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${schema(this.hass, (key) => localize(this.hass, key), data.layout !== "full")}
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
    if (config.activity_log !== false) delete config.activity_log;
    dropOpens(config);
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
