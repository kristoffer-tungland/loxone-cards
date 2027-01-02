/** The texts of a control's values and choices. */

import { localize } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";
import { formatState, type SelectSpec, type ValueSpec } from "./model";

export const languageOf = (hass: HomeAssistant | undefined): string => hass?.locale?.language ?? hass?.language ?? "en";

export function optionLabel(hass: HomeAssistant, stateObj: HassEntityState, spec: SelectSpec, option: string): string {
  if (spec.labels) return spec.labels.get(option) ?? option;
  if (spec.attribute === "percentage") return option === "0" ? localize(hass, "lc_off") : `${option} %`;
  if (spec.attribute) return hass.formatEntityAttributeValue?.(stateObj, spec.attribute, option) ?? option;
  return formatState(hass, stateObj, option);
}

export function formatValue(hass: HomeAssistant, spec: Pick<ValueSpec, "unit">, value: number): string {
  const space = spec.unit === "°" || !spec.unit ? "" : " ";
  return `${value.toLocaleString(languageOf(hass), { maximumFractionDigits: 3 })}${space}${spec.unit}`;
}
