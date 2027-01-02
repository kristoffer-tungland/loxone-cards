/**
 * View model for Loxone's fire and water alarm (`SmokeAlarm`): its level and
 * what set it off. The level and the causes come with PyLoxone 0.18.0; an older
 * one only tells whether there is an alarm.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { isAvailable } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";

export const isSmokeAlarm = (hass: HomeAssistant, { entity_id: id, attributes: a }: HassEntityState): boolean =>
  id.startsWith("binary_sensor.") && hass.entities[id]?.platform === "loxone" && a.device_type === "smoke";

const CAUSES: Record<string, { text: StringKey; icon: string }> = {
  smoke: { text: "sm_smoke", icon: "mdi:smoke" },
  water: { text: "sm_water", icon: "mdi:water-alert" },
  temperature: { text: "sm_temperature", icon: "mdi:thermometer-alert" },
  arc_fault: { text: "sm_arc_fault", icon: "mdi:flash-alert" },
};

export interface SmokeView {
  /** Null while the state is not known. */
  level: "none" | "pre" | "main" | "alarm" | null;
  causes: Array<{ text: StringKey; icon: string }>;
  /** The last change Home Assistant knows of. */
  since: Date | null;
}

export function smokeView(stateObj: HassEntityState): SmokeView {
  const a = stateObj.attributes;
  const since = Date.parse(stateObj.last_changed);
  if (!isAvailable(stateObj)) return { level: null, causes: [], since: null };
  const on = stateObj.state === "on";
  return {
    // An alarm of a level that is not known is an alarm all the same.
    level: !on ? "none" : a.alarm_level === "pre_alarm" ? "pre" : a.alarm_level === "main_alarm" ? "main" : "alarm",
    causes: on && Array.isArray(a.alarm_causes) ? a.alarm_causes.flatMap((cause) => CAUSES[String(cause)] ?? []) : [],
    since: Number.isFinite(since) ? new Date(since) : null,
  };
}
