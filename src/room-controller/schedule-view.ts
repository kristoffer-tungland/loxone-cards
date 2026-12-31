/**
 * The schedule page of the room controller, a calendar as in the Loxone app:
 * a column for each operating mode with the hours down the side, scrolled to
 * the one that applies now. A tap on a block shows its times, or opens the form
 * (`edit-entry`) where PyLoxone can change the schedule.
 */

import { LitElement, css, html, nothing, unsafeCSS } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { formatNumber, formatWeekday, localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { RunningMode } from "./model";
import { DAY_MINUTES, dayEntries, daySpans, isWeekday, periodLimits, scheduleDays, weekdayOf, type Entry, type Period, type Schedule, type Span } from "./schedule";
import { editEntry, editableDays, newEntry, type EntryEdit, type Gap } from "./schedule-edit";
import type { TemperatureRow } from "./temperatures";

export const SCHEDULE_TAG = "loxone-room-schedule";

export const MODE_LABELS: Record<RunningMode, StringKey> = {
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

export function periodColor({ mode, presence }: Period): string {
  if (mode === "output") return presence ? "var(--lx-orange)" : "var(--lx-green)";
  return mode ? COLORS[mode] : "var(--lx-other)";
}

/** "Comfort", or "Fixed 22.5°". */
export function periodLabel(hass: HomeAssistant | undefined, { mode, temperature }: Period): string {
  const label = mode && mode !== "output" ? localize(hass, MODE_LABELS[mode]) : "–";
  return temperature === null ? label : `${label} ${formatNumber(hass, temperature, Number.isInteger(temperature) ? 0 : 1)}°`;
}

/** 06:30, and 24:00 for the end of the day. */
export const clock = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** "Monday", or the name of the operating mode in Loxone. */
export function dayName(hass: HomeAssistant | undefined, schedule: Schedule, day: number): string {
  if (isWeekday(day)) return formatWeekday(hass, day - 3);
  const modes = [...schedule.modes, ...schedule.others];
  const name = modes.find((mode) => mode.id === day)?.name;
  if (name === undefined) return String(day);
  // Loxone has two modes named "Party".
  return modes.some((mode) => mode.name === name && mode.id !== day) ? `${name} (${day})` : name;
}

/** How far the calendar is scrolled. */
export interface CalendarPosition {
  left: number;
  top: number;
}

/** Pixels for an hour, as in the app. */
const HOUR = 36;
export const px = (minutes: number) => (minutes / 60) * HOUR;
/** Between the columns. */
export const GAP = 4;
/** A shorter block has no room for its temperature. */
const LABEL_MINUTES = 40;
/** A shorter one has room for one line: both temperatures beside each other. */
const LINES_MINUTES = 90;

export class LoxoneRoomSchedule extends LitElement {
  static properties = {
    hass: { attribute: false },
    schedule: { attribute: false },
    rows: { attribute: false },
    editable: { attribute: false },
    at: { attribute: false },
    _chosen: { state: true },
  };

  hass?: HomeAssistant;
  schedule?: Schedule;
  /** The stored temperatures behind comfort, eco and building protection. */
  rows: TemperatureRow[] = [];
  /** A tap opens the form. */
  editable = false;
  /** Where it was before the form; null for today. */
  at: CalendarPosition | null = null;
  /** The block that was tapped; its exact times stand below. */
  private _chosen: { day: number; from: number } | null = null;
  private _sized?: ResizeObserver;

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._sized?.disconnect();
  }

  /** Once it has a size, which it lacks until the dialog is open: to today and the time now. */
  protected firstUpdated(): void {
    const scroller = this.shadowRoot?.querySelector<HTMLElement>(".scroller");
    if (!scroller) return;
    this._sized = new ResizeObserver(() => {
      if (!scroller.clientHeight) return;
      this._sized?.disconnect();
      if (this.at) {
        scroller.scrollTo(this.at);
        return;
      }
      const now = new Date();
      scroller.scrollTop = Math.max(0, px(now.getHours() * 60 + now.getMinutes()) - scroller.clientHeight / 3);
      const names = scroller.querySelectorAll<HTMLElement>(".head .name");
      const today = names[scheduleDays(this.schedule!).indexOf(this.schedule!.active ?? weekdayOf(now))];
      const axis = scroller.querySelector<HTMLElement>(".corner")!;
      if (today) scroller.scrollLeft = today.offsetLeft - axis.offsetWidth - GAP;
    });
    this._sized.observe(scroller);
  }

  private _name(day: number): string {
    return dayName(this.hass, this.schedule!, day);
  }

  protected _text(span: Span): string {
    const text = `${clock(span.from)}–${clock(span.to)} ${periodLabel(this.hass, span)}`;
    return span.presence ? `${text}, ${localize(this.hass, "rs_presence")}` : text;
  }

  private _degrees(value: number): string {
    const rounded = Math.round(value * 10) / 10;
    return `${formatNumber(this.hass, rounded, Number.isInteger(rounded) ? 0 : 1)}°`;
  }

  /** What stands in a block with room for it. */
  protected _content(period: Span): unknown {
    const { heat, cool } = periodLimits(period, this.rows);
    return html`<span class="limits">${heat === null ? nothing : html`<span class="limit"><ha-icon icon="mdi:fire"></ha-icon>${this._degrees(heat)}</span>`}
    ${cool === null ? nothing : html`<span class="limit"><ha-icon icon="mdi:snowflake"></ha-icon>${this._degrees(cool)}</span>`}
    ${period.presence ? html`<span class="limit"><ha-icon icon="mdi:motion-sensor"></ha-icon></span>` : nothing}</span>`;
  }

  position(): CalendarPosition {
    const { scrollLeft: left = 0, scrollTop: top = 0 } = this.shadowRoot?.querySelector(".scroller") ?? {};
    return { left, top };
  }

  protected _new(gap?: Gap): EntryEdit {
    return newEntry(this.schedule!, new Date(), gap);
  }

  /** Opens the form: a period, a gap to fill, or neither for the button in the header. */
  startEdit(edit: EntryEdit = this._new()): void {
    this.dispatchEvent(new CustomEvent("edit-entry", { detail: { edit, at: this.position() } }));
  }

  protected render() {
    const { schedule } = this;
    if (!schedule) return nothing;
    const days = scheduleDays(schedule);
    if (!days.length) return html`<div class="hint">${localize(this.hass, "rs_empty")}</div>`;
    const editable = this.editable ? editableDays(schedule) : [];
    const now = new Date();
    const chosen = this._chosen;
    const span = chosen ? this._spans(chosen.day).find((s) => s.from === chosen.from) : undefined;
    return html`
      <div class="scroller" tabindex="0" role="group" aria-label=${localize(this.hass, "rc_schedule")}>
        <div class="calendar">
          <div class="head">
            <span class="corner"></span>
            ${days.map(
              (day) => html`<span class="name ${day === schedule.active ? "active" : ""}" aria-current=${day === schedule.active ? "true" : "false"} title=${this._name(day)}>${this._name(day)}</span>`,
            )}
          </div>
          <div class="body" style=${`height: ${px(DAY_MINUTES)}px`}>
            <div class="axis" aria-hidden="true">
              ${Array.from({ length: 25 }, (_, hour) => html`<span style=${`top: ${hour * HOUR}px`}>${clock(hour * 60)}</span>`)}
            </div>
            ${days.map(
              (day) => html`<div class="column">
                ${this._blocks(day, editable.includes(day))}
              </div>`,
            )}
            <span class="now" style=${`top: ${px(now.getHours() * 60 + now.getMinutes())}px`}></span>
          </div>
        </div>
      </div>
      <div class="detail" aria-live="polite">
        ${chosen && span
          ? html`<div>
              <span class="dot" style=${`background: ${periodColor(span)}`}></span>
              <span><b>${this._name(chosen.day)}</b> ${this._text(span)}</span>
            </div>`
          : nothing}
      </div>
    `;
  }

  /** The blocks of a day where nothing can be changed. */
  protected _spans(day: number): Span[] {
    return daySpans(this.schedule!, day);
  }

  protected _blocks(day: number, editable: boolean): unknown {
    const schedule = this.schedule!;
    return editable
      ? dayEntries(schedule, day).map((s) => this._renderBlock(day, s, s.entry))
      : this._spans(day).map((s) => this._renderBlock(day, s));
  }

  /** It is dragged, so its place is only marked. */
  protected _isLoose(_entry: Entry): boolean {
    return false;
  }

  /** `entry` is null for a gap, and left out where nothing can be changed. */
  protected _renderBlock(day: number, span: Span, entry?: Entry | null) {
    const edits = entry !== undefined;
    const press = () => {
      if (edits) this.startEdit(entry ? editEntry(entry) : this._new({ day, from: span.from, to: span.to }));
      else this._chosen = chosen ? null : { day, from: span.from };
    };
    const chosen = !edits && this._chosen?.day === day && this._chosen.from === span.from;
    return html`<button
      class="block ${chosen ? "chosen" : ""} ${entry && this._isLoose(entry) ? "dimmed" : ""} ${span.to - span.from < LINES_MINUTES ? "short" : ""}"
      style=${`top: ${px(span.from)}px; height: ${px(span.to - span.from)}px; background: ${periodColor(span)}`}
      data-entry=${entry ? this.schedule!.entries.indexOf(entry) : nothing}
      aria-pressed=${edits ? nothing : chosen ? "true" : "false"}
      aria-label=${`${this._name(day)} ${this._text(span)}${edits ? `, ${localize(this.hass, entry ? "rs_edit" : "rs_new")}` : ""}`}
      @click=${press}
    >
      ${span.to - span.from >= LABEL_MINUTES ? this._content(span) : nothing}
    </button>`;
  }

  static styles = [css`
    :host {
      --axis: 54px;
      --surface: var(--lx-dialog-surface, var(--ha-card-background, var(--card-background-color, #fff)));
      display: block;
      position: relative;
      height: 100%;
      font-size: 14px;
      font-weight: 400;
      text-align: start;
      color: var(--primary-text-color);
    }
    .scroller {
      height: 100%;
      overflow: auto;
      overscroll-behavior: contain;
      outline: none;
    }
    .scroller:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .calendar {
      min-width: 100%;
      width: max-content;
      padding-bottom: 16px;
    }
    .head,
    .body {
      display: flex;
      gap: ${unsafeCSS(GAP)}px;
    }
    .head {
      position: sticky;
      top: 0;
      z-index: 3;
      background: var(--surface);
    }
    .corner,
    .axis {
      position: sticky;
      left: 0;
      flex: none;
      width: var(--axis);
      background: var(--surface);
    }
    .corner {
      z-index: 1;
    }
    .axis {
      z-index: 2;
      font-size: 12px;
      color: var(--secondary-text-color);
      font-variant-numeric: tabular-nums;
    }
    .axis span {
      position: absolute;
      left: 12px;
      transform: translateY(-50%);
    }
    .axis span:first-child {
      transform: none;
    }
    .name,
    .column {
      box-sizing: border-box;
      flex: 1 0 96px;
      width: 96px;
      min-width: 0;
    }
    .name {
      padding: 10px 4px;
      overflow: hidden;
      text-align: center;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 13px;
      color: var(--secondary-text-color);
    }
    .name::first-letter {
      text-transform: uppercase;
    }
    .name.active {
      font-weight: 700;
      color: var(--primary-text-color);
    }
    .body {
      position: relative;
    }
    .column {
      position: relative;
    }
    .block {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      position: absolute;
      left: 0;
      right: 0;
      display: flex;
      flex-direction: column;
      padding: 5px 8px;
      /* Not hidden: that would keep the temperature from following. */
      overflow: clip;
      border-radius: 8px;
      border-bottom: 1px solid var(--surface);
      color: #fff;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .block:focus-visible,
    .block.chosen {
      box-shadow: inset 0 0 0 2px var(--primary-text-color);
    }
    /* Stays in view below the names while a long block scrolls by. */
    .limits {
      position: sticky;
      top: 42px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .limit {
      display: flex;
      align-items: center;
      gap: 5px;
      font-weight: 700;
      text-shadow: 0 0 2px rgba(0, 0, 0, 0.45);
      --mdc-icon-size: 16px;
    }
    .short {
      padding: 5px 4px;
    }
    .short .limits {
      flex-direction: row;
      gap: 4px;
    }
    .short .limit {
      gap: 0;
      font-size: 11.5px;
      --mdc-icon-size: 12px;
    }
    .now {
      position: absolute;
      left: 0;
      right: 0;
      z-index: 2;
      height: 2px;
      margin-top: -1px;
      background: color-mix(in srgb, var(--primary-text-color) 60%, transparent);
      pointer-events: none;
    }
    /* Over the calendar, so that it keeps its size. */
    .detail {
      position: absolute;
      left: 12px;
      right: 12px;
      bottom: 12px;
      z-index: 4;
      display: flex;
      justify-content: center;
      pointer-events: none;
    }
    .detail > div {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 16px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--primary-text-color) 12%, var(--surface));
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    }
    .detail b {
      display: inline-block;
    }
    .detail b::first-letter {
      text-transform: uppercase;
    }
    .dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;
    }
    .hint {
      padding: 16px;
      color: var(--secondary-text-color);
    }
  `, noTapZoom];
}

if (!customElements.get(SCHEDULE_TAG)) customElements.define(SCHEDULE_TAG, LoxoneRoomSchedule);
