/**
 * The calendar of the schedule card: the room controller's, with the times in
 * every period and nothing in the gaps, as the block is off there.
 */

import { css, html, nothing } from "lit";

import { formatMinutes, localize } from "../localize";
import { noTapZoom } from "../no-tap-zoom";
import { dayEntries, type Period, type Schedule, type Span } from "../room-controller/schedule";
import { newEntry, type EntryEdit, type Gap } from "../room-controller/schedule-edit";
import { LoxoneRoomSchedule, clock, dayName, px } from "../room-controller/schedule-view";
import type { HomeAssistant } from "../types";

export const BLOCK_CALENDAR_TAG = "loxone-schedule-calendar";

/** A value with its unit, as the sensor shows it. */
export type FormatValue = (value: number) => string;

/** What a digital block is during its periods, or the value of an analog one. */
export const outputText = (hass: HomeAssistant | undefined, { value }: Period, format: FormatValue, on?: string): string =>
  value === undefined ? on || localize(hass, "sc_active") : format(value);

export const newPeriod = (schedule: Schedule, value: number | undefined, gap?: Gap): EntryEdit =>
  newEntry(schedule, new Date(), gap, { mode: "output", temperature: null, ...(value === undefined ? {} : { value }) });

export class LoxoneScheduleCalendar extends LoxoneRoomSchedule {
  static properties = {
    ...LoxoneRoomSchedule.properties,
    format: { attribute: false },
    value: { attribute: false },
    on: { attribute: false },
  };

  format: FormatValue = String;
  /** What a new period of an analog block starts with. */
  value?: number;
  /** The name of the output in Loxone while it is on. */
  on?: string;

  protected _new(gap?: Gap): EntryEdit {
    return newPeriod(this.schedule!, this.value, gap);
  }

  protected _text(span: Span): string {
    const text = `${clock(span.from)}–${clock(span.to)} ${outputText(this.hass, span, this.format, this.on)}`;
    return span.presence ? `${text}, ${localize(this.hass, "sc_needs")}` : text;
  }

  protected _content(span: Span): unknown {
    return html`<span class="limits">
      <span class="limit times">${span.presence ? html`<ha-icon icon="mdi:lock"></ha-icon>` : nothing}${clock(span.from)}–${clock(span.to)}</span>
      <span>${span.value === undefined ? formatMinutes(this.hass, span.to - span.from) : this.format(span.value)}</span>
    </span>`;
  }

  protected _spans(day: number): Span[] {
    return dayEntries(this.schedule!, day).filter((span) => span.entry);
  }

  /** Every period by itself, and nothing in the gaps but room for a new one. */
  protected _blocks(day: number, editable: boolean): unknown {
    return dayEntries(this.schedule!, day).map((span) => {
      if (span.entry) return this._renderBlock(day, span, editable ? span.entry : undefined);
      if (!editable) return nothing;
      const { from, to } = span;
      return html`<button
        class="gap"
        style=${`top: ${px(from)}px; height: ${px(to - from)}px`}
        aria-label=${`${dayName(this.hass, this.schedule!, day)} ${clock(from)}–${clock(to)}, ${localize(this.hass, "rs_new")}`}
        @click=${() => this.startEdit(this._new({ day, from, to }))}
      ></button>`;
    });
  }

  static styles = [
    ...LoxoneRoomSchedule.styles,
    css`
      .column {
        border-radius: 8px;
        background: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
      }
      .limits {
        font-size: 12px;
        text-shadow: 0 0 2px rgba(0, 0, 0, 0.45);
      }
      .limits,
      .short .limits {
        flex-direction: column;
        gap: 1px;
      }
      .limit {
        gap: 2px;
        white-space: nowrap;
        --mdc-icon-size: 12px;
      }
      .times {
        margin-inline-start: -2px;
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
      }
      .gap {
        all: unset;
        touch-action: manipulation;
        position: absolute;
        left: 0;
        right: 0;
        border-radius: 8px;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .gap:focus-visible {
        box-shadow: inset 0 0 0 2px var(--primary-color);
      }
    `,
    noTapZoom,
  ];
}

if (!customElements.get(BLOCK_CALENDAR_TAG)) customElements.define(BLOCK_CALENDAR_TAG, LoxoneScheduleCalendar);
