/**
 * Home Assistant scenes in the place of a light's own moods (its effects).
 *
 * A scene has no "active": its state is the time it was last activated. It
 * counts as the light's mood until the light changes by something else.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { stripCommonPrefix } from "../load-manager/names";
import { namePart } from "../name";
import type { HassEntityState, HomeAssistant } from "../types";
import type { LightView } from "./model";

export type MoodSource = "effects" | "scenes";

export interface SceneConfig {
  /** The moods of the light (default), or Home Assistant scenes. */
  mood_source?: MoodSource;
  /** The scenes, in order; default: the scenes in the light's area. */
  scenes?: string[];
}

/** How long a light may take to reach a scene, transition included. */
const SETTLE_MS = 15_000;

export function areaOf(hass: HomeAssistant, entityId: string): string | undefined {
  const entry = hass.entities[entityId];
  const device = entry?.device_id ? hass.devices[entry.device_id] : undefined;
  return entry?.area_id || device?.area_id || undefined;
}

/** The scenes of an area, or those without one (the whole house), by name. */
export function findScenes(hass: HomeAssistant, area: string | undefined): string[] {
  const name = (id: string) => String(hass.states[id].attributes.friendly_name ?? id);
  return Object.keys(hass.states)
    .filter((id) => id.startsWith("scene.") && !hass.entities[id]?.hidden && areaOf(hass, id) === area)
    .sort((a, b) => name(a).localeCompare(name(b)));
}

/** Names for a menu: without the area or another prefix they share. Always different. */
export function sceneNames(hass: HomeAssistant, ids: string[], areaName = ""): Map<string, string> {
  const full = ids.map((id) => String(hass.states[id]?.attributes.friendly_name ?? id));
  const prefix = `${areaName.toLowerCase()} `;
  const short = stripCommonPrefix(
    full.map((name) => {
      const rest = areaName && name.toLowerCase().startsWith(prefix) ? name.slice(prefix.length).trim() : "";
      return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : name;
    }),
  );
  const unique = new Set(short).size === short.length ? short : full;
  const names = new Map<string, string>();
  unique.forEach((name, index) => names.set(names.has(name) ? `${name} (${ids[index]})` : name, ids[index]));
  return names;
}

/** The scene the light is in: the last one activated, unless the light changed since. */
export function activeScene(hass: HomeAssistant, ids: string[], light: HassEntityState): string | null {
  let active: string | null = null;
  let latest = 0;
  for (const id of ids) {
    const time = Date.parse(hass.states[id]?.state ?? "");
    if (time > latest) [latest, active] = [time, id];
  }
  return active && Date.parse(light.last_updated) <= latest + SETTLE_MS ? active : null;
}

/** The light with scenes for moods. Unchanged when it shall show its own. */
export function withScenes(hass: HomeAssistant, view: LightView, config: SceneConfig): LightView {
  if (config.mood_source !== "scenes") return view;
  const area = areaOf(hass, view.entityId);
  // A light without an area has no scenes of its own.
  const ids = config.scenes?.length
    ? config.scenes.filter((id) => hass.states[id])
    : area
      ? findScenes(hass, area)
      : [];
  const scenes = sceneNames(hass, ids, namePart(hass, view.entityId, { type: "area" }));
  const active = view.on ? activeScene(hass, ids, view.stateObj) : null;
  const mood = active ? ([...scenes].find(([, id]) => id === active)?.[0] ?? null) : null;
  return {
    ...view,
    moods: [...scenes.keys()],
    mood,
    active: mood ? [mood] : [],
    manual: false,
    scenes,
  };
}
