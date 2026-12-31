/**
 * The pages behind "Periods" of the schedule card: the room controller's
 * calendar and form for the periods of a schedule block, and the same periods
 * as a list, one operating mode at a time, as in the Loxone app.
 */

import { LitElement, css, html, nothing } from "lit";

import { formatMinutes, localize, type StringKey } from "../localize";
import { noTapZoom } from "../no-tap-zoom";
import { dayEntries, scheduleDays, weekdayOf, type Entry, type Period, type Schedule, type Span } from "../room-controller/schedule";
import { editEntry, editableDays, newEntry, type DayData, type EntryDraft, type EntryEdit, type Gap } from "../room-controller/schedule-edit";
import { LoxoneRoomScheduleForm } from "../room-controller/schedule-form";
import { LoxoneRoomSchedule, clock, dayName, periodColor, px } from "../room-controller/schedule-view";
import type { HomeAssistant } from "../types";

export const BLOCK_CALENDAR_TAG = "loxone-schedule-calendar";
export const BLOCK_FORM_TAG = "loxone-schedule-form";
export const BLOCK_LIST_TAG = "loxone-schedule-list";

/** A value with its unit, as the sensor shows it. */
export type FormatValue = (value: number) => string;

/** "Active", or the value of an analog block. */
const outputText = (hass: HomeAssistant | undefined, { value }: Period, format: FormatValue): string =>
  value === undefined ? localize(hass, "sc_active") : format(value);

const newPeriod = (schedule: Schedule, value: number | undefined, gap?: Gap): EntryEdit =>
  newEntry(schedule, new Date(), gap, { mode: "output", temperature: null, ...(value === undefined ? {} : { value }) });

export class LoxoneScheduleCalendar extends LoxoneRoomSchedule {
  static properties = { ...LoxoneRoomSchedule.properties, format: { attribute: false }, value: { attribute: false } };

  format: FormatValue = String;
  /** What a new period of an analog block starts with. */
  value?: number;

  protected _new(gap?: Gap): EntryEdit {
    return newPeriod(this.schedule!, this.value, gap);
  }

  protected _text(span: Span): string {
    const text = `${clock(span.from)}–${clock(span.to)} ${outputText(this.hass, span, this.format)}`;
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

export class LoxoneScheduleForm extends LoxoneRoomScheduleForm {
  static properties = { ...LoxoneRoomScheduleForm.properties, schedule: { attribute: false }, unit: { attribute: false } };

  schedule?: Schedule;
  unit = "";
  protected _texts: Record<"wait" | "newMode", StringKey> = { wait: "sc_needs", newMode: "sc_new_mode" };

  protected get _schedule(): Schedule | undefined {
    return this.schedule;
  }

  /** A digital block is on during its periods, so there is nothing to choose. */
  protected _renderPeriod({ value }: EntryDraft): unknown {
    if (value === undefined) return nothing;
    return html`<div class="box">
      <label class="line">
        <span>${this._t("sc_value")}</span>
        <span class="number"
          ><input
            type="number"
            step="any"
            required
            .value=${String(value)}
            @change=${(ev: Event) => {
              const field = ev.target as HTMLInputElement;
              if (Number.isFinite(field.valueAsNumber)) this._change({ value: field.valueAsNumber });
              else field.value = String(value);
            }}
          />${this.unit}</span
        >
      </label>
    </div>`;
  }

  static styles = [
    ...LoxoneRoomScheduleForm.styles,
    css`
      .number {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      input[type="number"] {
        width: 110px;
        text-align: end;
      }
    `,
    noTapZoom,
  ];
}

/** Fires `choose-day` and `edit-entry`. */
export class LoxoneScheduleList extends LitElement {
  static properties = {
    hass: { attribute: false },
    schedule: { attribute: false },
    editable: { attribute: false },
    day: { attribute: false },
    format: { attribute: false },
    value: { attribute: false },
    save: { attribute: false },
    _asking: { state: true },
    _saving: { state: true },
    _failed: { state: true },
  };

  hass?: HomeAssistant;
  schedule?: Schedule;
  editable = false;
  /** The operating mode that is shown; null for the one that applies now. */
  day: number | null = null;
  format: FormatValue = String;
  value?: number;
  save?: (days: DayData[]) => Promise<unknown>;
  /** The bin was pressed: for this operating mode. */
  private _asking: number | null = null;
  private _saving = false;
  private _failed = false;

  private _t(key: StringKey, vars?: Record<string, string>): string {
    return localize(this.hass, key, vars);
  }

  private _shown(): number | undefined {
    const days = scheduleDays(this.schedule!);
    return [this.day, this.schedule!.active, weekdayOf(new Date())].find((day): day is number => day !== null && days.includes(day)) ?? days[0];
  }

  private _entries(day: number): Entry[] {
    return this.schedule!.entries.filter((entry) => entry.day === day).sort((a, b) => a.from - b.from);
  }

  private _edit(edit: EntryEdit): void {
    this.dispatchEvent(new CustomEvent("edit-entry", { detail: { edit } }));
  }

  /** For the plus in the header: on the day that is shown, when that can be changed. */
  startEdit(): void {
    const edit = newPeriod(this.schedule!, this.value);
    const day = this._shown();
    if (day !== undefined && editableDays(this.schedule!).includes(day)) edit.draft.days = [day];
    this._edit(edit);
  }

  /** For the bin in the header. */
  askClear(): void {
    const day = this._shown();
    this._failed = false;
    this._asking = day !== undefined && this._entries(day).length ? day : null;
  }

  private _go(day: number): void {
    this._asking = null;
    this._failed = false;
    this.dispatchEvent(new CustomEvent("choose-day", { detail: day }));
  }

  private async _clear(mode: number): Promise<void> {
    if (this._saving) return;
    this._saving = true;
    this._failed = false;
    try {
      await this.save!([{ mode, entries: [] }]);
      this._asking = null;
    } catch {
      this._failed = true;
    } finally {
      this._saving = false;
    }
  }

  protected render() {
    const { schedule } = this;
    if (!schedule) return nothing;
    const days = scheduleDays(schedule);
    const day = this._shown();
    if (day === undefined) return html`<div class="hint">${this._t("rs_empty")}</div>`;
    const at = days.indexOf(day);
    const entries = this._entries(day);
    const name = dayName(this.hass, schedule, day);
    const step = (to: number, icon: string, label: StringKey) =>
      html`<button class="step" aria-label=${this._t(label)} title=${this._t(label)} ?disabled=${days[to] === undefined} @click=${() => this._go(days[to])}>
        <ha-icon icon=${icon}></ha-icon>
      </button>`;
    return html`
      <div class="head">
        ${step(at - 1, "mdi:chevron-left", "sc_day_previous")}
        <span class="name ${day === schedule.active ? "active" : ""}" aria-live="polite" aria-current=${day === schedule.active ? "true" : "false"}>${name}</span>
        ${step(at + 1, "mdi:chevron-right", "sc_day_next")}
      </div>
      ${this._asking === day
        ? html`<div class="ask" role="alert">
            <span>${this._t("sc_clear_ask", { mode: name })}</span>
            ${this._failed ? html`<span class="error">${this._t("rs_failed")}</span>` : nothing}
            <div class="buttons">
              <button @click=${() => (this._asking = null)} ?disabled=${this._saving}>${this._t("le_cancel")}</button>
              <button class="delete" @click=${() => this._clear(day)} ?disabled=${this._saving}>${this._t(this._saving ? "rs_saving" : "le_delete")}</button>
            </div>
          </div>`
        : nothing}
      ${entries.length ? entries.map((entry) => this._renderEntry(entry)) : html`<div class="hint">${this._t("sc_day_empty")}</div>`}
    `;
  }

  private _renderEntry(entry: Entry) {
    const text = html`<span class="text">
      <span class="output" style=${`color: ${periodColor(entry)}`}>${outputText(this.hass, entry, this.format)}</span>
      <span class="times">${clock(entry.from)}–${clock(entry.to)}${entry.presence ? ` · ${this._t("sc_needs")}` : ""}</span>
    </span>`;
    const lock = entry.presence ? html`<ha-icon class="lock" icon="mdi:lock"></ha-icon>` : nothing;
    if (!this.editable) return html`<div class="row">${text}${lock}</div>`;
    return html`<button class="row" @click=${() => this._edit(editEntry(entry))}>${text}${lock}<ha-icon icon="mdi:chevron-right"></ha-icon></button>`;
  }

  static styles = [
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 8px;
        font-size: 14px;
        font-weight: 400;
        text-align: start;
        color: var(--primary-text-color);
      }
      button {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      button:focus-visible {
        outline: 2px solid var(--primary-color);
      }
      button:disabled {
        opacity: 0.3;
        cursor: default;
      }
      .head {
        display: flex;
        align-items: center;
      }
      .step {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 44px;
        height: 44px;
        border-radius: 50%;
      }
      .name {
        flex: 1;
        min-width: 0;
        text-align: center;
        font-size: 16px;
      }
      .name::first-letter {
        text-transform: uppercase;
      }
      .name.active {
        font-weight: 700;
        color: var(--lx-green);
      }
      .row {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 60px;
        padding: 8px 12px 8px 16px;
        border-radius: 10px;
        background: var(--lx-surface);
        --mdc-icon-size: 20px;
      }
      .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .output {
        font-weight: 700;
      }
      .times,
      .hint {
        color: var(--secondary-text-color);
        font-variant-numeric: tabular-nums;
      }
      .hint {
        padding: 16px;
        text-align: center;
      }
      .lock {
        color: var(--lx-orange);
      }
      .ask {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--error-color, #db4437) 16%, transparent);
      }
      .error,
      .delete {
        color: var(--error-color, #db4437);
      }
      .buttons {
        display: flex;
        gap: 8px;
      }
      .buttons button {
        flex: 1;
        padding: 10px;
        border-radius: 8px;
        text-align: center;
        font-weight: 700;
        background: var(--lx-surface);
      }
    `,
    noTapZoom,
  ];
}

for (const [tag, element] of [
  [BLOCK_CALENDAR_TAG, LoxoneScheduleCalendar],
  [BLOCK_FORM_TAG, LoxoneScheduleForm],
  [BLOCK_LIST_TAG, LoxoneScheduleList],
] as const) {
  if (!customElements.get(tag)) customElements.define(tag, element);
}
