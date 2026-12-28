/**
 * View model of the blinds overview: a Home Assistant cover group, or a list
 * of covers, as the Loxone app shows its central shading. PyLoxone does not
 * expose Loxone's central block, so commands go to every member.
 */

import { blindView, fullCall, shadeCall, stopCall, sunCall, type BlindView, type Direction } from "../blinds/model";
import type { ServiceCall } from "../control/model";
import type { StringKey } from "../localize";
import { namePart } from "../name";
import type { HassEntityState, HomeAssistant } from "../types";

export interface BlindMember {
  entityId: string;
  name: string;
  stateObj: HassEntityState;
  view: BlindView;
}

export interface BlindsView {
  members: BlindMember[];
  available: boolean;
  moving: "opening" | "closing" | null;
  /** The mean position, for the icon. */
  position: number | null;
  /** How many have the sun automation, and how many have it on. */
  sun: { count: number; on: number };
  canShade: boolean;
  canStop: boolean;
}

/** Members of a cover group, or [] when the entity is not a group. */
export function coverMembers(state: HassEntityState | undefined): string[] {
  const ids = state?.attributes.entity_id;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && id.startsWith("cover.")) : [];
}

export function findCoverGroups(hass: HomeAssistant): string[] {
  return Object.values(hass.states)
    .filter((state) => state.entity_id.startsWith("cover.") && coverMembers(state).length > 0)
    .map((state) => state.entity_id);
}

/** Loxone's blinds, for a house without a cover group. */
export function findBlinds(hass: HomeAssistant): string[] {
  return Object.values(hass.states)
    .filter((state) => state.entity_id.startsWith("cover.") && state.attributes.device_type === "Jalousie")
    .map((state) => state.entity_id);
}

export function buildBlinds(
  hass: HomeAssistant,
  source: { entity?: string; entities?: string[] },
): BlindsView | undefined {
  const ids = source.entity ? coverMembers(hass.states[source.entity]) : (source.entities ?? []);
  const states = [...new Set(ids)].map((id) => hass.states[id]).filter((state) => state !== undefined);
  if (!states.length) return undefined;

  // The room is only worth saying when there are several.
  const areas = states.map((state) => namePart(hass, state.entity_id, { type: "area" }));
  const several = new Set(areas).size > 1;
  const members = states.map((stateObj, index) => {
    const own = String(stateObj.attributes.friendly_name ?? stateObj.entity_id);
    const area = areas[index];
    const named = !area || own.toLowerCase().includes(area.toLowerCase());
    return {
      entityId: stateObj.entity_id,
      name: several && !named ? `${own} | ${area}` : own,
      stateObj,
      view: blindView(hass, stateObj),
    };
  });
  const views = members.map((member) => member.view);
  const positions = members.map(closedShare).filter((value) => value !== null);
  const sun = views.filter((view) => view.sun);
  return {
    members,
    available: views.some((view) => view.available),
    moving: views.find((view) => view.moving)?.moving ?? null,
    position: positions.length ? Math.round(positions.reduce((sum, value) => sum + value, 0) / positions.length) : null,
    sun: { count: sun.length, on: sun.filter((view) => view.sun!.on).length },
    canShade: views.some((view) => view.canShade),
    canStop: views.some((view) => view.canStop),
  };
}

/** How far a member is closed, windows too. */
function closedShare({ view }: BlindMember): number | null {
  if (view.position === null) return null;
  return view.kind === "window" ? 100 - view.position : view.position;
}

/** "2 of 3 open", for all the blinds. */
export function openStatus(view: BlindsView): { key: StringKey; count: number; total: number } | null {
  const shares = view.members.map(closedShare).filter((share) => share !== null);
  if (!shares.length) return null;
  const total = shares.length;
  const count = shares.filter((share) => share <= 0).length;
  if (count === total) return { key: "bo_all_open", count, total };
  if (shares.every((share) => share >= 100)) return { key: "bo_all_closed", count, total };
  return { key: count ? "bo_some_open" : "bo_none_open", count, total };
}

const ids = (view: BlindsView, fits: (view: BlindView) => boolean): string[] =>
  view.members.filter((member) => member.view.available && fits(member.view)).map((member) => member.entityId);

export const allFull = (view: BlindsView, direction: Direction): ServiceCall =>
  fullCall(ids(view, () => true), direction);
/** Only those that move: a stop can end the automation of the others. */
export const allStop = (view: BlindsView): ServiceCall => stopCall(ids(view, (one) => one.canStop && one.moving !== null));
export const allShade = (view: BlindsView): ServiceCall => shadeCall(ids(view, (one) => one.canShade));
/** On for those that are off; when all are on, off. */
export function allSun(view: BlindsView): ServiceCall {
  const on = view.sun.on < view.sun.count;
  return sunCall(ids(view, (one) => one.sun !== null && one.sun.on !== on), on);
}
