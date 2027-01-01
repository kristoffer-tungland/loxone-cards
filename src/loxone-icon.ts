/**
 * An entity's icon: the one set in Home Assistant, else what the card or Home
 * Assistant would show. The icon a block was given in Loxone Config comes back
 * when PyLoxone hands it out (JoDehli/PyLoxone#684).
 */

import { html, type TemplateResult } from "lit";

import type { HassEntityState, HomeAssistant } from "./types";

/** What PyLoxone sets by itself on some entities; not a choice of the user. */
const PYLOXONE_ICONS = new Set([
  "mdi:brightness-4",
  "mdi:brightness-6",
  "mdi:calendar-clock",
  "mdi:eyedropper-variant",
  "mdi:fan",
  "mdi:gesture-tap-button",
  "mdi:hubspot",
  "mdi:information-outline",
  "mdi:lightbulb",
  "mdi:lightbulb-group",
  "mdi:motion-sensor",
  "mdi:power-plug-off",
]);

/** The icon that the user chose for the entity in Home Assistant. */
export function ownIcon(stateObj: HassEntityState | undefined, hass?: HomeAssistant): string | undefined {
  const icon = stateObj?.attributes.icon;
  if (typeof icon !== "string" || !icon) return undefined;
  return PYLOXONE_ICONS.has(icon) && hass?.entities?.[stateObj!.entity_id]?.icon !== icon ? undefined : icon;
}

/**
 * The icon of an entity. `drawing` is what the card shows for a block without
 * an icon set by the user, instead of Home Assistant's icon.
 */
export function entityIcon(
  hass: HomeAssistant | undefined,
  stateObj: HassEntityState | undefined,
  cls = "",
  drawing?: TemplateResult,
): TemplateResult {
  if (drawing && !ownIcon(stateObj, hass)) return drawing;
  return html`<ha-state-icon class=${cls} .hass=${hass} .stateObj=${stateObj}></ha-state-icon>`;
}
