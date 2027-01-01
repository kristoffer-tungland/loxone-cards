/**
 * View model of the light overview: a Home Assistant light group (or a list
 * of lights) shown as the Loxone app shows its central light overview, one
 * row per member.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { buildLightView, type LightView } from "../light-controller/model";
import { withScenes, type SceneConfig } from "../light-controller/scenes";
import { stripCommonPrefix } from "../load-manager/names";
import { namePart } from "../name";
import type { HassEntityState, HomeAssistant } from "../types";

export interface OverviewMember {
  name: string;
  view: LightView;
  /** What opening the member shows: the light controller's page, another overview, more-info, or nothing for a light that Home Assistant does not have. */
  opens: "controller" | "overview" | "more-info" | "nothing";
}

export interface OverviewView {
  members: OverviewMember[];
  onCount: number;
  /** Every member stands for a room (its own area, or a room's controller): "On in 3 rooms". */
  rooms: boolean;
  /** The entities that "all on" and "all off" are sent to. */
  targets: string[];
  /** Those a brightness for all is sent to: Loxone's central lighting only switches. */
  dimTargets: string[];
  /** The brightness of all lights together: the group's own, else the mean of those on; null when off. */
  brightness: number | null;
  /** Whether any light can be dimmed. */
  dimmable: boolean;
  /** The group's own state (or a member's), for the icon. */
  stateObj: HassEntityState;
  available: boolean;
}

/** Members of a light group, or [] when the entity is not a group. */
export function groupMembers(state: HassEntityState | undefined): string[] {
  const ids = state?.attributes.entity_id;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

interface CentralMember {
  uuid?: string;
  name?: string;
  on?: boolean | null;
}

/** The members of Loxone's central lighting (PyLoxone 0.17.0), or null for any other light. */
function centralMembers(state: HassEntityState | undefined): CentralMember[] | null {
  const { device_type: type, members } = state?.attributes ?? {};
  if (type !== "CentralLightController" || !Array.isArray(members)) return null;
  return members.filter((member): member is CentralMember => !!member && typeof member === "object");
}

/** Loxone's central lighting: lights of several rooms, but no Home Assistant group. */
export const isCentralLight = (state: HassEntityState | undefined): boolean => centralMembers(state) !== null;

/** Each member as its own light entity, else (turned off in Home Assistant) as the central block tells of it. */
function centralViews(hass: HomeAssistant, central: HassEntityState, members: CentralMember[]): LightView[] {
  const lights = new Map(
    Object.values(hass.states)
      .filter((state) => state.entity_id.startsWith("light.") && typeof state.attributes.uuid === "string")
      .map((state) => [state.attributes.uuid as string, state.entity_id]),
  );
  return members
    .map((member) => {
      const id = lights.get(String(member.uuid));
      if (id) return buildLightView(hass, id)!;
      const state = member.on === true ? "on" : member.on === false ? "off" : "unavailable";
      const stateObj = { ...central, entity_id: "", state, attributes: { friendly_name: member.name ?? "–", icon: "mdi:lightbulb" } };
      return buildLightView({ ...hass, states: { "": stateObj } }, "")!;
    })
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
}

const nameOf = (view: LightView): string => String(view.stateObj.attributes.friendly_name ?? view.entityId);

/** All light groups Home Assistant knows, and Loxone's central lighting. */
export function findLightGroups(hass: HomeAssistant): string[] {
  return Object.values(hass.states)
    .filter((state) => state.entity_id.startsWith("light.") && (groupMembers(state).length > 0 || isCentralLight(state)))
    .map((state) => state.entity_id);
}

/**
 * Moods for the whole overview: those at least two rooms have (all of them
 * when there is one room), with the lights that have each. A mood is only
 * sent to the rooms that know it.
 */
export function sharedMoods(members: OverviewMember[]): Map<string, string[]> {
  const rooms = members.filter((member) => member.opens === "controller");
  const moods = new Map<string, string[]>();
  for (const { view } of rooms) {
    for (const mood of view.moods) moods.set(mood, [...(moods.get(mood) ?? []), view.entityId]);
  }
  const least = Math.min(2, rooms.length);
  return new Map([...moods].filter(([, ids]) => ids.length >= least));
}

/** The mood every room that is on has, or null when they differ. */
export function commonMood(members: OverviewMember[]): string | null {
  const on = members.filter((member) => member.opens === "controller" && member.view.on);
  const moods = new Set(on.map((member) => member.view.mood));
  return moods.size === 1 ? [...moods][0] : null;
}

/** The mean brightness of the lights that are on, or null when none is. */
function meanBrightness(views: LightView[]): number | null {
  const lit = views.filter((view) => view.brightness !== null).map((view) => view.brightness!);
  return lit.length ? Math.round(lit.reduce((sum, value) => sum + value, 0) / lit.length) : null;
}

const dimmableIds = (views: LightView[]): string[] =>
  views.filter((view) => view.entityId && view.dimmable).map((view) => view.entityId);

/**
 * The overview narrowed to the selected members, for the controls at the top:
 * they then act on these lights themselves, not on the group. Null when none
 * of them is in the overview.
 */
export function selectMembers(overview: OverviewView, selected: ReadonlySet<string>): OverviewView | null {
  const members = overview.members.filter((member) => member.opens !== "nothing" && selected.has(member.view.entityId));
  if (!members.length) return null;
  const views = members.map((member) => member.view);
  return {
    ...overview,
    members,
    onCount: views.filter((view) => view.on).length,
    targets: views.map((view) => view.entityId),
    dimTargets: dimmableIds(views),
    brightness: meanBrightness(views),
    dimmable: views.some((view) => view.dimmable),
    available: views.some((view) => view.available),
  };
}

export function buildOverview(
  hass: HomeAssistant,
  source: { entity?: string; entities?: string[]; mood_source?: SceneConfig["mood_source"] },
): OverviewView | undefined {
  const stateObj = source.entity ? hass.states[source.entity] : undefined;
  const ids = source.entity ? groupMembers(stateObj) : (source.entities ?? []);
  const central = centralMembers(stateObj);
  const views = central
    ? centralViews(hass, stateObj!, central)
    : [...new Set(ids)]
        .filter((id) => id.startsWith("light."))
        .map((id) => buildLightView(hass, id))
        .filter((view): view is LightView => view !== undefined);
  if (!views.length) return undefined;

  // A room each: named by the room, as in Loxone. Otherwise by the light.
  const areas = views.map((view) => namePart(hass, view.entityId, { type: "area" }));
  const ownArea = areas.every(Boolean) && new Set(areas).size === areas.length;
  const names = ownArea
    ? areas
    : stripCommonPrefix(views.map(nameOf));

  const group = source.entity ? buildLightView(hass, source.entity) : undefined;
  const brightness = group?.brightness ?? meanBrightness(views);

  return {
    members: views.map((own, index) => {
      // Every light has the scenes of its own area.
      const view = withScenes(hass, own, { mood_source: source.mood_source });
      const moods = own.moods.length || view.moods.length;
      return {
        name: names[index],
        view,
        opens: !own.entityId
          ? "nothing"
          : groupMembers(own.stateObj).length || isCentralLight(own.stateObj)
            ? "overview"
            : moods
              ? "controller"
              : "more-info",
      };
    }),
    onCount: views.filter((view) => view.on).length,
    rooms: ownArea || views.every((view) => view.moods.length > 0),
    targets: source.entity ? [source.entity] : views.map((view) => view.entityId),
    dimTargets: source.entity && !central ? [source.entity] : dimmableIds(views),
    brightness,
    dimmable: Boolean(group?.dimmable) || views.some((view) => view.dimmable),
    stateObj: stateObj ?? (views.find((view) => view.on) ?? views[0]).stateObj,
    available: views.some((view) => view.available),
  };
}
