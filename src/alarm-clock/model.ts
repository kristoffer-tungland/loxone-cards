/**
 * View model for Loxone's alarm clock (`AlarmClock`): the next alarm, whether
 * it rings or snoozes, and its alarms. PyLoxone (0.18.0) gives one sensor with
 * the time of the next alarm, and the rest as attributes.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { isAvailable, type ServiceCall } from "../control/model";
import type { HassEntityState, HomeAssistant } from "../types";

export const isAlarmClock = (hass: HomeAssistant, { entity_id: id, attributes: a }: HassEntityState): boolean =>
  id.startsWith("sensor.") && hass.entities[id]?.platform === "loxone" && a.device_type === "AlarmClock";

export interface ClockEntry {
  id: string;
  name: string;
  active: boolean;
  /** "06:30" */
  time: string;
  /** Ids of Loxone's operating modes, 3 for Monday to 9 for Sunday; null for an alarm of a Touch Nightlight. */
  modes: number[] | null;
  /** Of a Touch Nightlight: every day, else once. */
  daily: boolean | null;
}

/** In seconds. */
export type ClockDuration = "snooze_duration" | "ring_duration" | "prepare_duration";

export interface ClockView {
  /** Off when the logic in Loxone Config turned the alarm clock off. */
  enabled: boolean;
  /** Ringing wins over snoozing, which wins over waiting. */
  phase: "ringing" | "snoozing" | "waiting" | "none";
  /** The end of the ringing or snoozing. */
  until: Date | null;
  next: Date | null;
  /** The name of the alarm the status is about. */
  entry: string | null;
  entries: ClockEntry[] | null;
  durations: Partial<Record<ClockDuration, number>>;
  sound: string | null;
  sounds: string[];
  /** In percent. */
  volume: number | null;
  rising: boolean | null;
}

const date = (value: unknown): Date | null => {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? new Date(time) : null;
};
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

function parseEntries(raw: unknown): ClockEntry[] | null {
  if (!Array.isArray(raw)) return null;
  return (raw as Array<Record<string, unknown>>)
    .map((entry) => ({
      id: String(entry.id),
      name: String(entry.name ?? ""),
      active: entry.active === true,
      time: String(entry.time ?? "").slice(0, 5),
      modes: Array.isArray(entry.modes) ? entry.modes.map(Number) : null,
      daily: typeof entry.daily === "boolean" ? entry.daily : null,
    }))
    .sort((a, b) => a.time.localeCompare(b.time));
}

export function clockView(stateObj: HassEntityState): ClockView {
  const a = stateObj.attributes;
  const snoozing = date(a.snooze_until);
  const ringing = a.ringing === true;
  const next = isAvailable(stateObj) ? date(stateObj.state) : null;
  const phase = snoozing ? "snoozing" : ringing ? "ringing" : next ? "waiting" : "none";
  const durations: ClockView["durations"] = {};
  for (const name of ["snooze_duration", "ring_duration", "prepare_duration"] as const) {
    const value = number(a[name]);
    if (value !== null) durations[name] = value;
  }
  return {
    enabled: a.enabled !== false,
    phase,
    until: snoozing ?? (ringing ? date(a.ringing_until) : null),
    next,
    entry: text(phase === "waiting" ? a.next_entry : a.current_entry),
    entries: parseEntries(a.entries),
    durations,
    sound: text(a.wake_sound),
    sounds: Array.isArray(a.wake_sounds) ? a.wake_sounds.map(String) : [],
    volume: number(a.wake_volume),
    rising: typeof a.wake_volume_rising === "boolean" ? a.wake_volume_rising : null,
  };
}

export const isWeekday = (mode: number): boolean => mode >= 3 && mode <= 9;

export type DaysText = "daily" | "workdays" | "weekend" | null;

/** The days that have a word of their own; null when they must be listed. */
export function daysText(modes: number[]): DaysText {
  const days = [...new Set(modes)].sort((a, b) => a - b).join();
  return days === "3,4,5,6,7,8,9" ? "daily" : days === "3,4,5,6,7" ? "workdays" : days === "8,9" ? "weekend" : null;
}

/**
 * The names of the operating modes, which the alarm clock does not have but
 * every schedule does. A name that two Miniservers give differently is left out.
 */
export function modeNames(hass: HomeAssistant): Map<number, string> {
  const names = new Map<number, string>();
  const unclear = new Set<number>();
  for (const stateObj of Object.values(hass.states)) {
    const schedule = stateObj.attributes.schedule as Record<string, unknown> | undefined;
    if (!schedule || hass.entities[stateObj.entity_id]?.platform !== "loxone") continue;
    for (const list of [schedule.modes, schedule.other_modes]) {
      if (!Array.isArray(list)) continue;
      for (const { id, name } of list as Array<{ id?: unknown; name?: unknown }>) {
        if (typeof id !== "number" || typeof name !== "string" || !name || isWeekday(id)) continue;
        if (names.has(id) && names.get(id) !== name) unclear.add(id);
        names.set(id, name);
      }
    }
  }
  for (const id of unclear) names.delete(id);
  return names;
}

/** The operating modes that go before the weekdays (0 to 2), as far as their names are known, and what the alarm has. */
export function specialModes(names: Map<number, string>, entry: ClockEntry): number[] {
  const known = [0, 1, 2].filter((mode) => names.has(mode));
  return [...new Set([...known, ...(entry.modes ?? []).filter((mode) => !isWeekday(mode))])].sort((a, b) => a - b);
}

// --- Actions -----------------------------------------------------------------------

const call = (id: string, service: string, data: Record<string, unknown> = {}): ServiceCall => ({
  domain: "loxone",
  service: `alarm_clock_${service}`,
  data: { entity_id: id, ...data },
});

export const snoozeCall = (id: string): ServiceCall => call(id, "snooze");
export const dismissCall = (id: string): ServiceCall => call(id, "dismiss");

/** Only what differs; null when nothing does. */
export function entryCall(id: string, before: ClockEntry, after: ClockEntry): ServiceCall | null {
  const changes: Record<string, unknown> = {};
  if (after.active !== before.active) changes.active = after.active;
  if (after.time !== before.time) changes.time = `${after.time}:00`;
  if (after.name.trim() !== before.name) changes.name = after.name.trim();
  if (after.modes && [...after.modes].sort().join() !== [...(before.modes ?? [])].sort().join()) {
    changes.modes = [...after.modes].sort((a, b) => a - b);
  }
  if (after.daily !== null && after.daily !== before.daily) changes.daily = after.daily;
  return Object.keys(changes).length ? call(id, "set_entry", { entry: before.id, ...changes }) : null;
}

/** What is missing before an alarm can be stored. */
export function entryProblem(entry: ClockEntry): "ak_no_time" | "ak_no_name" | "ak_slash" | "ak_no_day" | null {
  if (!/^\d\d:\d\d$/.test(entry.time)) return "ak_no_time";
  if (!entry.name.trim()) return "ak_no_name";
  // Loxone's command uses it between the values.
  if (entry.name.includes("/")) return "ak_slash";
  return entry.modes && !entry.modes.length ? "ak_no_day" : null;
}

/** The limits of PyLoxone, and steps that suit the value. */
const DURATIONS: Record<ClockDuration, { min: number; max: number; step: number }> = {
  snooze_duration: { min: 60, max: 1800, step: 60 },
  ring_duration: { min: 60, max: 3600, step: 60 },
  prepare_duration: { min: 0, max: 7200, step: 300 },
};

export function stepDuration(name: ClockDuration, seconds: number, direction: 1 | -1): number {
  const { min, max, step } = DURATIONS[name];
  const next = direction > 0 ? Math.floor(seconds / step + 1) * step : Math.ceil(seconds / step - 1) * step;
  return Math.min(Math.max(max, seconds), Math.max(Math.min(min, seconds), next));
}

export const durationCall = (id: string, name: ClockDuration, seconds: number): ServiceCall =>
  call(id, "set_options", { [name]: { seconds } });

/** In fives from 5 to 100, as in the Loxone app. */
export const stepVolume = (volume: number, direction: 1 | -1): number =>
  Math.min(100, Math.max(5, direction > 0 ? Math.floor(volume / 5 + 1) * 5 : Math.ceil(volume / 5 - 1) * 5));

export const optionCall = (id: string, options: { wake_sound?: string; wake_volume?: number; wake_volume_rising?: boolean }): ServiceCall =>
  call(id, "set_options", options);
