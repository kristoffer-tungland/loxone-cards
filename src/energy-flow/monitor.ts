/*!
 * How the Energy Flow Monitor is read, in this file, comes from PyLoxone-Ui,
 * https://github.com/JoDehli/PyLoxone-Ui, src/energy-flow/flow.js, values.js,
 * constants.js and card.js, by JoDehli and contributors, under the Apache
 * License 2.0 (LICENSES/Apache-2.0.txt). Changed: rewritten in TypeScript, for
 * the view model of this card.
 */

import type { ReactiveController, ReactiveControllerHost } from "lit";

import type { HassEntityState, HomeAssistant } from "../types";
import type { EnergyFlowView, FlowNode } from "./model";

/** Miniservers send "EFM"; the structure file also names the other one. */
const DEVICE_TYPES = ["EFM", "EnergyFlowMonitor"];

/** The sensor of Loxone's Energy Flow Monitor (PyLoxone 0.18.0). */
export const isMonitor = (stateObj: HassEntityState | undefined): boolean =>
  !!stateObj && stateObj.entity_id.startsWith("sensor.") && DEVICE_TYPES.includes(String(stateObj.attributes.device_type));

export type Period = "actual" | "day" | "week" | "month" | "year";
export const PERIODS: Period[] = ["actual", "day", "week", "month", "year"];

/** How often the values that must be asked for are asked for again. */
const REFRESH_MS: Record<Period, number> = { actual: 15_000, day: 60_000, week: 60_000, month: 600_000, year: 600_000 };

/** The answer of `loxone.get_energy_flow`. */
export interface FlowReply {
  unit?: string;
  values?: Record<string, unknown>;
  nodes?: Record<string, { actual?: unknown; storage?: unknown; total?: unknown; totalNeg?: unknown } | undefined>;
}

/** A node as the sensor lists it. */
interface RawNode {
  uuid: string;
  title?: string;
  type?: string;
  icon?: string | null;
  control_uuid?: string | null;
  show_rest?: boolean;
  rest_name?: string | null;
  value?: number | null;
  nodes?: RawNode[];
}

type Role = "Load" | "Grid" | "Production" | "Storage";

const ICONS: Record<string, string> = {
  Production: "mdi:solar-power-variant",
  Grid: "mdi:transmission-tower",
  Storage: "mdi:home-battery-outline",
  Wallbox: "mdi:ev-station",
  Load: "mdi:power-plug-outline",
};

/** Words in the file name of a Loxone icon; only a hint, the file itself is not loaded. */
const ICON_HINTS: Record<string, string> = {
  car: "mdi:car-electric",
  wallbox: "mdi:ev-station",
  heat: "mdi:heat-pump-outline",
  heating: "mdi:heat-pump-outline",
  heatpump: "mdi:heat-pump-outline",
  boiler: "mdi:water-boiler",
  washing: "mdi:washing-machine",
  washer: "mdi:washing-machine",
  dryer: "mdi:tumble-dryer",
  dishwasher: "mdi:dishwasher",
  fridge: "mdi:fridge",
  oven: "mdi:stove",
  stove: "mdi:stove",
  light: "mdi:lightbulb",
  bulb: "mdi:lightbulb",
  pool: "mdi:pool",
  server: "mdi:server-network",
};

function iconOf({ type, icon }: RawNode): string | undefined {
  const file = (icon ?? "").split("/").pop()!.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const hint = file.split(/[^a-z]+/).find((word) => Object.hasOwn(ICON_HINTS, word));
  // A group is drawn as one.
  return hint ? ICON_HINTS[hint] : type === "Group" ? "mdi:format-list-bulleted" : (ICONS[String(type)] ?? ICONS.Load);
}

/** The structure file has some numbers as texts, and tiny totals are nothing. */
function number(value: unknown): number | null {
  const found = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof found !== "number" || !Number.isFinite(found)) return null;
  return Math.abs(found) < 1e-6 ? 0 : found;
}

/** To kW, or kWh. */
const factor = (unit: unknown): number =>
  ({ W: 0.001, Wh: 0.001, MW: 1000, MWh: 1000, GW: 1e6, GWh: 1e6 })[String(unit ?? "").trim()] ?? 1;
const scaled = (value: unknown, by: number): number | null => {
  const found = number(value);
  return found === null ? null : found * by;
};

const add = (values: Array<number | null>): number | null =>
  values.every((value): value is number => value !== null) ? values.reduce((sum, value) => sum + value, 0) : null;

const rawNodes = (value: unknown): RawNode[] =>
  Array.isArray(value) ? value.filter((node): node is RawNode => typeof node?.uuid === "string") : [];

/** The kinds in a node. A meter of a distribution board can have children too, but counts as what it is. */
const kindsOf = (node: RawNode): string[] =>
  node.type === "Group" ? rawNodes(node.nodes).flatMap(kindsOf) : [node.type === "Wallbox" ? "Load" : String(node.type)];

/** Undefined for a mixed or an empty group, whose value has no certain direction. */
function roleOf(node: RawNode): Role | undefined {
  const kinds = new Set(kindsOf(node));
  const [kind] = kinds;
  return kinds.size === 1 && ["Load", "Grid", "Production", "Storage"].includes(kind) ? (kind as Role) : undefined;
}

/** The entity behind a node. A meter's entities have the uuid of their value; its device has that of the control. */
function entityOf(hass: HomeAssistant, uuid: string | null | undefined): string | undefined {
  if (!uuid) return undefined;
  const states = Object.values(hass.states);
  const own = states.find((state) => state.attributes.uuid === uuid);
  if (own) return own.entity_id;
  const device = Object.values(hass.devices).find((item) =>
    item.identifiers?.some(([domain, id]) => domain === "loxone" && id === uuid),
  );
  if (!device) return undefined;
  const members = states.filter((state) => hass.entities[state.entity_id]?.device_id === device.id);
  return (members.find((state) => state.attributes.device_class === "power") ?? members[0])?.entity_id;
}

/** The sensor with the level of a battery, from the same meter; what must be asked for comes later. */
function levelOf(hass: HomeAssistant, entityId: string | undefined): string | undefined {
  const device = entityId && hass.entities[entityId]?.device_id;
  if (!device) return undefined;
  return Object.values(hass.states).find(
    ({ entity_id, attributes: a }) =>
      hass.entities[entity_id]?.device_id === device &&
      // PyLoxone gives the class only to a meter with a battery's name.
      (a.device_class === "battery" || (a.unit_of_measurement === "%" && entity_id.endsWith("_level"))),
  )?.entity_id;
}

/** Into the house, and out of it. */
export interface Totals {
  into: number | null;
  out: number | null;
}

export interface MonitorView extends EnergyFlowView {
  period: Period;
  /** The energy of a period in kWh; null while live. */
  totals: { grid: Totals; production: Totals; storage: Totals } | null;
  /** The meters behind solar and battery, to open. */
  sources: FlowNode[];
  prices: { import: number | null; export: number | null };
  /** The meter of the grid, when there is one. */
  gridMeter?: string;
  /** The sensors with the levels of the batteries, which the monitor's own sensor does not follow. */
  levelEntities: string[];
}

/**
 * The monitor as this card draws it. Live, the sensor itself has the values of
 * the first level; what is inside groups, the battery's level and the totals of
 * a period are in `reply`.
 */
export function buildMonitorView(
  hass: HomeAssistant,
  stateObj: HassEntityState,
  options: { period: Period; reply?: FlowReply; showOther?: boolean },
): MonitorView {
  const { attributes: a } = stateObj;
  const { period, reply } = options;
  const live = period === "actual";
  const levelEntities: string[] = [];
  const roots = rawNodes(a.nodes);
  const kinds = new Set(roots.flatMap(kindsOf));
  const unit = factor(live ? a.power_unit : (reply?.unit ?? "kWh"));

  const build = (raw: RawNode, id: string): FlowNode => {
    const answer = reply?.nodes?.[raw.uuid];
    const role = roleOf(raw);
    let power = live ? scaled(raw.value ?? answer?.actual, unit) : scaled(answer?.total, unit);
    // The Loxone app turns some of these meters around, so only the amount is certain.
    if (live && power !== null && (role === "Production" || role === "Storage")) power = Math.abs(power);
    const inner = rawNodes(raw.nodes);
    const children = inner.map((child, index) => build(child, `${id}.${index}`));
    if (raw.show_rest && options.showOther !== false && children.length) {
      // The sum from the same answer as its parts. Only consumers all count in one direction.
      const sum = live ? scaled(answer?.actual, unit) : net(power, scaled(answer?.totalNeg, unit));
      const rest = role === "Load" ? minus(sum, children.map((child) => net(child.power, child.back ?? 0))) : null;
      children.push(other(`${id}.other`, raw.rest_name, rest));
    }
    const entityId = entityOf(hass, raw.control_uuid);
    const levelEntity = raw.type === "Storage" && live ? levelOf(hass, entityId) : undefined;
    if (levelEntity) levelEntities.push(levelEntity);
    const level = raw.type === "Storage" && live ? (number(hass.states[levelEntity ?? ""]?.state) ?? number(answer?.storage)) : null;
    return {
      id,
      uuid: raw.uuid,
      name: raw.title || "–",
      icon: iconOf(raw),
      entityId,
      power,
      back: live ? null : scaled(answer?.totalNeg, unit),
      ...(level === null ? {} : { level }),
      share: 0,
      children,
    };
  };

  const ofRole = (role: Role) => roots.filter((node) => roleOf(node) === role);
  /** One page for the meters of a source; a single one is that page itself. */
  const source = (role: Role, id: string): FlowNode | undefined => {
    const members = ofRole(role);
    if (!members.length) return undefined;
    if (members.length === 1) return build(members[0], id);
    const value = live ? scaled(a[role === "Production" ? "production_power" : "storage_power"], unit) : null;
    const children = members.map((node, index) => build(node, `${id}.${index}`));
    return { id, name: "", icon: ICONS[role], power: value, share: 0, children };
  };
  const sources = [source("Production", "production"), source("Storage", "storage")].filter((node) => node !== undefined);

  const flows = {
    grid: scaled(a.grid_power, unit),
    production: scaled(a.production_power, unit),
    storage: scaled(a.storage_power, unit),
  };
  const amount = (key: string) => scaled(reply?.values?.[key], unit);
  const totals = live
    ? null
    : {
        grid: { into: amount("Import"), out: amount("Export") },
        production: { into: amount("Production"), out: null },
        storage: { into: amount("Discharge"), out: amount("Charge") },
      };
  // Without a battery the Miniserver reports the import as "Discharge", so only a node proves a battery.
  const flowing = (value: number | null) => value !== null && Math.abs(value) >= 0.0005;
  const hasProduction = kinds.has("Production") || flowing(live ? flows.production : totals!.production.into);
  const hasStorage = kinds.has("Storage") || (live && flowing(flows.storage));
  // A value that is missing is not 0: the house is then unknown too.
  const home = live
    ? add([flows.grid, ...(hasProduction ? [flows.production] : []), ...(hasStorage ? [flows.storage] : [])])
    : amount("Consumption");

  const nodes = roots
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => !["Grid", "Production", "Storage"].includes(String(roleOf(node))))
    .map(({ node, index }) => build(node, String(index)));
  if (a.show_rest && options.showOther !== false) {
    const mixed = roots.some((node) => !roleOf(node));
    const rest = mixed ? null : minus(home, nodes.map((node) => net(node.power, node.back ?? 0)));
    nodes.push(other("other", a.rest_name as string | null, rest));
  }

  const storages = ofRole("Storage");
  const single = storages.length === 1 && storages[0].type === "Storage" ? sources.find(({ id }) => id === "storage") : undefined;
  const grids = ofRole("Grid");
  return {
    period,
    grid: flows.grid,
    gridEntities: [stateObj.entity_id],
    hasProduction,
    production: flows.production,
    hasStorage,
    storage: flows.storage,
    soc: single?.level ?? null,
    home,
    homeEntity: stateObj.entity_id,
    nodes,
    sources,
    totals,
    prices: { import: number(a.price_import), export: number(a.price_export) },
    gridMeter: grids.length === 1 ? entityOf(hass, grids[0].control_uuid) : undefined,
    levelEntities,
    missing: false,
  };
}

const other = (id: string, name: string | null | undefined, power: number | null): FlowNode => ({
  id,
  name: name || "",
  power,
  share: 0,
  children: [],
  other: true,
});
const net = (value: number | null, back: number | null): number | null => (value === null ? null : value - (back ?? 0));
const minus = (sum: number | null, parts: Array<number | null>): number | null => {
  const used = add(parts);
  return sum === null || used === null ? null : sum - used;
};

/** What to ask for: the nodes of the open group, or on the first page what the sensor does not have. */
export function wantedNodes(view: MonitorView, group: FlowNode | undefined): string[] {
  const uuids = (nodes: FlowNode[]) => nodes.flatMap((node) => node.uuid ?? []);
  if (group) return uuids([group, ...group.children]);
  if (view.period !== "actual") return uuids(view.nodes);
  const storage = view.sources.find((node) => node.id === "storage");
  return storage && !storage.children.length ? uuids([storage]) : [];
}

export const canAsk = (hass: HomeAssistant | undefined): boolean => Boolean(hass?.services?.loxone?.get_energy_flow);

type Host = ReactiveControllerHost & { hass?: HomeAssistant };

/** Asks the Miniserver, and again from time to time while the card is in view. */
export class FlowValues implements ReactiveController {
  reply?: FlowReply;
  failed = false;
  loading = false;
  private wanted = "";
  private request = 0;
  private timer?: number;

  constructor(private readonly host: Host) {
    host.addController(this);
  }

  hostDisconnected(): void {
    this.want(null);
  }

  hostConnected(): void {
    // What to ask for is told when the card renders.
    this.host.requestUpdate();
  }

  /** Called with every update; only another question starts anything. */
  want(question: { entity: string; period: Period; nodes: string[] } | null): void {
    // Live, the sensor has all there is, unless a node is asked for.
    const needed = question && canAsk(this.host.hass) && (question.period !== "actual" || question.nodes.length > 0);
    const key = needed ? JSON.stringify([question.entity, question.period, question.nodes]) : "";
    if (key === this.wanted) return;
    // The values of the same period stay until the new ones are there.
    const [entity, period] = this.wanted ? (JSON.parse(this.wanted) as [string, Period]) : [];
    if (!needed || entity !== question.entity || period !== question.period) this.reply = undefined;
    this.wanted = key;
    this.stop();
    if (needed) void this.ask(question, this.request);
  }

  /** After an error only the user asks again: the Miniserver locks out a client whose sign-in fails too often. */
  retry(): void {
    const again = this.wanted;
    if (!again) return;
    this.stop();
    const [entity, period, nodes] = JSON.parse(again) as [string, Period, string[]];
    void this.ask({ entity, period, nodes }, this.request);
    this.host.requestUpdate();
  }

  private stop(): void {
    this.request++;
    this.failed = false;
    this.loading = false;
    window.clearTimeout(this.timer);
  }

  private async ask(question: { entity: string; period: Period; nodes: string[] }, request: number): Promise<void> {
    const { entity: device, period, nodes } = question;
    const { hass } = this.host;
    const state = hass?.states[device]?.state;
    if (!document.hidden && state && state !== "unavailable") {
      this.loading = true;
      try {
        const data = { device, period, nodes };
        const result = await hass.callService!("loxone", "get_energy_flow", data, undefined, false, true);
        if (request !== this.request) return;
        const { response } = result as { response: FlowReply };
        this.reply = { ...response, nodes: { ...this.reply?.nodes, ...response.nodes } };
      } catch {
        if (request !== this.request) return;
        this.failed = true;
      }
      this.loading = false;
      this.host.requestUpdate();
      if (this.failed) return;
    }
    this.timer = window.setTimeout(() => void this.ask(question, request), REFRESH_MS[period]);
  }
}
