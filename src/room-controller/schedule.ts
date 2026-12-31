/**
 * The room controller's heating and cooling schedule, as PyLoxone reports it in
 * the climate entity's `schedule` attribute. Loxone keeps one plan for each
 * operating mode: the weekdays, and modes such as a holiday that go before them.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { RunningMode } from "./model";
import { modeRange, type TemperatureRow } from "./temperatures";

export const DAY_MINUTES = 24 * 60;

/** What a part of the day asks for. A mode this card does not know is null. */
export interface Period {
  /** "output" is a period of a schedule block, which is on or has a `value`. */
  mode: RunningMode | "output" | null;
  /** The output of an analog schedule block. */
  value?: number;
  /** Only a fixed setpoint has its own temperature. */
  temperature: number | null;
  heating?: boolean;
  cooling?: boolean;
  /** Only applies once presence is detected. */
  presence?: boolean;
}

/** Minutes since midnight; `to` is 1440 at the end of the day. */
export interface Span extends Period {
  from: number;
  to: number;
}

export interface OperatingMode {
  id: number;
  name: string;
}

/** A period as it is stored, for one operating mode. */
export type Entry = Span & { day: number };

export interface Schedule {
  /** The operating mode that applies now. */
  active: number | null;
  /** By priority, with the names from Loxone. */
  modes: OperatingMode[];
  /** Those of the Miniserver that this room does not use yet. */
  others: OperatingMode[];
  /** Outside the entries. */
  fallback: Period;
  entries: Entry[];
}

/** Loxone's operating modes for Monday (3) to Sunday (9). */
const MONDAY = 3;
const SUNDAY = 9;
/** Loxone's number for the weekday of a date. */
export const weekdayOf = (date: Date): number => MONDAY + ((date.getDay() + 6) % 7);

export const isWeekday = (day: number): boolean => day >= MONDAY && day <= SUNDAY;

const MODES: readonly unknown[] = ["comfort", "eco", "building_protection", "fixed"];
export const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
export const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

function period(raw: unknown): Period {
  const { temperature_mode: mode, temperature, heating, cooling, need_activate } = record(raw);
  return {
    mode: MODES.includes(mode) ? (mode as RunningMode) : null,
    temperature: finite(temperature) ? temperature : null,
    ...(mode === "fixed" ? { heating: heating === true, cooling: cooling === true } : {}),
    ...(need_activate === true ? { presence: true } : {}),
  };
}

export const operatingModes = (raw: unknown): OperatingMode[] =>
  (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const { id, name } = record(item);
    return finite(id) ? [{ id, name: String(name ?? id) }] : [];
  });

/** Null when PyLoxone does not report a schedule. */
export function readSchedule(attributes: Record<string, unknown>): Schedule | null {
  const raw = record(attributes.schedule);
  if (!Array.isArray(raw.entries)) return null;
  return {
    active: finite(raw.active_mode) ? raw.active_mode : null,
    modes: operatingModes(raw.modes),
    others: operatingModes(raw.other_modes),
    fallback: period(raw.default),
    entries: raw.entries.flatMap((item) => {
      const { mode: day, from, to } = record(item);
      return finite(day) && finite(from) && finite(to) && to > from ? [{ day, from, to, ...period(item) }] : [];
    }),
  };
}

/** The whole day of an operating mode, 00 to 24, without gaps. */
export function daySpans(schedule: Schedule, day: number): Span[] {
  const spans: Span[] = [];
  const add = (from: number, to: number, { mode, temperature, heating, cooling, presence }: Period) => {
    if (to <= from) return;
    const last = spans[spans.length - 1];
    if (last && last.mode === mode && last.temperature === temperature && last.heating === heating && last.cooling === cooling && last.presence === presence) last.to = to;
    else spans.push({ from, to, mode, temperature, ...(mode === "fixed" ? { heating, cooling } : {}), ...(presence ? { presence } : {}) });
  };
  let at = 0;
  for (const entry of schedule.entries.filter((e) => e.day === day).sort((a, b) => a.from - b.from)) {
    add(at, entry.from, schedule.fallback);
    add(Math.max(at, entry.from), entry.to, entry);
    at = Math.max(at, entry.to);
  }
  add(at, DAY_MINUTES, schedule.fallback);
  return spans;
}

/** The same day with every stored period by itself, and `entry` null in the gaps. */
export function dayEntries(schedule: Schedule, day: number): Array<Span & { entry: Entry | null }> {
  const spans: Array<Span & { entry: Entry | null }> = [];
  let at = 0;
  const gap = (to: number) => {
    if (to > at) spans.push({ ...schedule.fallback, from: at, to, entry: null });
  };
  for (const entry of schedule.entries.filter((e) => e.day === day).sort((a, b) => a.from - b.from)) {
    gap(entry.from);
    const from = Math.max(at, entry.from);
    if (entry.to > from) spans.push({ ...entry, from, entry });
    at = Math.max(at, entry.to);
  }
  gap(DAY_MINUTES);
  return spans;
}

/** All operating modes in the order of Loxone's own calendar: by priority, the weekdays last. */
export function scheduleDays(schedule: Schedule): number[] {
  const extra = [...schedule.entries.map((e) => e.day), ...(schedule.active === null ? [] : [schedule.active])];
  return [...new Set([...schedule.modes.map((m) => m.id), ...extra])];
}

/** The temperatures to show for a period: heating up to `heat`, cooling down to `cool`. */
export function periodLimits(period: Period, rows: TemperatureRow[]): { heat: number | null; cool: number | null } {
  const { mode, temperature } = period;
  if (mode === null || mode === "output") return { heat: null, cool: null };
  if (mode === "fixed") {
    // Without either it is still the temperature that was set.
    return { heat: period.heating || !period.cooling ? temperature : null, cool: period.cooling ? temperature : null };
  }
  const { min, max } = modeRange(mode, rows);
  // Every room has both protections, also one that only heats: as the app, show what it uses.
  const comfort = modeRange("comfort", rows);
  return { heat: comfort.min === null && comfort.max !== null ? null : min, cool: comfort.max === null && comfort.min !== null ? null : max };
}

/** What is left of today's plan from `minute` on. */
export function restOfDay(schedule: Schedule, minute: number): Span[] {
  if (schedule.active === null) return [];
  return daySpans(schedule, schedule.active)
    .filter((span) => span.to > minute)
    .map((span) => ({ ...span, from: Math.max(span.from, minute) }));
}
