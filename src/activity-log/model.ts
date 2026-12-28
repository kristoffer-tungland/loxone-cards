/**
 * The activity log the Miniserver keeps for a control: what changed, when and
 * by whom, as PyLoxone's `loxone.get_control_history` returns it.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import type { HomeAssistant } from "../types";

export interface LogEntry {
  time: Date;
  /** In the Miniserver's language, as are the rest. */
  what: string;
  /** Who or what caused it: a user, a schedule, another block. */
  trigger: string;
  /** What it led to. */
  impacts: string[];
}

export interface LogDay {
  date: Date;
  entries: LogEntry[];
}

/** The entity is a Loxone control, and PyLoxone (0.15.0) can fetch its log. */
export function hasActivityLog(hass: HomeAssistant | undefined, entityId: string | undefined): entityId is string {
  return (
    !!entityId && hass?.entities[entityId]?.platform === "loxone" && !!hass.services?.loxone?.get_control_history
  );
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** The answer of the action, newest first; what cannot be read is left out. */
export function parseLog(result: unknown): LogEntry[] {
  const raw = (result as { response?: { entries?: unknown } } | undefined)?.response?.entries;
  if (!Array.isArray(raw)) return [];
  const entries: LogEntry[] = [];
  // The Miniserver sends the oldest first. Reversed before the (stable) sort,
  // entries of the same second keep the newest first too.
  for (const item of [...raw].reverse() as Array<Record<string, unknown> | null>) {
    const seconds = Number(item?.ts);
    if (!item || !Number.isFinite(seconds) || seconds <= 0) continue;
    const impacts = Array.isArray(item.impacts) ? item.impacts.map(text).filter(Boolean) : [];
    const entry = { time: new Date(seconds * 1000), what: text(item.what), trigger: text(item.trigger), impacts };
    if (entry.what || entry.trigger || impacts.length) entries.push(entry);
  }
  return entries.sort((a, b) => b.time.getTime() - a.time.getTime());
}

/** Under a heading per day. */
export function groupByDay(entries: LogEntry[]): LogDay[] {
  const days: LogDay[] = [];
  for (const entry of entries) {
    const last = days[days.length - 1];
    if (last?.date.toDateString() === entry.time.toDateString()) last.entries.push(entry);
    else days.push({ date: entry.time, entries: [entry] });
  }
  return days;
}
