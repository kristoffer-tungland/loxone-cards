/**
 * The light circuits of a controller. PyLoxone makes a light entity of each,
 * but leaves them disabled unless asked to enable them, so those without one
 * come from the controller's own `circuits` (PyLoxone 0.15.0).
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { ServiceCall } from "../control/model";
import type { HomeAssistant } from "../types";
import { LISTED, circuitKey, circuitsOf, colorCall, isListed, masterView, parseColor, type Circuit } from "./colors";
import { brightnessPct, buildLightView, circuitNames, findCircuits, type LightView } from "./model";

const DIMMERS = ["Dimmer", "EIBDimmer"];

/** What the installed PyLoxone can change. */
function usable(hass: HomeAssistant, { type }: Circuit): boolean {
  const actions = hass.services?.loxone;
  return type === "ColorPickerV2" ? Boolean(actions?.set_color) : (type === "Switch" || DIMMERS.includes(type)) && Boolean(actions?.set_circuit);
}

const listed = (hass: HomeAssistant, controller: string, id: string): Circuit | undefined =>
  circuitsOf(hass.states[controller]).find(({ key }) => LISTED + key === id);

/** The circuits in the controller's order: the ids of their lights, or of our own. */
export function lightCircuits(hass: HomeAssistant, controller: string): string[] {
  const lights = findCircuits(hass, controller);
  const byKey = new Map(lights.map((id) => [circuitKey(hass, controller, id), id]));
  // One that cannot be told apart could be shown twice.
  if (byKey.has(null)) return lights;
  const missing = circuitsOf(hass.states[controller]).filter((circuit) => !byKey.has(circuit.key) && usable(hass, circuit));
  if (!missing.length) return lights;
  const added = new Set(missing.map(({ key }) => key));
  return circuitsOf(hass.states[controller]).flatMap(({ key }) => byKey.get(key) ?? (added.has(key) ? LISTED + key : []));
}

/** Their short names, in the same order. */
export function lightCircuitNames(hass: HomeAssistant, controller: string, ids: string[]): string[] {
  const lights = ids.filter((id) => !isListed(id));
  const names = new Map(circuitNames(hass, lights).map((name, index) => [lights[index], name]));
  return ids.map((id) => names.get(id) ?? listed(hass, controller, id)?.name ?? "");
}

export function circuitView(hass: HomeAssistant, controller: string, id: string): LightView | undefined {
  if (!isListed(id)) return buildLightView(hass, id);
  const circuit = listed(hass, controller, id);
  const stateObj = hass.states[controller];
  if (!circuit || !stateObj) return undefined;
  if (circuit.type === "ColorPickerV2") {
    const color = parseColor(circuit.color) ? String(circuit.color) : null;
    return {
      ...masterView(stateObj, {
        picker: String(circuit.picker ?? ""),
        minKelvin: circuit.tw_min ?? 2700,
        maxKelvin: circuit.tw_max ?? 6500,
        color,
        running: { sequence: null, daylight: false },
      }),
      entityId: id,
    };
  }
  const dimmable = DIMMERS.includes(circuit.type);
  const position = typeof circuit.position === "number" ? circuit.position : 0;
  const on = dimmable ? position > 0 : circuit.on === true;
  return {
    entityId: id,
    available: stateObj.state !== "unavailable" && stateObj.state !== "unknown",
    on,
    mood: null,
    active: [],
    manual: false,
    moods: [],
    brightness: dimmable && on ? brightnessPct(position) : null,
    dimmable,
    color: { hs: false, temp: false, hsColor: null, rgb: null, kelvin: null, minKelvin: 2700, maxKelvin: 6500, white: false },
    stateObj,
  };
}

/** What `light.turn_on` or `light.turn_off` would do, for a circuit without an entity. */
export function circuitCall(controller: string, view: LightView, service: string, data: Record<string, unknown>): ServiceCall {
  const key = view.entityId.slice(LISTED.length);
  const on = service === "turn_on";
  const brightness = on ? Number(data.brightness_pct ?? view.brightness ?? 100) : 0;
  const { hs, temp, hsColor, kelvin, minKelvin } = view.color;
  if (hs || temp) {
    const { hs_color: newHs, color_temp_kelvin: newKelvin } = data as { hs_color?: [number, number]; color_temp_kelvin?: number };
    // Only the brightness: the colour stays, and is white where none is known.
    const tone = newKelvin ?? (newHs || hsColor ? null : (kelvin ?? (temp ? minKelvin : null)));
    const [hue, saturation] = newHs ?? hsColor ?? [0, 0];
    return colorCall(controller, key, tone !== null ? { mode: "white", kelvin: tone, brightness } : { mode: "color", hue, saturation, brightness });
  }
  return {
    domain: "loxone",
    service: "set_circuit",
    data: { entity_id: controller, circuit: key, ...(view.dimmable ? { brightness } : { on }) },
  };
}
