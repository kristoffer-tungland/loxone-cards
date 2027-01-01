/**
 * View model for a Loxone schedule block (`Daytimer`), which PyLoxone reports
 * as a sensor: its output, what applies today, a running timer, and the
 * commands the block takes. Its periods have the shape of the room
 * controller's, with the mode "output".
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { domainOf, isAvailable, type ServiceCall } from "../control/model";
import type { StringKey } from "../localize";
import { DAY_MINUTES, finite, isWeekday, operatingModes, record, type Entry, type Period, type Schedule } from "../room-controller/schedule";
import type { HassEntityState, HomeAssistant } from "../types";

/** Half a padlock on the narrowest day bar, with some air. */
const LOCK_MINUTES = 80;

export const isScheduleBlock = (hass: HomeAssistant, { entity_id: id, attributes: a }: HassEntityState): boolean =>
  domainOf(id) === "sensor" && hass.entities[id]?.platform === "loxone" && a.device_type === "Daytimer";

/** Null when PyLoxone does not report the periods. */
export function readBlockSchedule(attributes: Record<string, unknown>): Schedule | null {
  const raw = record(attributes.schedule);
  if (!Array.isArray(raw.entries)) return null;
  const output = (item: unknown): Period => {
    const { value, need_activate } = record(item);
    return { mode: "output", temperature: null, ...(finite(value) ? { value } : {}), ...(need_activate === true ? { presence: true } : {}) };
  };
  const modes = operatingModes(raw.modes);
  return {
    // While a timer runs, and for a moment after it, Loxone reports a mode that does not apply.
    active: attributes.override_active !== true && modes.some((mode) => mode.id === raw.active_mode) ? (raw.active_mode as number) : null,
    modes,
    others: operatingModes(raw.other_modes),
    fallback: output(raw.default),
    entries: raw.entries.flatMap((item) => {
      const { mode: day, from, to } = record(item);
      return finite(day) && finite(from) && finite(to) && to > from ? [{ day, from, to, ...output(item) }] : [];
    }),
  };
}

export interface BlockView {
  available: boolean;
  analog: boolean;
  /** The output of a digital block; an analog one is on while it differs from its default. */
  on: boolean;
  value: number | null;
  schedule: Schedule | null;
  /** The periods of the operating mode that applies now, by time. */
  today: Entry[];
  current: Entry | null;
  next: Entry | null;
  /** A timer runs, until then when Loxone tells. */
  timer: boolean;
  timerEnd: Date | null;
  /** The current period waits to be activated. */
  needsActivation: boolean;
  reset: boolean;
  /** What the output is called in Loxone while on and off; empty for an analog block. */
  names: { on?: string; off?: string };
  canTimer: boolean;
  canActivate: boolean;
  canEdit: boolean;
  canSetModes: boolean;
}

export function blockView(hass: HomeAssistant, stateObj: HassEntityState, now = new Date()): BlockView {
  const { state, attributes: a } = stateObj;
  const available = isAvailable(stateObj);
  const analog = a.analog === true;
  const number = Number.parseFloat(state);
  const value = analog && available && Number.isFinite(number) ? number : null;
  const schedule = readBlockSchedule(a);
  const minute = now.getHours() * 60 + now.getMinutes();
  const today = schedule ? schedule.entries.filter((e) => e.day === schedule.active).sort((x, y) => x.from - y.from) : [];
  const end = typeof a.override_until === "string" ? Date.parse(a.override_until) : NaN;
  const name = (value: unknown) => (typeof value === "string" && value.trim()) || undefined;
  const can = (service: string) => available && isScheduleBlock(hass, stateObj) && Boolean(hass.services?.loxone?.[service]);
  const canEdit = can("daytimer_set_schedule") && schedule !== null;
  return {
    available,
    analog,
    on: analog ? value !== null && value !== (schedule?.fallback.value ?? 0) : state === "on",
    value,
    schedule,
    today,
    current: today.find((e) => e.from <= minute && e.to > minute) ?? null,
    next: today.find((e) => e.from > minute) ?? null,
    timer: available && a.override_active === true,
    // The Miniserver ends it some seconds early: 02:19:58 for 02:20.
    timerEnd: Number.isFinite(end) ? new Date(Math.round(end / 60_000) * 60_000) : null,
    needsActivation: available && a.needs_activation === true,
    reset: available && a.reset_active === true,
    names: analog ? {} : { on: name(a.text_on), off: name(a.text_off) },
    canTimer: can("daytimer_start_override") && can("daytimer_stop_override"),
    canActivate: can("daytimer_activate"),
    canEdit,
    // PyLoxone has no action for it; the command is Loxone's own.
    canSetModes: canEdit && can("event_websocket_command") && schedule.modes.length > 0,
  };
}

/** What the block does now. The times are minutes of the day, or a date for the end of a timer. */
export type BlockStatus =
  | { key: Extract<StringKey, "sc_on" | "sc_off" | "sc_needs" | "sc_reset"> | "value" }
  | { key: "sc_on_since"; from: number; to: number }
  | { key: "sc_on_until" | "sc_off_until" | "sc_value_until"; until: number | Date };

/** Null while the state is not known. */
export function blockStatus(view: BlockView): BlockStatus | null {
  if (!view.available) return null;
  const { analog, on, current, next } = view;
  if (view.timer) {
    if (view.timerEnd) return { key: analog ? "sc_value_until" : on ? "sc_on_until" : "sc_off_until", until: view.timerEnd };
    return { key: analog ? "value" : on ? "sc_on" : "sc_off" };
  }
  if (view.reset) return { key: "sc_reset" };
  // After a change to the schedule Loxone may ask again while the output stays on.
  if (view.needsActivation) return { key: !on ? "sc_needs" : analog ? "value" : "sc_on" };
  const until = current?.to ?? next?.from;
  if (analog) return until === undefined ? { key: "value" } : { key: "sc_value_until", until };
  if (on) return current ? { key: "sc_on_since", from: current.from, to: current.to } : { key: "sc_on" };
  return next && !current ? { key: "sc_off_until", until: next.from } : { key: "sc_off" };
}

/** A status in our own words for on and off, in those of the block: the key without them, and the word. */
export const IN_OWN_WORDS = {
  sc_on: [null, "on"],
  sc_off: [null, "off"],
  sc_on_since: ["sc_value_since", "on"],
  sc_on_until: ["sc_value_until", "on"],
  sc_off_until: ["sc_value_until", "off"],
} as const satisfies Partial<Record<StringKey, [StringKey | null, "on" | "off"]>>;

/** Where the padlock of a period stands on the day, in minutes: its middle, or beside the line for now. */
export function lockAt({ from, to }: Pick<Entry, "from" | "to">, now: number): number {
  const middle = (from + to) / 2;
  if (Math.abs(middle - now) >= LOCK_MINUTES) return middle;
  const after = middle >= now ? now + LOCK_MINUTES <= DAY_MINUTES : now < LOCK_MINUTES;
  return now + (after ? LOCK_MINUTES : -LOCK_MINUTES);
}

/** For a tile or a row, which has no room for both times. */
export function shortStatus(status: BlockStatus | null): BlockStatus | null {
  if (status?.key !== "sc_on_since") return status;
  return status.to === DAY_MINUTES ? { key: "sc_on" } : { key: "sc_on_until", until: status.to };
}

const action = (service: string, id: string, data: Record<string, unknown> = {}): ServiceCall => ({
  domain: "loxone",
  service,
  data: { entity_id: id, ...data },
});

export const activateCall = (id: string): ServiceCall => action("daytimer_activate", id);
export const stopTimerCall = (id: string): ServiceCall => action("daytimer_stop_override", id);

/** Null when `end` has passed. */
export function startTimerCall(id: string, value: number, end: Date, now = new Date()): ServiceCall | null {
  const seconds = Math.round((end.getTime() - now.getTime()) / 1000);
  return seconds > 0 ? action("daytimer_start_override", id, { value, duration: { seconds } }) : null;
}

/** The operating modes by priority, the weekdays always last. */
export const withWeekdays = (modes: number[]): number[] => [...modes, 3, 4, 5, 6, 7, 8, 9];

export const modesCall = (id: string, modes: number[]): ServiceCall => ({
  domain: "loxone",
  service: "event_websocket_command",
  data: { device: id, value: `modeslist/${withWeekdays(modes).join(",")}` },
});

/** Those a schedule uses beside the weekdays, by priority. */
export const specialModes = (schedule: Schedule): number[] => schedule.modes.map((mode) => mode.id).filter((id) => !isWeekday(id));
