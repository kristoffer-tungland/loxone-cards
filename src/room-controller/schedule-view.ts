/**
 * The schedule page of the room controller: one bar from 00 to 24 for each
 * operating mode, today's marked. A tap lists the times. Read only.
 */

import { LitElement, css, html, nothing } from "lit";

import { formatNumber, formatWeekday, localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { RunningMode } from "./model";
import { DAY_MINUTES, daySpans, isWeekday, scheduleDays, type Period, type Schedule, type Span } from "./schedule";

export const SCHEDULE_TAG = "loxone-room-schedule";

const LABELS: Record<RunningMode, StringKey> = {
  comfort: "rm_comfort",
  eco: "rm_eco",
  building_protection: "rm_protection",
  fixed: "rm_fixed_short",
};

const COLORS: Record<RunningMode, string> = {
  comfort: "var(--lx-green)",
  eco: "var(--lx-eco)",
  building_protection: "var(--lx-protect)",
  fixed: "var(--lx-fixed)",
};

export const periodColor = ({ mode }: Period): string => (mode ? COLORS[mode] : "var(--lx-other)");

/** "Comfort", or "Fixed 22.5°". */
export function periodLabel(hass: HomeAssistant | undefined, { mode, temperature }: Period): string {
  const label = mode ? localize(hass, LABELS[mode]) : "–";
  return temperature === null ? label : `${label} ${formatNumber(hass, temperature, Number.isInteger(temperature) ? 0 : 1)}°`;
}

/** 06:30, and 24:00 for the end of the day. */
export const clock = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const left = (minutes: number) => (minutes / DAY_MINUTES) * 100;

export class LoxoneRoomSchedule extends LitElement {
  static properties = {
    hass: { attribute: false },
    schedule: { attribute: false },
    _open: { state: true },
  };

  hass?: HomeAssistant;
  schedule?: Schedule;
  /** The day whose times are listed; today's until another is chosen. */
  private _open?: number | null;

  private _name(day: number): string {
    if (isWeekday(day)) return formatWeekday(this.hass, day - 3);
    return this.schedule!.modes.find((mode) => mode.id === day)?.name ?? String(day);
  }

  protected render() {
    const { schedule } = this;
    if (!schedule) return nothing;
    const days = scheduleDays(schedule);
    if (!days.length) return html`<div class="hint">${localize(this.hass, "rs_empty")}</div>`;
    const open = this._open === undefined ? schedule.active : this._open;
    return html`${days.map((day) => this._renderDay(day, daySpans(schedule, day), day === schedule.active, day === open))}
      <div class="hint">${localize(this.hass, "rs_hint")}</div>`;
  }

  private _renderDay(day: number, spans: Span[], active: boolean, open: boolean) {
    const now = new Date();
    return html`<div class="day ${active ? "active" : ""}">
      <button aria-expanded=${open ? "true" : "false"} @click=${() => (this._open = open ? null : day)}>
        <span class="head">
          <span class="name">${this._name(day)}</span>
          ${active ? html`<span class="current">${localize(this.hass, "rm_current")}</span>` : nothing}
          <ha-icon icon=${open ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon>
        </span>
        <span class="bar">
          ${spans.map(
            (span) => html`<span
              class="span"
              style=${`left: ${left(span.from)}%; width: ${left(span.to - span.from)}%; background: ${periodColor(span)}`}
            ></span>`,
          )}
          ${active ? html`<span class="now" style=${`left: ${left(now.getHours() * 60 + now.getMinutes())}%`}></span>` : nothing}
        </span>
        <span class="axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></span>
      </button>
      ${open
        ? html`<ul>
            ${spans.map(
              (span) => html`<li>
                <span class="dot" style=${`background: ${periodColor(span)}`}></span>
                <span class="times">${clock(span.from)}–${clock(span.to)}</span>
                <span>${periodLabel(this.hass, span)}</span>
              </li>`,
            )}
          </ul>`
        : nothing}
    </div>`;
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 14px;
      font-weight: 400;
      text-align: start;
      color: var(--primary-text-color);
    }
    .day {
      border-radius: 10px;
      background: var(--lx-surface);
    }
    button {
      all: unset;
      box-sizing: border-box;
      display: block;
      width: 100%;
      padding: 9px 12px;
      border-radius: 10px;
      cursor: pointer;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .head {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 24px;
      --mdc-icon-size: 20px;
    }
    .name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .name::first-letter {
      text-transform: uppercase;
    }
    .active .name {
      font-weight: 700;
    }
    .current {
      padding: 4px 8px;
      border-radius: 7px;
      background: color-mix(in srgb, var(--lx-green) 26%, transparent);
      color: color-mix(in srgb, var(--lx-green) 75%, var(--primary-text-color));
      font-size: 0.75em;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.02em;
    }
    ha-icon {
      flex: none;
      color: var(--secondary-text-color);
    }
    .bar {
      position: relative;
      display: block;
      height: 10px;
      margin-top: 8px;
    }
    .span {
      position: absolute;
      top: 0;
      bottom: 0;
      border-radius: 3px;
      box-shadow: inset -1px 0 0 var(--lx-surface);
    }
    .now {
      position: absolute;
      top: -4px;
      bottom: -4px;
      width: 2px;
      margin-left: -1px;
      background: var(--primary-text-color);
    }
    .axis {
      display: flex;
      justify-content: space-between;
      margin-top: 4px;
      font-size: 0.75em;
      color: var(--secondary-text-color);
      font-variant-numeric: tabular-nums;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 0;
      padding: 2px 12px 12px;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;
    }
    .times {
      min-width: 92px;
      font-variant-numeric: tabular-nums;
    }
    .hint {
      padding: 4px 4px 2px;
      font-size: 0.85em;
      color: var(--secondary-text-color);
    }
  `;
}

if (!customElements.get(SCHEDULE_TAG)) customElements.define(SCHEDULE_TAG, LoxoneRoomSchedule);
