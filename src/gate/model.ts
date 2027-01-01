/**
 * View model for a gate or garage door: how far it is open, which way it
 * moves, and the three commands it takes.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { isAvailable, type ServiceCall } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";

/** Home Assistant's `CoverEntityFeature`, the ones used here. */
const FEATURE = { open: 1, close: 2, stop: 8 } as const;
/** PyLoxone's own bit in them: the Miniserver can open this gate partially (0.17.0). */
const PARTIAL = 8192;

/** What is drawn: a door that rolls up, a gate that slides aside, or a door that folds to both sides. */
export type GateKind = "garage" | "gate" | "door";

const CLASSES: readonly unknown[] = ["garage", "gate", "door"];

/** Loxone's gate block, or such a cover of another integration. */
export const isGate = ({ attributes: a }: HassEntityState): boolean =>
  a.device_type === "Gate" || CLASSES.includes(a.device_class);

export interface GateView {
  kind: GateKind;
  available: boolean;
  /** The open share, as both Loxone and Home Assistant count it; null when not known. */
  position: number | null;
  moving: "opening" | "closing" | null;
  /** The buttons it has at all, and those that would do something now. */
  open: { shown: boolean; enabled: boolean };
  close: { shown: boolean; enabled: boolean };
  stop: { shown: boolean; enabled: boolean };
  partial: { shown: boolean; enabled: boolean };
  /** The Miniserver holds back a direction, for example while a car stands under the door. */
  prevented: { open: boolean; close: boolean };
}

export function gateView(stateObj: HassEntityState): GateView {
  const { state, attributes: a } = stateObj;
  const available = isAvailable(stateObj);
  const features = Number(a.supported_features ?? 0);
  const value = a.current_position;
  const position =
    available && typeof value === "number" && Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, value))) : null;
  const moving = state === "opening" || state === "closing" ? state : null;
  const button = (feature: number, there = false) => ({
    shown: (features & feature) !== 0,
    enabled: available && !there,
  });
  const prevented = { open: available && a.prevent_open === true, close: available && a.prevent_close === true };
  return {
    kind: CLASSES.includes(a.device_class) ? (a.device_class as GateKind) : "gate",
    available,
    position,
    moving,
    open: button(FEATURE.open, prevented.open || (!moving && position === 100)),
    close: button(FEATURE.close, prevented.close || (!moving && position === 0)),
    // Always there to press: the movement is reported a moment after it starts.
    stop: button(FEATURE.stop),
    // Either way can lead there, so a blocked direction holds it back, as in the app.
    partial: button(PARTIAL, prevented.open || prevented.close),
    prevented,
  };
}

/** The gate can, and the installed PyLoxone has the action. */
export const canOpenPartially = (hass: HomeAssistant, view: GateView): boolean =>
  view.partial.shown && Boolean(hass.services?.loxone?.gate_partially_open);

export const partialCall = (entity_id: string): ServiceCall => ({ domain: "loxone", service: "gate_partially_open", data: { entity_id } });

/** The status, as a string and the percent in it. Null when the position is not known. */
export function gateStatus({ position: value, moving }: GateView): { key: StringKey; value: number } | null {
  if (value === null) return null;
  if (moving) return { key: moving === "opening" ? "bl_opening" : "bl_closing", value };
  return { key: value <= 0 ? "bl_closed" : value >= 100 ? "bl_open" : "bl_open_by", value };
}

/** How far open to draw it: without a position, by the state. */
export const drawnShare = (view: GateView, state: string): number | null =>
  view.position !== null ? view.position / 100 : state === "closed" ? 0 : state === "open" ? 1 : null;
