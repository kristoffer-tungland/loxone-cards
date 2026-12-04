/**
 * Edits of the consumer tree (`nodes`) for the visual editor: add, remove,
 * move, and move into or out of a group. A path is the index at every level,
 * e.g. [2, 0] for the first consumer of the third entry.
 *
 * Every function returns a new list and leaves the given one as it was.
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { FlowNodeConfig, FlowNodeEntry } from "./model";

export type Path = number[];

const asNode = (entry: FlowNodeEntry): FlowNodeConfig => (typeof entry === "string" ? { entity: entry } : { ...entry });

/** A group has `nodes`, even an empty list; a consumer has none. */
export const isGroup = (entry: FlowNodeEntry): boolean => typeof entry !== "string" && Array.isArray(entry.nodes);

/** The shortest form: a consumer with only an entity is written as its entity id. */
export function compact(entry: FlowNodeEntry): FlowNodeEntry {
  if (typeof entry === "string") return entry;
  const node: FlowNodeConfig = {};
  if (entry.entity) node.entity = entry.entity;
  if (entry.name) node.name = entry.name;
  if (entry.icon) node.icon = entry.icon;
  if (Array.isArray(entry.nodes)) node.nodes = entry.nodes.map(compact);
  const keys = Object.keys(node);
  return keys.length === 1 && node.entity ? node.entity : node;
}

export function getAt(nodes: FlowNodeEntry[], path: Path): FlowNodeEntry | undefined {
  let list: FlowNodeEntry[] | undefined = nodes;
  let entry: FlowNodeEntry | undefined;
  for (const index of path) {
    entry = list?.[index];
    list = entry && typeof entry !== "string" ? entry.nodes : undefined;
  }
  return entry;
}

/** The list at `parent` (the top list for []) changed by `change`. */
function withList(nodes: FlowNodeEntry[], parent: Path, change: (list: FlowNodeEntry[]) => FlowNodeEntry[]): FlowNodeEntry[] {
  if (!parent.length) return change([...nodes]);
  const [first, ...rest] = parent;
  return nodes.map((entry, index) => {
    if (index !== first) return entry;
    const node = asNode(entry);
    return { ...node, nodes: withList(node.nodes ?? [], rest, change) };
  });
}

export function setAt(nodes: FlowNodeEntry[], path: Path, entry: FlowNodeEntry): FlowNodeEntry[] {
  const index = path[path.length - 1];
  return withList(nodes, path.slice(0, -1), (list) => {
    list[index] = compact(entry);
    return list;
  });
}

/** Changes some fields of an entry; an empty value removes the field. */
export function updateAt(nodes: FlowNodeEntry[], path: Path, fields: Partial<FlowNodeConfig>): FlowNodeEntry[] {
  const entry = getAt(nodes, path);
  if (entry === undefined) return nodes;
  const node: Record<string, unknown> = { ...asNode(entry), ...fields };
  for (const key of Object.keys(fields)) if (node[key] === "" || node[key] === undefined) delete node[key];
  return setAt(nodes, path, node as FlowNodeConfig);
}

export function removeAt(nodes: FlowNodeEntry[], path: Path): FlowNodeEntry[] {
  const index = path[path.length - 1];
  return withList(nodes, path.slice(0, -1), (list) => list.filter((_entry, at) => at !== index));
}

/** Adds an entry at the end of the group at `parent` ([] for the top list). */
export function addTo(nodes: FlowNodeEntry[], parent: Path, entry: FlowNodeEntry): FlowNodeEntry[] {
  return withList(nodes, parent, (list) => [...list, entry]);
}

/** One step up (-1) or down (+1) among its siblings. */
export function move(nodes: FlowNodeEntry[], path: Path, step: -1 | 1): FlowNodeEntry[] {
  const index = path[path.length - 1];
  return withList(nodes, path.slice(0, -1), (list) => {
    const to = index + step;
    if (to < 0 || to >= list.length) return list;
    [list[index], list[to]] = [list[to], list[index]];
    return list;
  });
}

/** Whether the entry above it is a group it can move into. */
export function canIndent(nodes: FlowNodeEntry[], path: Path): boolean {
  const index = path[path.length - 1];
  if (index === 0) return false;
  const above = getAt(nodes, [...path.slice(0, -1), index - 1]);
  return above !== undefined && isGroup(above);
}

/** Into the group above it, as its last member. */
export function indent(nodes: FlowNodeEntry[], path: Path): FlowNodeEntry[] {
  if (!canIndent(nodes, path)) return nodes;
  const entry = getAt(nodes, path)!;
  const index = path[path.length - 1];
  const group = [...path.slice(0, -1), index - 1];
  return addTo(removeAt(nodes, path), group, entry);
}

/** Out of its group, right after it. */
export function outdent(nodes: FlowNodeEntry[], path: Path): FlowNodeEntry[] {
  if (path.length < 2) return nodes;
  const entry = getAt(nodes, path)!;
  const group = path.slice(0, -1);
  const groupIndex = group[group.length - 1];
  return withList(removeAt(nodes, path), group.slice(0, -1), (list) => {
    list.splice(groupIndex + 1, 0, entry);
    return list;
  });
}
