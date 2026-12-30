/**
 * View model for a Loxone presence block (`PresenceDetector`): whether someone
 * is there, since when, and the commands the block takes.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { domainOf, isAvailable, type ServiceCall } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";

const CLASSES: readonly unknown[] = ["presence", "occupancy", "motion"];

/** Loxone's block, or such a sensor of another integration. */
export const isPresence = ({ entity_id, attributes: a }: HassEntityState): boolean =>
  domainOf(entity_id) === "binary_sensor" && (a.device_type === "presence" || CLASSES.includes(a.device_class));

/**
 * The block itself, which takes commands. The presence of a ventilation unit
 * is also a Loxone sensor of this type, but only a value: PyLoxone gives it no
 * `state_uuid`.
 */
export function isPresenceBlock(hass: HomeAssistant, stateObj: HassEntityState): boolean {
  const { entity_id: id, attributes: a } = stateObj;
  return (
    domainOf(id) === "binary_sensor" &&
    hass.entities[id]?.platform === "loxone" &&
    a.device_type === "presence" &&
    Boolean(a.state_uuid)
  );
}

export interface PresenceView {
  available: boolean;
  active: boolean;
  status: StringKey | null;
  /** The last change Home Assistant knows of. */
  since: Date | null;
  canCommand: boolean;
}

export function presenceView(hass: HomeAssistant, stateObj: HassEntityState): PresenceView {
  const available = isAvailable(stateObj);
  const active = stateObj.state === "on";
  const changed = Date.parse(stateObj.last_changed);
  return {
    available,
    active,
    status: available ? (active ? "pr_active" : "pr_inactive") : null,
    since: available && Number.isFinite(changed) ? new Date(changed) : null,
    canCommand: available && isPresenceBlock(hass, stateObj) && Boolean(hass.services?.loxone?.event_websocket_command),
  };
}

const command = (device: string, value: string): ServiceCall => ({
  domain: "loxone",
  service: "event_websocket_command",
  data: { device, value },
});

/** What a time is chosen for: presence on or off until then. */
export type Hold = "on" | "off";

/**
 * Presence on or off for a duration, as Loxone's structure file describes
 * `presence/{value}` and `deactivate/{value}`. It names no unit; its other
 * durations are in seconds. Null when `end` has passed.
 */
export function holdCall(id: string, hold: Hold, end: Date, now = new Date()): ServiceCall | null {
  const seconds = Math.round((end.getTime() - now.getTime()) / 1000);
  return seconds > 0 ? command(id, `${hold === "on" ? "presence" : "deactivate"}/${seconds}`) : null;
}

/** Off for a moment only: there is no command of its own, and the next movement starts presence again. */
export const endCall = (id: string): ServiceCall => command(id, "deactivate/1");
