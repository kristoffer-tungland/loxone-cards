/**
 * Card names composed the way the built-in cards do it (Home Assistant
 * "Card naming"): `name` is a string, one part, or a list of parts joined
 * with spaces. Parts without a value (no area, no floor, ...) are skipped.
 *
 *   name:
 *     - type: area
 *     - type: text
 *       text: heating
 */

import type { HomeAssistant } from "./types";

export type NamePartType = "entity" | "device" | "parent_device" | "area" | "floor" | "text";

export interface NamePart {
  type: NamePartType;
  text?: string;
}

export type NameConfig = string | NamePart | NamePart[];

/** The value of one part for an entity, or "" when it has none. */
export function namePart(hass: HomeAssistant, entityId: string, part: NamePart): string {
  const entry = hass.entities[entityId];
  const device = entry?.device_id ? hass.devices[entry.device_id] : undefined;
  const areaId = entry?.area_id || device?.area_id || undefined;
  const area = areaId ? hass.areas?.[areaId] : undefined;
  switch (part.type) {
    case "text":
      return part.text ?? "";
    case "entity":
      return entry?.name ?? "";
    case "device":
      return device?.name_by_user || device?.name || "";
    case "parent_device": {
      const parent = device?.via_device_id ? hass.devices[device.via_device_id] : undefined;
      return parent?.name_by_user || parent?.name || "";
    }
    case "area":
      return area?.name ?? "";
    case "floor":
      return area?.floor_id ? (hass.floors?.[area.floor_id]?.name ?? "") : "";
    default:
      return "";
  }
}

/**
 * The card name: the configured name, composed from its parts, or else the
 * first non-empty default.
 */
export function composeName(
  hass: HomeAssistant,
  entityId: string,
  name: NameConfig | undefined,
  fallback: () => string,
): string {
  if (typeof name === "string") return name;
  const parts = Array.isArray(name) ? name : name ? [name] : [];
  const composed = parts
    .map((part) => namePart(hass, entityId, part).trim())
    .filter(Boolean)
    .join(" ");
  return composed || fallback();
}
