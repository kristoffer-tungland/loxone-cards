import { LitElement, html, nothing } from "lit";

import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { ControlCardConfig } from "./card";
import { defaultShowStatus, isTemplate, resolveControls, selectAttributes, supportedControls, type ControlKind } from "./model";

const LABELS: Record<string, StringKey> = {
  entity: "cc_editor_entity",
  name: "editor_name",
  icon: "cc_editor_icon",
  color: "cc_editor_color",
  layout: "editor_layout",
  label: "cc_editor_label",
  show_status: "cc_editor_show_status",
  state_content: "cc_editor_state_content",
  status: "cc_editor_status",
  active_states: "cc_editor_active_states",
  controls: "editor_controls",
  buttons: "cc_editor_buttons",
  dropdown_entity: "cc_editor_dropdown_entity",
  dropdown_attribute: "cc_editor_dropdown_attribute",
  dropdown_icon: "cc_editor_dropdown_icon",
  dropdown_scenes: "cc_editor_dropdown_scenes",
  tap_action: "cc_editor_tap",
  hold_action: "cc_editor_hold",
};

/** Visual editor, built on Home Assistant's own `ha-form` and pickers. */
export class LoxoneControlCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: ControlCardConfig;

  setConfig(config: ControlCardConfig): void {
    this._config = config;
  }

  private _stateObj() {
    return this._config?.entity ? this.hass?.states[this._config.entity] : undefined;
  }

  private _schema() {
    const t = (key: StringKey) => localize(this.hass, key);
    const config = this._config!;
    const stateObj = this._stateObj();
    const kinds = stateObj ? supportedControls(stateObj) : [];
    const source = config.dropdown_entity ? this.hass?.states[config.dropdown_entity] : stateObj;
    const choices = source ? selectAttributes(source) : [];
    const choiceLabel = (choice: string) =>
      choice === "state" ? t("cc_choice_state") : choice === "percentage" ? t("cc_choice_speed") : attributeName(choice);
    const field = (key: StringKey, selector: Record<string, unknown>) => ({ label: t(key), selector });
    return [
      { name: "entity", selector: { entity: {} } },
      // The name picker composes from an entity; without one it is plain text.
      config.entity && !isTemplate(config.name)
        ? { name: "name", selector: { entity_name: {} }, context: { entity: "entity" } }
        : { name: "name", selector: { template: {} } },
      {
        type: "grid",
        name: "",
        schema: [
          { name: "icon", selector: { icon: {} }, context: { icon_entity: "entity" } },
          { name: "color", selector: { ui_color: {} } },
        ],
      },
      {
        name: "layout",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "tile", label: t("editor_layout_tile") },
              { value: "row", label: t("editor_layout_row") },
              { value: "button", label: t("cc_editor_layout_button") },
            ],
          },
        },
      },
      ...(kinds.length && config.layout !== "button"
        ? [
            {
              name: "controls",
              selector: {
                select: {
                  multiple: true,
                  mode: "list",
                  options: kinds.map((kind) => ({ value: kind, label: t(`cc_kind_${kind}` as StringKey) })),
                },
              },
            },
          ]
        : []),
      ...(config.layout !== "button"
        ? [
            {
              name: "buttons",
              selector: {
                object: {
                  multiple: true,
                  label_field: "name",
                  description_field: "entity",
                  fields: {
                    name: field("cc_editor_button_name", { text: {} }),
                    entity: field("cc_editor_button_entity", { entity: {} }),
                    icon: field("cc_editor_icon", { icon: {} }),
                    color: field("cc_editor_color", { ui_color: {} }),
                    active_states: field("cc_editor_active_states", { text: {} }),
                    tap_action: field("cc_editor_tap", { ui_action: {} }),
                    hold_action: field("cc_editor_hold", { ui_action: {} }),
                  },
                },
              },
            },
          ]
        : []),
      ...(config.layout !== "button"
        ? [
            {
              name: "dropdown",
              type: "expandable",
              flatten: true,
              title: t("cc_editor_dropdown"),
              schema: [
                {
                  name: "dropdown_entity",
                  selector: {
                    entity: {
                      include_entities: Object.values(this.hass!.states)
                        .filter((item) => selectAttributes(item).length)
                        .map((item) => item.entity_id),
                    },
                  },
                },
                ...(choices.length > 1
                  ? [
                      {
                        name: "dropdown_attribute",
                        selector: {
                          select: {
                            mode: "dropdown",
                            options: choices.map((value) => ({ value, label: choiceLabel(value) })),
                          },
                        },
                      },
                    ]
                  : []),
                {
                  name: "dropdown_scenes",
                  selector: { entity: { multiple: true, reorder: true, filter: [{ domain: "scene" }] } },
                },
                { name: "dropdown_icon", selector: { icon: {} } },
              ],
            },
          ]
        : []),
      {
        name: "appearance",
        type: "expandable",
        flatten: true,
        title: t("cc_editor_appearance"),
        schema: [
          ...(stateObj
            ? [
                { name: "show_status", selector: { boolean: {} } },
                { name: "state_content", selector: { ui_state_content: {} }, context: { filter_entity: "entity" } },
              ]
            : []),
          { name: "status", selector: { template: {} } },
          { name: "label", selector: { text: {} } },
          ...(stateObj ? [{ name: "active_states", selector: { text: {} } }] : []),
        ],
      },
      {
        name: "interactions",
        type: "expandable",
        flatten: true,
        title: t("cc_editor_interactions"),
        schema: [
          { name: "tap_action", selector: { ui_action: {} } },
          { name: "hold_action", selector: { ui_action: {} } },
        ],
      },
    ];
  }

  /** What the card does without the setting. */
  private _defaults() {
    const stateObj = this._stateObj();
    const controls = resolveControls(stateObj, this._config?.controls);
    return {
      controls,
      show_status: this._config?.state_content !== undefined || defaultShowStatus(stateObj, controls),
    };
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const { active_states } = this._config;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{
          layout: "tile",
          ...this._defaults(),
          ...this._config,
          ...(Array.isArray(active_states) ? { active_states: active_states.join(", ") } : {}),
        }}
        .schema=${this._schema()}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
    `;
  }

  private _changed(ev: CustomEvent<{ value: ControlCardConfig }>): void {
    ev.stopPropagation();
    const old = this._config!;
    const config = { ...ev.detail.value };
    const defaults = this._defaults();
    // What the form only shows as a default stays out, so it follows the entity.
    if (old.show_status === undefined && config.show_status === defaults.show_status) delete config.show_status;
    if (old.controls === undefined && same(config.controls, defaults.controls)) delete config.controls;
    if (config.entity !== old.entity) {
      // The old entity's choices say nothing about the new one.
      delete config.controls;
      delete config.state_content;
      delete config.active_states;
      delete config.show_status;
    }
    const source = config.dropdown_entity ?? config.entity;
    if (source !== (old.dropdown_entity ?? old.entity)) delete config.dropdown_attribute;
    for (const key of ["dropdown_entity", "dropdown_attribute", "dropdown_icon", "entity", "name", "icon", "color", "label", "status", "active_states"]) {
      if (!config[key]) delete config[key];
    }
    if (!config.buttons?.length) delete config.buttons;
    if (!config.dropdown_scenes?.length) delete config.dropdown_scenes;
    if (!config.state_content?.length) delete config.state_content;
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }
}

/** "fan_mode" → "Fan mode". */
function attributeName(attribute: string): string {
  const text = attribute.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function same(a: ControlKind[] | undefined, b: ControlKind[]): boolean {
  return !!a && a.length === b.length && a.every((kind) => b.includes(kind));
}
