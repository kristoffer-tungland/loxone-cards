/**
 * Energy flow in the style of Loxone's Energy Flow Monitor: the grid (and
 * solar and battery, if any) feeding the home, and the home split into
 * consumers and groups of consumers.
 *
 * From Loxone's own Energy Flow Monitor (PyLoxone 0.18.0, see `monitor.ts`), or
 * from power sensors chosen in the options (Loxone meters or any other), which
 * is what this file does. Kept free of Lit and the DOM so it can be unit tested.
 */

import { stripCommonPrefix } from "../load-manager/names";
import { isMonitor } from "./monitor";
import type { HassEntityState, HomeAssistant } from "../types";

/** A consumer, or a group of consumers when it has `nodes`. */
export interface FlowNodeConfig {
  entity?: string;
  name?: string;
  icon?: string;
  nodes?: FlowNodeEntry[];
}

/** An entity id is short for `{ entity }`. */
export type FlowNodeEntry = string | FlowNodeConfig;

export interface EnergyFlowConfig {
  /** Loxone's Energy Flow Monitor; the power sensors below are then not used. */
  entity?: string;
  /** Power from the grid: + import, − export. Several are added up. */
  grid?: string | string[];
  /** Solar power. */
  production?: string;
  /** Battery power: + discharging (to the home), − charging, as in Home Assistant's energy dashboard. */
  storage?: string;
  /** Battery level in %. */
  storage_soc?: string;
  /** The home's consumption; default: grid + solar + battery. */
  home?: string;
  nodes?: FlowNodeEntry[];
  /** The part of a total its consumers do not explain, as "Other" (default true). */
  show_other?: boolean;
}

export interface FlowNode {
  /** Path from the top, e.g. "2.0" for the first consumer of the third group. */
  id: string;
  name: string;
  icon?: string;
  entityId?: string;
  stateObj?: HassEntityState;
  /** kW; null when unknown. */
  power: number | null;
  /** Of the parent's total, 0–1. */
  share: number;
  children: FlowNode[];
  /** The rest of the total, not a consumer of its own. */
  other?: boolean;
  /** Its name in Loxone's Energy Flow Monitor. */
  uuid?: string;
  /** The energy in the other direction in a period. */
  back?: number | null;
  /** The level of a battery in %. */
  level?: number;
}

export interface EnergyFlowView {
  grid: number | null;
  gridEntities: string[];
  hasProduction: boolean;
  production: number | null;
  hasStorage: boolean;
  storage: number | null;
  soc: number | null;
  home: number | null;
  /** The configured home sensor; otherwise home is computed. */
  homeEntity?: string;
  nodes: FlowNode[];
  /** Nothing configured is available. */
  missing: boolean;
}

/** Less than this (kW) counts as nothing, so that meter noise draws no flow or "Other". */
export const IDLE_KW = 0.01;

/** The power of a sensor in kW, whatever its unit (W, kW, MW). */
export function powerKw(stateObj: HassEntityState | undefined): number | null {
  if (!stateObj) return null;
  const value = Number.parseFloat(stateObj.state);
  if (!Number.isFinite(value)) return null;
  const unit = String(stateObj.attributes.unit_of_measurement ?? "kW").trim();
  if (unit === "W") return value / 1000;
  if (unit === "MW") return value * 1000;
  if (unit === "GW") return value * 1_000_000;
  return value;
}

const sum = (values: Array<number | null>): number | null => {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};

const asList = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value.filter(Boolean) : value ? [value] : [];

const asNode = (entry: FlowNodeEntry): FlowNodeConfig => (typeof entry === "string" ? { entity: entry } : entry);

/** A consumer's default name: its device's ("Meter TV"), else the entity's. */
function defaultName(hass: HomeAssistant, entityId: string | undefined): string {
  if (!entityId) return "";
  const entry = hass.entities[entityId];
  const device = entry?.device_id ? hass.devices[entry.device_id] : undefined;
  return (
    device?.name_by_user ||
    device?.name ||
    String(hass.states[entityId]?.attributes.friendly_name ?? "") ||
    entityId
  );
}

function buildNodes(
  hass: HomeAssistant,
  entries: FlowNodeEntry[],
  config: EnergyFlowConfig,
  path: string,
  total: number | null,
): FlowNode[] {
  // A consumer just added in the editor has no sensor yet.
  const configs = entries.filter((entry) => entry !== "").map(asNode);
  const built = configs.map((node, index) => {
    const id = path ? `${path}.${index}` : String(index);
    const own = node.entity ? powerKw(hass.states[node.entity]) : null;
    const childTotal = own;
    const children = node.nodes?.length ? buildNodes(hass, node.nodes, config, id, childTotal) : [];
    // A group without a sensor of its own is the sum of its consumers.
    const power =
      own ?? (children.length ? sum(children.filter((child) => !child.other).map((child) => child.power)) : null);
    if (children.length && own === null) {
      for (const child of children) child.share = share(child.power, power);
    }
    return {
      id,
      name: node.name ?? "",
      fallback: defaultName(hass, node.entity) || (node.nodes?.length ? id : ""),
      icon: node.icon,
      entityId: node.entity,
      stateObj: node.entity ? hass.states[node.entity] : undefined,
      power,
      share: 0,
      children,
    };
  });
  // Names without what they all share ("Meter TV", "Meter Oven" → "TV", "Oven").
  const unnamed = built.filter((node) => !node.name);
  const short = stripCommonPrefix(unnamed.map((node) => node.fallback));
  unnamed.forEach((node, index) => (node.name = short[index]));

  const nodes: FlowNode[] = built.map(({ fallback: _, ...node }) => ({ ...node, share: share(node.power, total) }));

  const rest = total === null ? null : total - (sum(nodes.map((node) => node.power)) ?? 0);
  if (config.show_other !== false && nodes.length && rest !== null && rest >= IDLE_KW) {
    nodes.push({ id: path ? `${path}.other` : "other", name: "", power: rest, share: share(rest, total), children: [], other: true });
  }
  return nodes;
}

function share(power: number | null, total: number | null): number {
  if (power === null || total === null || total <= 0) return 0;
  return Math.min(1, Math.max(0, power / total));
}

export function buildEnergyFlowView(hass: HomeAssistant, config: EnergyFlowConfig): EnergyFlowView {
  const gridEntities = asList(config.grid);
  const grid = sum(gridEntities.map((id) => powerKw(hass.states[id])));
  const production = config.production ? powerKw(hass.states[config.production]) : null;
  const storage = config.storage ? powerKw(hass.states[config.storage]) : null;
  const socValue = config.storage_soc ? Number.parseFloat(hass.states[config.storage_soc]?.state ?? "") : Number.NaN;
  const home = config.home
    ? powerKw(hass.states[config.home])
    : sum([grid, production === null ? null : Math.max(0, production), storage]);
  const nodes = buildNodes(hass, config.nodes ?? [], config, "", home);
  const configured = [...gridEntities, config.production, config.storage, config.home].filter(Boolean) as string[];
  return {
    grid,
    gridEntities,
    hasProduction: Boolean(config.production),
    production,
    hasStorage: Boolean(config.storage),
    storage,
    soc: Number.isFinite(socValue) ? socValue : null,
    home,
    homeEntity: config.home,
    nodes,
    missing: !configured.some((id) => hass.states[id]) && !nodes.some((node) => !node.other),
  };
}

/** The node at a path of ids, e.g. a group opened in the card. */
export function findNode(nodes: FlowNode[], id: string): FlowNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const inner = findNode(node.children, id);
    if (inner) return inner;
  }
  return undefined;
}

/** Every entity the view depends on, to re-render only when one changes. */
export function flowEntities(config: EnergyFlowConfig): string[] {
  if (config.entity) return [config.entity];
  const ids = [...asList(config.grid), config.production, config.storage, config.storage_soc, config.home];
  const walk = (entries: FlowNodeEntry[] = []) =>
    entries.map(asNode).forEach((node) => {
      ids.push(node.entity);
      walk(node.nodes);
    });
  walk(config.nodes);
  return ids.filter((id): id is string => Boolean(id));
}

/** For a card picked in the dashboard: Loxone's monitor, else power sensors of Loxone, one for the grid and a few consumers. */
export function stubFlow(hass: HomeAssistant): Pick<EnergyFlowConfig, "entity" | "grid" | "nodes"> {
  const monitor = Object.values(hass.states).find(isMonitor);
  if (monitor) return { entity: monitor.entity_id };
  const power = Object.values(hass.states)
    .filter(
      (state) =>
        state.entity_id.startsWith("sensor.") &&
        state.attributes.device_class === "power" &&
        hass.entities[state.entity_id]?.platform === "loxone",
    )
    .map((state) => state.entity_id)
    .sort();
  // The Miniserver names its blocks in the language of the house.
  const isGrid = /grid|nett|netz(?!werk)|síť|total|gesamt|celkem/i;
  const grid = power.find((id) => isGrid.test(String(hass.states[id].attributes.friendly_name ?? id)));
  if (!grid) return {};
  return { grid, nodes: power.filter((id) => id !== grid && !isGrid.test(id)).slice(0, 5) };
}
