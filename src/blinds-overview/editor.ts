import { LitElement, html, nothing } from "lit";

import { extraSchema } from "../blinds/editor";
import { dropOpens, opensSchema } from "../full-card/editor";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { BlindsOverviewCardConfig } from "./card";
import { EXTRAS } from "./card";
import { findCoverGroups } from "./model";

const LABELS: Record<string, StringKey> = {
  entity: "bo_editor_group",
  entities: "bo_editor_entities",
  name: "editor_name",
  layout: "editor_layout",
  opens: "editor_opens",
  controls: "bo_editor_controls",
  extra_button: "bl_editor_extra",
  activity_log: "editor_activity_log",
};

/** Visual editor, built on Home Assistant's own `ha-form`. */
export class LoxoneBlindsOverviewCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: BlindsOverviewCardConfig;

  setConfig(config: BlindsOverviewCardConfig): void {
    this._config = config;
  }

  private _schema() {
    const t = (key: StringKey) => localize(this.hass, key);
    const { entity, layout } = this._config!;
    const small = layout === "tile" || layout === "row";
    return [
      { name: "entity", selector: { entity: { include_entities: findCoverGroups(this.hass!) } } },
      // Without a group: any covers.
      ...(entity
        ? []
        : [{ name: "entities", selector: { entity: { multiple: true, filter: [{ domain: "cover" }] } } }]),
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
      ...(small
        ? [extraSchema(this.hass!, EXTRAS), ...opensSchema(this.hass, true)]
        : [{ name: "controls", selector: { boolean: {} } }, { name: "activity_log", selector: { boolean: {} } }]),
    ];
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ layout: "full", opens: "full", controls: false, extra_button: "shade", activity_log: true, ...this._config }}
        .schema=${this._schema()}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: BlindsOverviewCardConfig }>): void {
    ev.stopPropagation();
    const config = { ...ev.detail.value };
    if (!config.name) delete config.name;
    if (config.activity_log !== false) delete config.activity_log;
    dropOpens(config);
    if (!config.entity) delete config.entity;
    if (!config.entities?.length) delete config.entities;
    if (!config.controls) delete config.controls;
    if (config.extra_button === "shade") delete config.extra_button;
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}
