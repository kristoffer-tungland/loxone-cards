import { LitElement, css, html, nothing } from "lit";

import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { EnergyFlowCardConfig } from "./card";

const power = { entity: { domain: "sensor", device_class: "power" } };

const schema = (t: (key: StringKey) => string, flat: boolean) => [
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
  { name: "grid", selector: { entity: { ...power.entity, multiple: true } } },
  { name: "production", selector: power },
  { name: "storage", selector: power },
  { name: "storage_soc", selector: { entity: { domain: "sensor", device_class: "battery" } } },
  { name: "home", selector: power },
  // Groups need YAML; a plain list of consumers fits the entity picker.
  ...(flat ? [{ name: "nodes", selector: { entity: { ...power.entity, multiple: true } } }] : []),
  { name: "show_other", selector: { boolean: {} } },
  {
    name: "sort",
    selector: {
      select: {
        mode: "dropdown",
        options: [
          { value: "power", label: t("ef_editor_sort_power") },
          { value: "config", label: t("ef_editor_sort_config") },
        ],
      },
    },
  },
];

const LABELS: Record<string, StringKey> = {
  title: "editor_title",
  layout: "editor_layout",
  grid: "ef_editor_grid",
  production: "ef_editor_production",
  storage: "ef_editor_storage",
  storage_soc: "ef_editor_soc",
  home: "ef_editor_home",
  nodes: "ef_editor_nodes",
  show_other: "ef_editor_show_other",
  sort: "ef_editor_sort",
};

/** Visual editor, built on Home Assistant's own `ha-form`. */
export class LoxoneEnergyFlowCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: EnergyFlowCardConfig;

  setConfig(config: EnergyFlowCardConfig): void {
    this._config = config;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const flat = (this._config.nodes ?? []).every((node) => typeof node === "string");
    const grid = this._config.grid;
    const data = {
      layout: "full",
      show_other: true,
      sort: "power",
      ...this._config,
      grid: grid === undefined ? [] : Array.isArray(grid) ? grid : [grid],
    };
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${schema((key) => localize(this.hass, key), flat)}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
      ${flat ? nothing : html`<p class="note">${localize(this.hass, "ef_editor_nodes_yaml")}</p>`}
    `;
  }

  private _changed(ev: CustomEvent<{ value: EnergyFlowCardConfig }>): void {
    ev.stopPropagation();
    const config: Record<string, unknown> = { ...ev.detail.value };
    for (const key of ["title", "production", "storage", "storage_soc", "home"]) if (!config[key]) delete config[key];
    const grid = config.grid as string[] | undefined;
    if (!grid?.length) delete config.grid;
    else if (grid.length === 1) config.grid = grid[0];
    if (Array.isArray(config.nodes) && !config.nodes.length) delete config.nodes;
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }

  static styles = css`
    .note {
      color: var(--secondary-text-color);
      font-size: 0.9em;
    }
  `;
}
