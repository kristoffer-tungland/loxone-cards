/** Which full card shows an entity, for a card that is not made for one kind of control. */

import { isAlarmClock } from "../alarm-clock/model";
import { isMonitor } from "../energy-flow/monitor";
import { isHvac } from "../hvac/model";
import { hasFullPage } from "../light-controller/model";
import { isCentralLight } from "../light-overview/model";
import { isPresenceBlock } from "../presence/model";
import { ROOM_CONTROLLER_MODEL } from "../room-controller/model";
import { isScheduleBlock } from "../schedule/model";
import { isSmokeAlarm } from "../smoke-alarm/model";
import { isVentilation } from "../ventilation/model";
import { isWallbox } from "../wallbox/model";
import { EN_CARD_TAG, hasEntityDialog } from "../entity/model";
import { isGate } from "../gate/model";
import type { HomeAssistant, LovelaceCardConfig } from "../types";

/** Loxone's own controls; undefined for the others, see `dialogCardFor`. */
export function fullCardFor(hass: HomeAssistant, entityId: string): LovelaceCardConfig | undefined {
  const entry = hass.entities[entityId];
  const stateObj = hass.states[entityId];
  if (entry?.platform !== "loxone" || !stateObj) return undefined;
  const card = (name: string) => ({ type: `custom:loxone-${name}-card`, entity: entityId });
  switch (entityId.split(".")[0]) {
    case "light":
      if (isCentralLight(stateObj)) return card("light-overview");
      return hasFullPage(hass, entityId) ? card("light-controller") : undefined;
    case "climate":
      return entry.device_id && hass.devices[entry.device_id]?.model === ROOM_CONTROLLER_MODEL
        ? card("room-controller")
        : undefined;
    case "cover":
      if (stateObj.attributes.device_type === "Gate") return card("gate");
      return ["Jalousie", "Window"].includes(String(stateObj.attributes.device_type)) ? card("blinds") : undefined;
    case "binary_sensor":
      if (isSmokeAlarm(hass, stateObj)) return card("smoke-alarm");
      return isPresenceBlock(hass, stateObj) ? card("presence") : undefined;
    case "sensor":
      if (isMonitor(stateObj)) return card("energy-flow");
      if (isHvac(hass, stateObj)) return card("hvac");
      if (isAlarmClock(hass, stateObj)) return card("alarm-clock");
      return isScheduleBlock(hass, stateObj) ? card("schedule") : undefined;
    case "alarm_control_panel":
      return card("alarm");
    case "fan":
      return isVentilation(hass, stateObj) ? card("ventilation") : undefined;
    case "switch":
      return isWallbox(hass, stateObj) ? card("wallbox") : undefined;
    case "media_player":
      return card("media-player");
    default:
      return undefined;
  }
}

/** What the dialog shows for any entity; undefined for the kinds that only Home Assistant's own dialog can show. */
export function dialogCardFor(hass: HomeAssistant, entityId: string): LovelaceCardConfig | undefined {
  const stateObj = hass.states[entityId];
  if (!stateObj) return undefined;
  const full = fullCardFor(hass, entityId);
  if (full) return full;
  if (entityId.startsWith("media_player.")) return { type: "custom:loxone-media-player-card", entity: entityId };
  if (entityId.startsWith("cover.") && isGate(stateObj)) return { type: "custom:loxone-gate-card", entity: entityId };
  return hasEntityDialog(entityId) ? { type: `custom:${EN_CARD_TAG}`, entity: entityId } : undefined;
}
