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
  /** Loxone's own start of the presence, else the last change Home Assistant knows of. */
  since: Date | null;
  /** The reason ("" without one) while the block is locked, else null. */
  locked: string | null;
  /** The end of a deactivation, and of an activation, when Loxone tells. */
  lockedUntil: Date | null;
  activeUntil: Date | null;
  /** Seconds that presence lasts after the last movement; null when not known. */
  overrun: number | null;
  canCommand: boolean;
  canSetOverrun: boolean;
}

/** A time that is still to come. */
function future(value: unknown): Date | null {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return time > Date.now() ? new Date(time) : null;
}

export function presenceView(hass: HomeAssistant, stateObj: HassEntityState): PresenceView {
  const available = isAvailable(stateObj);
  const active = stateObj.state === "on";
  const a = stateObj.attributes;
  const started = active ? Date.parse(String(a.active_since ?? "")) : NaN;
  const changed = Number.isFinite(started) ? started : Date.parse(stateObj.last_changed);
  const block = available && isPresenceBlock(hass, stateObj);
  return {
    available,
    active,
    status: available ? (active ? "pr_active" : "pr_inactive") : null,
    since: available && Number.isFinite(changed) ? new Date(changed) : null,
    locked: available && a.locked === true ? String(a.locked_reason ?? "") : null,
    lockedUntil: available && (a.locked === true || !active) ? future(a.locked_until) : null,
    activeUntil: available && active ? future(a.active_until) : null,
    overrun: available && typeof a.overrun_time === "number" && a.overrun_time > 0 ? a.overrun_time : null,
    canCommand: block && Boolean(hass.services?.loxone?.deactivate_presence ?? hass.services?.loxone?.event_websocket_command),
    canSetOverrun: block && Boolean(hass.services?.loxone?.set_presence_overrun_time),
  };
}

/** What a time is chosen for: presence on or off until then. */
export type Hold = "on" | "off";

/**
 * Presence on or off for some seconds. A PyLoxone without actions for it gets
 * Loxone's own `presence/{value}` and `deactivate/{value}`; the structure file
 * names no unit, and its other durations are in seconds.
 */
function hold(hass: HomeAssistant, id: string, to: Hold, seconds: number): ServiceCall {
  const service = to === "on" ? "activate_presence" : "deactivate_presence";
  return hass.services?.loxone?.[service]
    ? { domain: "loxone", service, data: { entity_id: id, duration: { seconds } } }
    : {
        domain: "loxone",
        service: "event_websocket_command",
        data: { device: id, value: `${to === "on" ? "presence" : "deactivate"}/${seconds}` },
      };
}

/** Null when `end` has passed. */
export function holdCall(hass: HomeAssistant, id: string, to: Hold, end: Date, now = new Date()): ServiceCall | null {
  const seconds = Math.round((end.getTime() - now.getTime()) / 1000);
  return seconds > 0 ? hold(hass, id, to, seconds) : null;
}

/** Off for a moment only: there is no command of its own, and the next movement starts presence again. */
export const endCall = (hass: HomeAssistant, id: string): ServiceCall => hold(hass, id, "off", 1);

export const overrunCall = (id: string, seconds: number): ServiceCall => ({
  domain: "loxone",
  service: "set_presence_overrun_time",
  data: { entity_id: id, duration: { seconds } },
});
