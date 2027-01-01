/** Which full card shows an entity, for a card that is not made for one kind of control. */

import { isMonitor } from "../energy-flow/monitor";
import { isHvac } from "../hvac/model";
import { hasFullPage } from "../light-controller/model";
import { isCentralLight } from "../light-overview/model";
import { isPresenceBlock } from "../presence/model";
import { ROOM_CONTROLLER_MODEL } from "../room-controller/model";
import { isScheduleBlock } from "../schedule/model";
import type { HomeAssistant, LovelaceCardConfig } from "../types";

/** Undefined when Home Assistant's own dialog is the better one. */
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
      return isPresenceBlock(hass, stateObj) ? card("presence") : undefined;
    case "sensor":
      if (isMonitor(stateObj)) return card("energy-flow");
      if (isHvac(hass, stateObj)) return card("hvac");
      return isScheduleBlock(hass, stateObj) ? card("schedule") : undefined;
    case "media_player":
      return card("media-player");
    default:
      return undefined;
  }
}
