/**
 * View model for Loxone's window and door monitor (`WindowMonitor`). PyLoxone
 * gives a binary sensor per contact, with the exact state as `position` and the
 * name of its monitor as `monitor`. Contacts of other integrations, which are
 * open or closed, can be listed too.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { isAvailable } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";

/** In the order of the app: what needs attention first. */
export const POSITIONS = ["offline", "open", "tilted", "unlocked", "closed", "locked"] as const;
export type Position = (typeof POSITIONS)[number];

export const isContact = (hass: HomeAssistant, { entity_id: id, attributes: a }: HassEntityState): boolean =>
  id.startsWith("binary_sensor.") && hass.entities[id]?.platform === "loxone" && a.device_type === "WindowMonitor";

export interface WindowsConfig {
  /** Contacts to show in place of Loxone's. */
  entities?: string[];
  /** Only those of the monitor with this name. */
  monitor?: string;
}

export interface Contact {
  entityId: string;
  name: string;
  /** The room, and where in it. */
  place: string;
  door: boolean;
  position: Position;
}

export interface WindowsView {
  contacts: Contact[];
  count: Record<Position, number>;
}

/** The names of the monitors, for the editor. */
export const monitors = (hass: HomeAssistant): string[] =>
  [
    ...new Set(
      Object.values(hass.states)
        .filter((item) => isContact(hass, item))
        .flatMap(({ attributes: a }) => (typeof a.monitor === "string" && a.monitor ? [a.monitor] : [])),
    ),
  ].sort((a, b) => a.localeCompare(b));

export function contactIds(hass: HomeAssistant, config: WindowsConfig): string[] {
  if (config.entities?.length) return config.entities.filter((id) => hass.states[id]);
  return Object.values(hass.states)
    .filter((item) => isContact(hass, item) && !hass.entities[item.entity_id]?.hidden)
    .filter((item) => !config.monitor || item.attributes.monitor === config.monitor)
    .map((item) => item.entity_id);
}

export function position(stateObj: HassEntityState): Position {
  if (!isAvailable(stateObj) || stateObj.state === "unknown") return "offline";
  const exact = stateObj.attributes.position as Position;
  return POSITIONS.includes(exact) ? exact : stateObj.state === "on" ? "open" : "closed";
}

export function windowsView(hass: HomeAssistant, config: WindowsConfig): WindowsView {
  const contacts = contactIds(hass, config).map((entityId): Contact => {
    const stateObj = hass.states[entityId];
    const entry = hass.entities[entityId];
    const area = entry?.area_id ?? (entry?.device_id ? hass.devices[entry.device_id]?.area_id : null);
    return {
      entityId,
      name: String(stateObj.attributes.friendly_name ?? entityId),
      place: [area && hass.areas?.[area]?.name, stateObj.attributes.install_place].filter(Boolean).join(" · "),
      door: ["door", "garage_door", "opening"].includes(String(stateObj.attributes.device_class)),
      position: position(stateObj),
    };
  });
  const rank = (contact: Contact) => POSITIONS.indexOf(contact.position);
  contacts.sort((a, b) => rank(a) - rank(b) || a.place.localeCompare(b.place) || a.name.localeCompare(b.name));
  const count = Object.fromEntries(POSITIONS.map((name) => [name, contacts.filter((item) => item.position === name).length]));
  return { contacts, count: count as WindowsView["count"] };
}

/** What the status says: each kind that needs attention with its number, or that all is well. */
export function windowsStatus({ count }: WindowsView): Array<{ key: StringKey; count: number }> {
  const parts: Array<{ key: StringKey; count: number }> = [];
  if (count.offline) parts.push({ key: "wi_n_offline", count: count.offline });
  if (count.open) parts.push({ key: count.open === 1 ? "wi_1_open" : "wi_n_open", count: count.open });
  if (count.tilted) parts.push({ key: "wi_n_tilted", count: count.tilted });
  if (count.unlocked) parts.push({ key: count.unlocked === 1 ? "wi_1_unlocked" : "wi_n_unlocked", count: count.unlocked });
  return parts.length ? parts : [{ key: count.locked ? "wi_all_locked" : "wi_all_closed", count: 0 }];
}
