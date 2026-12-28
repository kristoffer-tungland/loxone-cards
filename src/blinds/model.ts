/**
 * View model for a blind, shutter, curtain, awning or window: how far it is
 * closed as Loxone counts it, and the commands it takes.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { isAvailable, type ServiceCall } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";

/** Home Assistant's `CoverEntityFeature`, the ones used here. */
const FEATURE = { setPosition: 4, stop: 8, setTilt: 128 } as const;

export type BlindKind = "blind" | "shutter" | "curtain" | "awning" | "window";

export function blindKind(stateObj: HassEntityState): BlindKind {
  const { device_type, device_class } = stateObj.attributes;
  if (device_type === "Window" || device_class === "window") return "window";
  if (device_class === "blind" || device_class === "curtain" || device_class === "awning") return device_class;
  return "shutter";
}

/**
 * Loxone counts the closed (or extended) share, Home Assistant the open one;
 * for a window both count the open share. The same both ways.
 */
export function loxonePercent(kind: BlindKind, position: number): number {
  return Math.round(kind === "window" ? position : 100 - position);
}

export interface BlindView {
  kind: BlindKind;
  available: boolean;
  /** As Loxone counts it; null when not known. */
  position: number | null;
  /** 0 = level, 100 = closed; null without slats. */
  slats: number | null;
  moving: "opening" | "closing" | null;
  canSetPosition: boolean;
  canSetSlats: boolean;
  canStop: boolean;
  /** Up and down in steps, or for as long as the button is held (PyLoxone 0.16.0). */
  canStep: boolean;
  canShade: boolean;
  /** The sun position automation; null for a blind without it. */
  sun: { on: boolean; text: string } | null;
  /** Why it is locked, "" when no reason is given; null when it is not. */
  locked: string | null;
}

const percent = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null;
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function blindView(hass: Pick<HomeAssistant, "services">, stateObj: HassEntityState): BlindView {
  const a = stateObj.attributes;
  const kind = blindKind(stateObj);
  const available = isAvailable(stateObj);
  const features = Number(a.supported_features ?? 0);
  const actions = hass.services?.loxone ?? {};
  const jalousie = a.device_type === "Jalousie";
  const position = available ? percent(a.current_position) : null;
  const tilt = available && kind === "blind" ? percent(a.current_tilt_position) : null;
  return {
    kind,
    available,
    position: position === null ? null : loxonePercent(kind, position),
    slats: tilt === null ? null : Math.round(100 - tilt),
    moving: stateObj.state === "opening" || stateObj.state === "closing" ? stateObj.state : null,
    canSetPosition: position !== null && (features & FEATURE.setPosition) !== 0,
    canSetSlats: tilt !== null && (features & FEATURE.setTilt) !== 0,
    canStop: (features & FEATURE.stop) !== 0,
    canStep: "step_cover" in actions && (jalousie || a.device_type === "Window"),
    canShade: "quick_shade" in actions && jalousie,
    // PyLoxone gives "on" or "off", and only for a blind with the automation.
    sun:
      available && "enable_sun_automation" in actions && (a.auto_state === "on" || a.auto_state === "off")
        ? { on: a.auto_state === "on", text: text(a.automatic_text) }
        : null,
    locked: available && a.locked === true ? text(a.locked_reason) : null,
  };
}

/** The status in Loxone's words, as a string and the percent in it. Null when the position is not known. */
export function blindStatus(view: BlindView): { key: StringKey; value: number } | null {
  const { kind, position: value, moving } = view;
  if (value === null) return null;
  const awning = kind === "awning";
  if (moving === "opening") return { key: awning ? "bl_retracting" : "bl_opening", value };
  if (moving === "closing") return { key: awning ? "bl_extending" : "bl_closing", value };
  if (kind === "window") return { key: value <= 0 ? "bl_closed" : value >= 100 ? "bl_open" : "bl_open_by", value };
  if (value <= 0) return { key: awning ? "bl_retracted" : "bl_open", value };
  if (value >= 100) return { key: awning ? "bl_extended" : "bl_closed", value };
  return { key: awning ? "bl_extended_by" : "bl_closed_by", value };
}

/** Whether to say that the slats are level: at rest, and with slats to see. */
export const slatsLevel = (view: BlindView): boolean =>
  !view.moving && view.slats === 0 && view.position !== null && view.position > 0;

export type Direction = "open" | "close";

/** The labels of the two directions, one step (or held) and all the way. */
export function directionLabels(kind: BlindKind): Record<Direction, { step: StringKey; full: StringKey }> {
  switch (kind) {
    case "awning":
      return { open: { step: "bl_in", full: "bl_full_in" }, close: { step: "bl_out", full: "bl_full_out" } };
    case "curtain":
    case "window":
      return { open: { step: "bl_do_open", full: "bl_full_open" }, close: { step: "bl_do_close", full: "bl_full_close" } };
    default:
      return { open: { step: "cc_up", full: "bl_full_up" }, close: { step: "cc_down", full: "bl_full_down" } };
  }
}

const cover = (entityId: string, service: string, data: Record<string, unknown> = {}): ServiceCall => ({
  domain: "cover",
  service,
  data: { entity_id: entityId, ...data },
});
const loxone = (entityId: string, service: string, data: Record<string, unknown> = {}): ServiceCall => ({
  ...cover(entityId, service, data),
  domain: "loxone",
});

export const fullCall = (id: string, direction: Direction): ServiceCall => cover(id, `${direction}_cover`);
export const stopCall = (id: string): ServiceCall => cover(id, "stop_cover");
export const shadeCall = (id: string): ServiceCall => loxone(id, "quick_shade");
export const sunCall = (id: string, on: boolean): ServiceCall =>
  loxone(id, on ? "enable_sun_automation" : "disable_sun_automation");
export const stepCall = (id: string, direction: Direction, action: "pulse" | "start" | "stop"): ServiceCall =>
  loxone(id, "step_cover", { direction, action });
/** `value` as Loxone counts it. */
export const positionCall = (id: string, kind: BlindKind, value: number): ServiceCall =>
  cover(id, "set_cover_position", { position: loxonePercent(kind, value) });
export const slatsCall = (id: string, value: number): ServiceCall =>
  cover(id, "set_cover_tilt_position", { tilt_position: 100 - value });
