/**
 * The room controller's heating and cooling schedule, as PyLoxone reports it in
 * the climate entity's `schedule` attribute. Loxone keeps one plan for each
 * operating mode: the weekdays, and modes such as a holiday that go before them.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { RunningMode } from "./model";

export const DAY_MINUTES = 24 * 60;

/** What a part of the day asks for. A mode this card does not know is null. */
export interface Period {
  mode: RunningMode | null;
  /** Only a fixed setpoint has its own temperature. */
  temperature: number | null;
}

/** Minutes since midnight; `to` is 1440 at the end of the day. */
export interface Span extends Period {
  from: number;
  to: number;
}

export interface Schedule {
  /** The operating mode that applies now. */
  active: number | null;
  /** By priority, with the names from Loxone. */
  modes: Array<{ id: number; name: string }>;
  /** Outside the entries. */
  fallback: Period;
  entries: Array<Span & { day: number }>;
}

/** Loxone's operating modes for Monday (3) to Sunday (9). */
const MONDAY = 3;
const SUNDAY = 9;
export const isWeekday = (day: number): boolean => day >= MONDAY && day <= SUNDAY;

const MODES: readonly unknown[] = ["comfort", "eco", "building_protection", "fixed"];
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

function period(raw: unknown): Period {
  const { temperature_mode: mode, temperature } = record(raw);
  return { mode: MODES.includes(mode) ? (mode as RunningMode) : null, temperature: finite(temperature) ? temperature : null };
}

/** Null when PyLoxone does not report a schedule. */
export function readSchedule(attributes: Record<string, unknown>): Schedule | null {
  const raw = record(attributes.schedule);
  if (!Array.isArray(raw.entries)) return null;
  return {
    active: finite(raw.active_mode) ? raw.active_mode : null,
    modes: (Array.isArray(raw.modes) ? raw.modes : []).flatMap((item) => {
      const { id, name } = record(item);
      return finite(id) ? [{ id, name: String(name ?? id) }] : [];
    }),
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
  const add = (from: number, to: number, { mode, temperature }: Period) => {
    if (to <= from) return;
    const last = spans[spans.length - 1];
    if (last && last.mode === mode && last.temperature === temperature) last.to = to;
    else spans.push({ from, to, mode, temperature });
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

/**
 * The operating modes worth showing: Monday to Sunday, then the others by
 * priority. A holiday or another special mode that applies now goes first. One without entries is left out, unless it applies now or is a
 * weekday among others that have some.
 */
export function scheduleDays(schedule: Schedule): number[] {
  const used = new Set(schedule.entries.map((e) => e.day));
  const weekdays = [...used].some(isWeekday);
  const known = [...new Set([...schedule.modes.map((m) => m.id), ...used, ...(schedule.active === null ? [] : [schedule.active])])];
  const shown = known.filter((day) => used.has(day) || day === schedule.active || (weekdays && isWeekday(day)));
  const now = (day: number) => day === schedule.active;
  const others = shown.filter((day) => !isWeekday(day));
  return [...others.filter(now), ...shown.filter(isWeekday).sort((a, b) => a - b), ...others.filter((day) => !now(day))];
}

/** What is left of today's plan from `minute` on. */
export function restOfDay(schedule: Schedule, minute: number): Span[] {
  if (schedule.active === null) return [];
  return daySpans(schedule, schedule.active)
    .filter((span) => span.to > minute)
    .map((span) => ({ ...span, from: Math.max(span.from, minute) }));
}
