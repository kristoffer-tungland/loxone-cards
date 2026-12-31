/**
 * Changes to the room controller's schedule. PyLoxone's `set_schedule` replaces
 * all periods of the operating modes it is given, so a change is the new list
 * for each of those.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { HomeAssistant } from "../types";
import { DAY_MINUTES, isWeekday, scheduleDays, weekdayOf, type Entry, type Period, type Schedule, type Span } from "./schedule";
import type { TemperatureRow } from "./temperatures";

/** A period in the form; it can apply to several operating modes. */
export interface EntryDraft extends Span {
  mode: NonNullable<Period["mode"]>;
  days: number[];
}

/** What the form opens with. */
export interface EntryEdit {
  draft: EntryDraft;
  /** The period that is changed; null for a new one. */
  original: Entry | null;
}

/** The data of `set_schedule`. */
export interface DayData {
  mode: number;
  entries: Array<Record<string, unknown>>;
}

/** Newer PyLoxone versions can change the schedule. */
export function supportsScheduleEdit(hass: HomeAssistant, entityId: string): boolean {
  const platform = hass.entities[entityId]?.platform;
  return Boolean(hass.services?.loxone?.set_schedule) && (!platform || platform === "loxone");
}

/** And the priority of the operating modes. */
export function supportsScheduleModes(hass: HomeAssistant, entityId: string): boolean {
  return supportsScheduleEdit(hass, entityId) && Boolean(hass.services?.loxone?.set_schedule_modes);
}

/** The list with one operating mode at another place. */
export function moveMode(modes: number[], id: number, to: number): number[] {
  const rest = modes.filter((mode) => mode !== id);
  const at = Math.min(Math.max(to, 0), rest.length);
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** The operating modes that can be changed: not with a period this card does not know, as it could not be sent back. */
export function editableDays(schedule: Schedule): number[] {
  const days = scheduleDays(schedule).filter((day) => !schedule.entries.some((e) => e.day === day && e.mode === null));
  return [...days.filter(isWeekday).sort((a, b) => a - b), ...days.filter((day) => !isWeekday(day))];
}

/** Whether a room heats and cools, by its comfort temperatures. */
export function roomUses(rows: TemperatureRow[]): { heating: boolean; cooling: boolean } {
  const cooling = rows.some((row) => row.key === "comfort_cooling");
  return { heating: !cooling || rows.some((row) => row.key === "comfort_heating"), cooling };
}

/** A part of a day without a period. */
export interface Gap {
  day: number;
  from: number;
  to: number;
}

/** A new period: in a gap that was tapped, or two hours from the next whole hour. */
export function newEntry(
  schedule: Schedule,
  now: Date,
  gap?: Gap,
  period: Period & Pick<EntryDraft, "mode"> = { mode: "comfort", temperature: null },
): EntryEdit {
  const start = Math.min(now.getHours() + 1, 22) * 60;
  const today = weekdayOf(now);
  const days = editableDays(schedule);
  const day = gap?.day ?? days.find((d) => d === today) ?? days[0];
  const { from, to } = gap ?? { from: start, to: start + 120 };
  return { original: null, draft: { days: day === undefined ? [] : [day], from, to, ...period } };
}

export function editEntry(entry: Entry): EntryEdit {
  const { day, ...span } = entry;
  return { original: entry, draft: { ...span, mode: span.mode ?? "comfort", days: [day] } };
}

const samePeriod = (a: Period, b: Period): boolean =>
  a.mode === b.mode &&
  a.temperature === b.temperature &&
  a.value === b.value &&
  Boolean(a.heating) === Boolean(b.heating) &&
  Boolean(a.cooling) === Boolean(b.cooling) &&
  Boolean(a.presence) === Boolean(b.presence);

const same = (a: Span, b: Span): boolean => a.from === b.from && a.to === b.to && samePeriod(a, b);

/**
 * The periods of a day without the one that is changed. On the days that are
 * added to its own, the change takes the place of the same period there. A
 * period that moves to another day replaces none: it goes over what is there.
 */
function others(schedule: Schedule, day: number, original: Entry | null, days = [day]): Span[] {
  const replaces = original && (day === original.day || days.includes(original.day));
  return schedule.entries.filter((e) => e.day === day && !(replaces && same(e, original)));
}

/** The change runs over other periods, which then get shorter or go. */
export function overlaps(schedule: Schedule, { draft, original }: EntryEdit): boolean {
  return draft.days.some((day) => others(schedule, day, original, draft.days).some((e) => e.from < draft.to && e.to > draft.from));
}

function data({ from, to, mode, temperature, value, heating, cooling, presence }: Span): Record<string, unknown> {
  return {
    from,
    to,
    ...(mode === "output" ? (value === undefined ? {} : { value }) : { temperature_mode: mode }),
    ...(mode === "fixed" ? { temperature, heating: heating === true, cooling: cooling === true } : {}),
    ...(presence ? { need_activate: true } : {}),
  };
}

const day = (mode: number, spans: Span[]): DayData => ({ mode, entries: [...spans].sort((a, b) => a.from - b.from).map(data) });

/** No two at once, as Loxone's own calendar: the one that starts first goes on. */
function apart(spans: Span[]): Span[] {
  let at = 0;
  return [...spans]
    .sort((a, b) => a.from - b.from)
    .flatMap((span) => {
      const from = Math.max(at, span.from);
      at = Math.max(at, span.to);
      return from < span.to ? [{ ...span, from }] : [];
    });
}

/** What to send to store the form. */
export function saveEntry(schedule: Schedule, { draft, original }: EntryEdit): DayData[] {
  const moved = original && !draft.days.includes(original.day) ? [original.day] : [];
  return [
    ...moved.map((mode) => day(mode, apart(others(schedule, mode, original)))),
    ...draft.days.map((mode) => {
      const rest = apart(others(schedule, mode, original, draft.days)).flatMap((e) =>
        [
          { ...e, to: Math.min(e.to, draft.from) },
          { ...e, from: Math.max(e.from, draft.to) },
        ].filter((part) => part.from < part.to),
      );
      return day(mode, [...rest, draft]);
    }),
  ];
}

/** What to send to remove a period; from its own day only. */
export function deleteEntry(schedule: Schedule, original: Entry): DayData[] {
  return [day(original.day, apart(others(schedule, original.day, original)))];
}

/** The minutes of a time field; null while it is empty. Midnight is the end of the day for an end. */
export function parseClock(value: string, end: boolean): number | null {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return end && minutes === 0 ? DAY_MINUTES : minutes;
}

/** What is dragged: the whole period, or one of its ends. */
export type DragPart = "move" | "from" | "to";

/** A drag goes in steps of this many minutes, which is also the shortest period it leaves. */
const STEP = 15;

/** The period with its start (or its end) dragged to `minutes`, within the day. */
export function dragTo(draft: EntryDraft, part: DragPart, minutes: number, day: number): EntryDraft {
  const at = Math.round(minutes / STEP) * STEP;
  if (part === "from") return { ...draft, from: Math.max(0, Math.min(at, draft.to - STEP)) };
  if (part === "to") return { ...draft, to: Math.min(DAY_MINUTES, Math.max(at, draft.from + STEP)) };
  const length = draft.to - draft.from;
  const from = Math.max(0, Math.min(at, DAY_MINUTES - length));
  return { ...draft, from, to: from + length, days: [day] };
}
