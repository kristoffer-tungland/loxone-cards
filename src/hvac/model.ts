/*!
 * Parts of this file (what the controller does and why) come from PyLoxone-Ui,
 * https://github.com/JoDehli/PyLoxone-Ui, src/hvac-controller/status.js,
 * by JoDehli and contributors, under the Apache License 2.0
 * (LICENSES/Apache-2.0.txt). Changed: rewritten in TypeScript, with the view
 * model and the calls of these cards.
 */

import { domainOf, isAvailable, type ServiceCall } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";

export type HvacMode = "auto" | "heating" | "cooling" | "off";
export type HvacLimit = "maximum_heating" | "minimum_cooling";
/** What a range of the outdoor temperature allows; undefined for what the controller does not do. */
export interface HvacZone {
  heat?: boolean;
  cool?: boolean;
  /** The limit at its lower end. */
  below?: HvacLimit;
  /** The outdoor temperature is in it. */
  active: boolean;
}

/** Bits of the attribute `capabilities`. */
const CAN = { heat: 1, cool: 2, threshold: 16 } as const;

/** In Loxone's order, with the capability a mode needs. */
const MODES: Array<{ mode: HvacMode; needs?: number }> = [
  { mode: "auto" },
  { mode: "heating", needs: CAN.heat },
  { mode: "cooling", needs: CAN.cool },
  { mode: "off" },
];

/** The attribute behind each field of `loxone.set_outdoor_temperature_limits`. */
export const LIMITS: Record<HvacLimit, string> = {
  maximum_heating: "maximum_outdoor_temperature_heating",
  minimum_cooling: "minimum_outdoor_temperature_cooling",
};
export const LIMIT_STEP = 0.5;
/** The ranges of the Loxone app. */
const RANGE_CELSIUS = [-10, 40] as const;
const RANGE_FAHRENHEIT = [14, 104] as const;

const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** The main sensor of an HVAC, or a heating and cooling, controller; not one of its percentages. */
export const isHvac = (hass: HomeAssistant, { entity_id: id, attributes: a }: HassEntityState): boolean =>
  domainOf(id) === "sensor" && hass.entities[id]?.platform === "loxone" && a.device_type === "ClimateController";

export interface HvacRoom {
  uuid: string;
  name: string;
  /** 1 wants heat, -1 wants cooling. */
  demand: number;
  /** The room controller in Home Assistant, unless it is disabled there. */
  entityId?: string;
  available: boolean;
  temperature: number | null;
  target: number | null;
}

/** Demand of the rooms for one direction. */
export interface HvacDemand {
  shown: boolean;
  /** 0–100, or null when not reported. */
  percent: number | null;
  active: boolean;
  blocked: boolean;
}

/** When something that was started for some time ends; "unlimited" until it is turned off. */
export type HvacEnd = Date | "unlimited" | null;

export interface HvacView {
  available: boolean;
  /** Null until the Miniserver has told. */
  mode: HvacMode | null;
  modes: HvacMode[];
  isHeating: boolean;
  isCooling: boolean;
  /** What the controller does and why; null when there is nothing to tell. */
  hint: { what: StringKey[]; why?: StringKey } | null;
  outdoor: number | null;
  /** How the outdoor temperature is found; null when the controller does not use it. */
  outdoorMode: "average_past_48h" | "expected_average_48h" | "current" | null;
  limits: Record<HvacLimit, number | null>;
  /** From the warmest to the coldest; none when the outdoor temperature is not used. */
  zones: HvacZone[];
  heating: HvacDemand;
  cooling: HvacDemand;
  threshold: number | null;
  /** A mode set for some time: until then, or without an end. */
  timer: HvacEnd;
  /** The fan and the emergency heating while they run, with an end when they were started for some time. */
  fan: { until: HvacEnd } | null;
  emergency: { until: HvacEnd } | null;
  rooms: number;
  byLogic: { mode: boolean; limits: Record<HvacLimit, boolean> };
  canSetMode: boolean;
  canSetLimit: Record<HvacLimit, boolean>;
}

/** Loxone counts a demand below one percent as one. */
export const percent = (value: number): number => (value > 0 && value < 1 ? 1 : Math.round(Math.min(100, Math.max(0, value))));

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

export function hvacView(hass: HomeAssistant, stateObj: HassEntityState): HvacView {
  const { attributes: a } = stateObj;
  const available = isAvailable(stateObj);
  const flags = strings(a.current_status_flags);
  const has = (...names: string[]) => names.some((name) => flags.includes(name));
  const isHeating = has("heating_stage_1", "heating_stage_2", "emergency_heating");
  const isCooling = has("cooling_stage_1", "cooling_stage_2");
  const mode = MODES.find((item) => item.mode === a.operating_mode)?.mode ?? null;

  const outdoor = number(a.outdoor_temperature);
  const maximum = number(a[LIMITS.maximum_heating]);
  const minimum = number(a[LIMITS.minimum_cooling]);
  // Without an outdoor temperature nothing is blocked by it.
  const tooWarm = outdoor !== null && maximum !== null && outdoor > maximum;
  const tooCold = outdoor !== null && minimum !== null && outdoor < minimum;
  const threshold = number(a.threshold);
  // Too little demand means that no room asks, not that the percentage is below the threshold.
  const noHeatDemand = !a.heat_demand && (threshold ?? 0) > 0;
  const noCoolDemand = !a.cool_demand && (threshold ?? 0) > 0;

  const capabilities = number(a.capabilities);
  const can = (bit: number) => capabilities === null || (capabilities & bit) !== 0;
  const heat = number(a.heat_demand_percent);
  const cool = number(a.cool_demand_percent);
  const hasDemand = heat !== null || cool !== null;

  const logic = strings(a.controlled_by_logic);
  const byLogic = {
    mode: logic.includes("operating_mode"),
    limits: { maximum_heating: logic.includes(LIMITS.maximum_heating), minimum_cooling: logic.includes(LIMITS.minimum_cooling) },
  };
  const timer = endOf(a.mode_timer_until);
  const services = available ? hass.services?.loxone : undefined;
  const canSetLimit = (field: HvacLimit, value: number | null) =>
    Boolean(services?.set_outdoor_temperature_limits) && value !== null && !byLogic.limits[field];

  const modeOutdoor = a.outdoor_temperature_mode;
  return {
    available,
    mode,
    modes: MODES.filter(({ needs }) => !needs || can(needs)).map((item) => item.mode),
    isHeating,
    isCooling,
    hint:
      serviceHint(a.service_mode) ??
      switchHint(mode, isHeating, isCooling, has) ??
      hint({ mode, isHeating, isCooling, tooWarm, tooCold, noHeatDemand, noCoolDemand }),
    outdoor,
    outdoorMode:
      modeOutdoor === "average_past_48h" || modeOutdoor === "expected_average_48h" || modeOutdoor === "current" ? modeOutdoor : null,
    limits: { maximum_heating: maximum, minimum_cooling: minimum },
    zones: modeOutdoor || outdoor !== null
      ? zonesOf(
          outdoor,
          mode !== "cooling" && can(CAN.heat) ? maximum : null,
          mode !== "heating" && can(CAN.cool) ? minimum : null,
        )
      : [],
    heating: {
      shown: hasDemand && mode !== "cooling",
      percent: heat,
      active: isHeating,
      blocked: !isHeating && (tooWarm || isCooling || mode === "cooling" || noHeatDemand || mode === "off"),
    },
    cooling: {
      shown: hasDemand && mode !== "heating",
      percent: cool,
      active: isCooling,
      blocked: !isCooling && (tooCold || isHeating || mode === "heating" || noCoolDemand || mode === "off"),
    },
    threshold: can(CAN.threshold) ? threshold : null,
    timer,
    fan: running(a.fan, a.fan_timer_until),
    emergency: running(a.emergency_heating, a.emergency_heating_timer_until),
    rooms: Array.isArray(a.room_controllers) ? a.room_controllers.length : 0,
    byLogic,
    // A timer can only be ended in the Loxone app: PyLoxone has no action for it.
    canSetMode: Boolean(services?.set_climate_controller_mode) && mode !== null && !timer && !byLogic.mode,
    canSetLimit: { maximum_heating: canSetLimit("maximum_heating", maximum), minimum_cooling: canSetLimit("minimum_cooling", minimum) },
  };
}

function endOf(until: unknown): HvacEnd {
  const end = typeof until === "string" ? Date.parse(until) : Number.NaN;
  return until === "unlimited" ? until : Number.isFinite(end) ? new Date(end) : null;
}

function running(on: unknown, timer: unknown): { until: HvacEnd } | null {
  const until = endOf(timer);
  return on === true || until ? { until } : null;
}

const SERVICE: Record<string, StringKey> = {
  standby: "hv_service_standby",
  heating: "hv_service_heating",
  cooling: "hv_service_cooling",
  fan: "hv_service_fan",
};

/** In service mode nothing else decides. */
function serviceHint(mode: unknown): HvacView["hint"] {
  const what = typeof mode === "string" && Object.hasOwn(SERVICE, mode) ? SERVICE[mode] : undefined;
  return what ? { what: [what] } : null;
}

/** On its way from heating to cooling or back, and what it waits for. */
function switchHint(mode: HvacMode | null, isHeating: boolean, isCooling: boolean, has: (...names: string[]) => boolean): HvacView["hint"] {
  if (!mode || mode === "off") return null;
  const why: StringKey | undefined = has("reversing_valve_delay")
    ? "hv_wait_valve"
    : has("fan_overrun_delay")
      ? "hv_wait_fan"
      : has("minimum_off_time_delay")
        ? "hv_wait_off"
        : undefined;
  const to: StringKey | undefined = has("switching_to_cooling") ? "hv_to_cooling" : has("switching_to_heating") ? "hv_to_heating" : undefined;
  if (!why && !to) return null;
  const what: StringKey[] = [];
  if (isHeating) what.push("hv_heating_active");
  if (isCooling) what.push("hv_cooling_active");
  if (to) what.push(to);
  if (!what.length) what.push("hv_switching");
  return { what, ...(why ? { why } : {}) };
}

function zonesOf(outdoor: number | null, maximum: number | null, minimum: number | null): HvacZone[] {
  const limits = [
    ...(maximum === null ? [] : [{ field: "maximum_heating" as const, value: maximum, under: outdoor !== null && outdoor <= maximum }]),
    ...(minimum === null ? [] : [{ field: "minimum_cooling" as const, value: minimum, under: outdoor !== null && outdoor < minimum }]),
  ].sort((a, b) => b.value - a.value);
  if (!limits.length) return [];
  const active = outdoor === null ? -1 : limits.filter(({ under }) => under).length;
  // Under the limit for heating it may heat; over the one for cooling it may cool.
  const at = (field: HvacLimit) => limits.findIndex((limit) => limit.field === field);
  return [...limits, undefined].map((limit, index) => ({
    ...(maximum === null ? {} : { heat: index > at("maximum_heating") }),
    ...(minimum === null ? {} : { cool: index <= at("minimum_cooling") }),
    ...(limit ? { below: limit.field } : {}),
    active: index === active,
  }));
}

interface Status {
  mode: HvacMode | null;
  isHeating: boolean;
  isCooling: boolean;
  tooWarm: boolean;
  tooCold: boolean;
  noHeatDemand: boolean;
  noCoolDemand: boolean;
}

function hint(s: Status): HvacView["hint"] {
  if (!s.mode || s.mode === "off") return null;
  const wantsHeat = s.mode !== "cooling";
  const wantsCool = s.mode !== "heating";
  const heatingOff = !s.isHeating && wantsHeat && (s.tooWarm || s.noHeatDemand);
  const coolingOff = !s.isCooling && wantsCool && (s.tooCold || s.noCoolDemand);

  const what: StringKey[] = [];
  if (s.isHeating && s.isCooling) what.push("hv_both_active");
  else if (heatingOff && coolingOff) what.push("hv_both_inactive");
  else {
    if (s.isHeating) what.push("hv_heating_active");
    if (s.isCooling) what.push("hv_cooling_active");
    if (heatingOff) what.push("hv_heating_disabled");
    if (coolingOff) what.push("hv_cooling_disabled");
  }
  if (!what.length) return null;

  const tooWarm = heatingOff && s.tooWarm;
  const tooCold = coolingOff && s.tooCold;
  if (tooWarm && tooCold) return { what, why: "hv_both_blocked" };
  if (tooWarm) return { what, why: "hv_too_warm" };
  if (tooCold) return { what, why: "hv_too_cold" };
  const littleHeat = !wantsHeat || (!s.isHeating && s.noHeatDemand);
  const littleCool = !wantsCool || (!s.isCooling && s.noCoolDemand);
  return littleHeat && littleCool ? { what, why: "hv_little_demand" } : { what };
}

/** What a room aims at: with both limits, the one for what the controller does. */
function targetOf(a: Record<string, unknown>, cooling: boolean): number | null {
  if (Number(a.operating_mode) === -1) return null;
  return number(a.temperature) ?? number(cooling ? a.target_temp_high : a.target_temp_low);
}

/** The rooms of the controller by name, each with its room controller. */
export function hvacRooms(hass: HomeAssistant, stateObj: HassEntityState): HvacRoom[] {
  const raw = stateObj.attributes.room_controllers;
  if (!Array.isArray(raw)) return [];
  const climates = new Map(
    Object.values(hass.states)
      .filter((state) => domainOf(state.entity_id) === "climate" && typeof state.attributes.uuid === "string")
      .map((state) => [state.attributes.uuid as string, state]),
  );
  return (raw as Array<Record<string, unknown> | null>)
    .filter((room): room is Record<string, unknown> => typeof room?.uuid === "string")
    .map((room) => {
      const state = climates.get(room.uuid as string);
      const available = state !== undefined && isAvailable(state);
      const demand = Math.sign(number(room.demand) ?? 0);
      return {
        uuid: room.uuid as string,
        name: String(room.name || state?.attributes.friendly_name || "–"),
        demand,
        entityId: state?.entity_id,
        available,
        temperature: available ? number(state.attributes.current_temperature) : null,
        target: available ? targetOf(state.attributes, demand < 0) : null,
      };
    })
    .sort((x, y) => x.name.localeCompare(y.name));
}

/** The room controllers behind the rooms, to follow their changes. */
export const roomEntities = (hass: HomeAssistant, stateObj: HassEntityState): string[] =>
  hvacRooms(hass, stateObj).flatMap((room) => room.entityId ?? []);

/** What a limit can be set to. */
export function limitRange(stateObj: HassEntityState, field: HvacLimit): { min: number; max: number } {
  const { attributes: a } = stateObj;
  const values = Object.values(LIMITS).flatMap((name) => number(a[name]) ?? []);
  // The Miniserver does not tell its unit; a limit above 40 can only be Fahrenheit.
  const [low, high] = values.some((value) => value > RANGE_CELSIUS[1]) ? RANGE_FAHRENHEIT : RANGE_CELSIUS;
  const value = number(a[LIMITS[field]]) ?? low;
  const protection = field === "minimum_cooling" ? number(a.protection_temperature) : null;
  return { min: Math.min(Math.max(low, protection ?? low), value), max: Math.max(high, value) };
}

export const modeCall = (id: string, mode: HvacMode): ServiceCall => ({
  domain: "loxone",
  service: "set_climate_controller_mode",
  data: { entity_id: id, mode },
});

export const limitCall = (id: string, field: HvacLimit, value: number): ServiceCall => ({
  domain: "loxone",
  service: "set_outdoor_temperature_limits",
  data: { entity_id: id, [field]: value },
});
