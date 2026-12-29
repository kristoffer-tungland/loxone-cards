/**
 * The moods of a Loxone Lighting Controller by their ids: which are active,
 * which the app shows, and the actions of PyLoxone (0.15.0 and newer) that
 * change them.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { HomeAssistant } from "../types";

export interface Mood {
  id: number;
  name: string;
  active: boolean;
  /** Not among Loxone's favourites, so the app leaves it out. Null when unknown. */
  hidden: boolean | null;
  /** Loxone does not let anyone change it. */
  fixed: boolean;
}

export type MoodChange =
  | { kind: "create"; name: string }
  | { kind: "replace"; id: number }
  | { kind: "rename"; id: number; name: string }
  | { kind: "delete"; id: number }
  | { kind: "move"; id: number; to: number }
  | { kind: "hide"; id: number; hidden: boolean };

const ACTIONS = ["create_mood", "save_mood", "rename_mood", "delete_mood", "move_mood", "set_next_mood", "add_mood", "remove_mood"];

/** Mood ids that mean "off", as in PyLoxone. */
const OFF_IDS = [0, 778];

/** PyLoxone's own limit. */
export const MAX_NAME = 64;

/** The moods in Loxone's order, without "Off"; null when PyLoxone does not tell them or cannot change them. */
export function loxoneMoods(hass: HomeAssistant, entityId: string): Mood[] | null {
  const all = moodList(hass, entityId);
  return all && all.filter((mood) => !OFF_IDS.includes(mood.id));
}

function moodList(hass: HomeAssistant, entityId: string): Mood[] | null {
  const state = hass.states[entityId];
  const services = hass.services?.loxone;
  if (!state || !ACTIONS.every((action) => services?.[action])) return null;
  const { moods, active_moods, favorite_moods } = state.attributes;
  if (!Array.isArray(moods)) return null;
  const active = Array.isArray(active_moods) ? active_moods.map(Number) : [];
  const favorites = Array.isArray(favorite_moods) ? favorite_moods.map(Number) : null;
  return (moods as Array<Record<string, unknown>>).map((mood) => ({
    id: Number(mood.id),
    name: String(mood.name),
    active: active.includes(Number(mood.id)),
    hidden: favorites && !favorites.includes(Number(mood.id)),
    fixed: Boolean(mood.static),
  }));
}

/** The moods to choose from: the shown ones and any that is active; all when that leaves none. */
export function shownMoods(moods: Mood[]): Mood[] {
  return moods.some((mood) => mood.hidden === false) ? moods.filter((mood) => !mood.hidden || mood.active) : moods;
}

/** Moods in view before "See all", as in the app. */
export const FEW_MOODS = 4;

/** The first moods; an active one from behind "See all" takes the last place. */
export function fewMoods<T>(moods: T[], active: (mood: T) => boolean): T[] {
  const few = moods.slice(0, FEW_MOODS);
  const behind = moods.slice(FEW_MOODS).find(active);
  if (behind !== undefined && !active(few[FEW_MOODS - 1])) few[FEW_MOODS - 1] = behind;
  return few;
}

/**
 * The place in Loxone's own list, which also has "Off", for a mood that shall
 * stand at `index` among the moods without it.
 */
export function listPosition(hass: HomeAssistant, entityId: string, id: number, index: number): number {
  const rest = (moodList(hass, entityId) ?? []).filter((mood) => mood.id !== id);
  const visible = rest.filter((mood) => !OFF_IDS.includes(mood.id));
  if (index < visible.length) return rest.indexOf(visible[index]);
  return visible.length ? rest.indexOf(visible[visible.length - 1]) + 1 : 0;
}

/** What is wrong with a name for a mood (`id`: the mood that gets it, if it exists). */
export function nameProblem(hass: HomeAssistant, entityId: string, name: string, id?: number): "empty" | "slash" | "taken" | null {
  const wanted = name.trim();
  if (!wanted) return "empty";
  // The name is a part of Loxone's command.
  if (wanted.includes("/")) return "slash";
  return moodList(hass, entityId)?.some((mood) => mood.name === wanted && mood.id !== id) ? "taken" : null;
}

/** The list as it will be. A new mood is left out: Loxone chooses its id and place. */
export function applyChange(moods: Mood[], change: MoodChange): Mood[] {
  const update = (id: number, values: Partial<Mood>) => moods.map((mood) => (mood.id === id ? { ...mood, ...values } : mood));
  switch (change.kind) {
    case "rename":
      return update(change.id, { name: change.name });
    case "hide":
      return update(change.id, { hidden: change.hidden });
    case "delete":
      return moods.filter((mood) => mood.id !== change.id);
    case "move": {
      const moved = moods.find((mood) => mood.id === change.id);
      if (!moved) return moods;
      const rest = moods.filter((mood) => mood !== moved);
      return [...rest.slice(0, change.to), moved, ...rest.slice(change.to)];
    }
    default:
      return moods;
  }
}

/** Equal but for which are active. */
export function sameMoods(a: Mood[], b: Mood[]): boolean {
  return (
    a.length === b.length &&
    a.every((mood, index) => mood.id === b[index].id && mood.name === b[index].name && mood.hidden === b[index].hidden)
  );
}

/** The PyLoxone action for a change; the `to` of a move is a place in Loxone's own list. */
export function moodCall(change: MoodChange): { service: string; data: Record<string, unknown> } {
  switch (change.kind) {
    case "create":
      return { service: "create_mood", data: { name: change.name } };
    case "replace":
      return { service: "save_mood", data: { mood_id: change.id } };
    case "rename":
      return { service: "rename_mood", data: { mood_id: change.id, name: change.name } };
    case "delete":
      return { service: "delete_mood", data: { mood_id: change.id } };
    case "move":
      return { service: "move_mood", data: { mood_id: change.id, position: change.to } };
    case "hide":
      return { service: "set_next_mood", data: { mood_id: change.id, enabled: !change.hidden } };
  }
}
