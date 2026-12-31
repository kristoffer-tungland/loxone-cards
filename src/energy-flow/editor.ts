import { LitElement, css, html, nothing, type TemplateResult } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { dropOpens, opensSchema } from "../full-card/editor";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { EnergyFlowCardConfig } from "./card";
import type { FlowNodeEntry } from "./model";
import { isMonitor } from "./monitor";
import {
  addTo,
  canIndent,
  indent,
  isGroup,
  move,
  outdent,
  removeAt,
  setAt,
  updateAt,
  type Path,
} from "./tree-edit";

const power = { entity: { domain: "sensor", device_class: "power" } };

const schema = (hass: HomeAssistant, t: (key: StringKey) => string, small: boolean, monitor: boolean) => [
  { name: "entity", selector: { entity: { include_entities: Object.values(hass.states).filter(isMonitor).map((state) => state.entity_id) } } },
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
  // Loxone's monitor knows them itself.
  ...(monitor
    ? []
    : [
        { name: "grid", selector: { entity: { ...power.entity, multiple: true } } },
        { name: "production", selector: power },
        { name: "storage", selector: power },
        { name: "storage_soc", selector: { entity: { domain: "sensor", device_class: "battery" } } },
        { name: "home", selector: power },
      ]),
  { name: "show_other", selector: { boolean: {} } },
];

const LABELS: Record<string, StringKey> = {
  entity: "ef_editor_entity",
  title: "editor_title",
  layout: "editor_layout",
  opens: "editor_opens",
  grid: "ef_editor_grid",
  production: "ef_editor_production",
  storage: "ef_editor_storage",
  storage_soc: "ef_editor_soc",
  home: "ef_editor_home",
  show_other: "ef_editor_show_other",
};

/** Visual editor: Home Assistant's own `ha-form`, and below it the consumers as a tree of groups. */
export class LoxoneEnergyFlowCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
    _open: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: EnergyFlowCardConfig;
  /** Consumers whose name and icon are shown, by path. */
  private _open = new Set<string>();

  setConfig(config: EnergyFlowCardConfig): void {
    this._config = config;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const grid = this._config.grid;
    const data = {
      layout: "full",
      opens: "full",
      show_other: true,
      ...this._config,
      grid: grid === undefined ? [] : Array.isArray(grid) ? grid : [grid],
    };
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${schema(this.hass, (key) => localize(this.hass, key), data.layout !== "full", Boolean(data.entity))}
        .computeLabel=${(field: { name: string }) =>
          LABELS[field.name] ? localize(this.hass, LABELS[field.name]) : field.name}
        @value-changed=${this._changed}
      ></ha-form>
      ${this._config.entity
        ? nothing
        : html`<div class="nodes">
            <div class="heading">${this._t("ef_editor_nodes")}</div>
            <p class="note">${this._t("ef_editor_nodes_help")}</p>
            ${this._renderList(this._config.nodes ?? [], [])}
          </div>`}
    `;
  }

  private _t(key: StringKey): string {
    return localize(this.hass, key);
  }

  private _renderList(list: FlowNodeEntry[], parent: Path): TemplateResult {
    return html`<div class="list">
      ${list.map((entry, index) => this._renderEntry(entry, [...parent, index], list.length))}
      <div class="add">
        <button @click=${() => this._edit((nodes) => addTo(nodes, parent, ""))}>
          <ha-icon icon="mdi:plus"></ha-icon>${this._t("ef_editor_add_consumer")}
        </button>
        <button
          @click=${() => this._edit((nodes) => addTo(nodes, parent, { name: this._t("ef_editor_new_group"), nodes: [] }))}
        >
          <ha-icon icon="mdi:folder-plus-outline"></ha-icon>${this._t("ef_editor_add_group")}
        </button>
      </div>
    </div>`;
  }

  private _renderEntry(entry: FlowNodeEntry, path: Path, count: number): TemplateResult {
    const node = typeof entry === "string" ? { entity: entry } : entry;
    const key = path.join(".");
    const group = isGroup(entry);
    const open = group || this._open.has(key);
    const set = (fields: Record<string, string>) => this._edit((nodes) => updateAt(nodes, path, fields));
    return html`<div class="entry ${group ? "group" : ""}">
      <div class="head">
        ${group
          ? html`<ha-icon class="kind" .icon=${node.icon || "mdi:format-list-bulleted"}></ha-icon>
              ${this._selector({ text: {} }, node.name ?? "", "ef_editor_group_name", (value) => set({ name: value }))}`
          : this._selector(
              { entity: power.entity },
              node.entity ?? "",
              "ef_editor_consumer",
              (value) => this._edit((nodes) => (open ? updateAt(nodes, path, { entity: value }) : setAt(nodes, path, value))),
            )}
        <div class="actions">
          ${group
            ? nothing
            : this._action(open ? "mdi:chevron-up" : "mdi:pencil-outline", "ef_editor_details", false, () => {
                const next = new Set(this._open);
                if (open) next.delete(key);
                else next.add(key);
                this._open = next;
              })}
          ${this._action("mdi:arrow-up", "ef_editor_move_up", path[path.length - 1] === 0, () =>
            this._edit((nodes) => move(nodes, path, -1)),
          )}
          ${this._action("mdi:arrow-down", "ef_editor_move_down", path[path.length - 1] === count - 1, () =>
            this._edit((nodes) => move(nodes, path, 1)),
          )}
          ${this._action("mdi:format-indent-increase", "ef_editor_indent", !canIndent(this._config!.nodes ?? [], path), () =>
            this._edit((nodes) => indent(nodes, path)),
          )}
          ${this._action("mdi:format-indent-decrease", "ef_editor_outdent", path.length < 2, () =>
            this._edit((nodes) => outdent(nodes, path)),
          )}
          ${this._action("mdi:delete-outline", "ef_editor_remove", false, () => this._edit((nodes) => removeAt(nodes, path)))}
        </div>
      </div>
      ${open
        ? html`<div class="details">
            ${group
              ? this._selector({ entity: power.entity }, node.entity ?? "", "ef_editor_group_entity", (value) => set({ entity: value }))
              : this._selector({ text: {} }, node.name ?? "", "ef_editor_name", (value) => set({ name: value }))}
            ${this._selector({ icon: {} }, node.icon ?? "", "ef_editor_icon", (value) => set({ icon: value }))}
          </div>`
        : nothing}
      ${group ? html`<div class="members">${this._renderList(node.nodes ?? [], path)}</div>` : nothing}
    </div>`;
  }

  private _selector(selector: Record<string, unknown>, value: string, label: StringKey, changed: (value: string) => void) {
    return html`<ha-selector
      class="field"
      .hass=${this.hass}
      .selector=${selector}
      .value=${value}
      .label=${this._t(label)}
      .required=${false}
      @value-changed=${(ev: CustomEvent<{ value?: string }>) => {
        ev.stopPropagation();
        changed(ev.detail.value ?? "");
      }}
    ></ha-selector>`;
  }

  private _action(icon: string, label: StringKey, disabled: boolean, run: () => void) {
    return html`<button class="action" title=${this._t(label)} aria-label=${this._t(label)} ?disabled=${disabled} @click=${run}>
      <ha-icon .icon=${icon}></ha-icon>
    </button>`;
  }

  /** A change of the consumer tree, sent as a new config. */
  private _edit(change: (nodes: FlowNodeEntry[]) => FlowNodeEntry[]): void {
    const nodes = change(this._config!.nodes ?? []);
    const config: Record<string, unknown> = { ...this._config, nodes };
    if (!nodes.length) delete config.nodes;
    this._open = new Set();
    this._config = config as EnergyFlowCardConfig;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  private _changed(ev: CustomEvent<{ value: EnergyFlowCardConfig }>): void {
    ev.stopPropagation();
    const config: Record<string, unknown> = { ...ev.detail.value };
    for (const key of ["entity", "title", "production", "storage", "storage_soc", "home"]) if (!config[key]) delete config[key];
    const grid = config.grid as string[] | undefined;
    if (!grid?.length) delete config.grid;
    else if (grid.length === 1) config.grid = grid[0];
    dropOpens(config);
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }),
    );
  }

  static styles = [css`
    .nodes {
      margin-top: 24px;
    }
    .heading {
      font-weight: 500;
    }
    .note {
      margin: 4px 0 12px;
      color: var(--secondary-text-color);
      font-size: 0.9em;
    }
    .list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .entry {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .entry.group {
      padding: 8px;
      border: 1px solid var(--divider-color);
      border-radius: 12px;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .field {
      flex: 1;
      min-width: 0;
    }
    .kind {
      flex: none;
      color: var(--secondary-text-color);
    }
    .actions {
      flex: none;
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      max-width: 120px;
    }
    button {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      cursor: pointer;
      color: var(--primary-text-color);
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
      border-radius: 8px;
    }
    .action {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      --mdc-icon-size: 20px;
    }
    .action:hover {
      background: var(--secondary-background-color);
    }
    .action:disabled {
      opacity: 0.3;
      cursor: default;
      background: none;
    }
    .details {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding-left: 16px;
    }
    .details .field {
      flex: 1 1 200px;
    }
    .members {
      padding-left: 16px;
      border-left: 2px solid var(--divider-color);
    }
    .add {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .add button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 18px;
      border: 1px solid var(--divider-color);
      color: var(--primary-color);
      font-weight: 500;
      --mdc-icon-size: 18px;
    }
  `, noTapZoom];
}
