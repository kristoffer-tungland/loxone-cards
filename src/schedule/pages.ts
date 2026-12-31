/**
 * The pages behind "Periods" of the schedule card beside its calendar: the
 * room controller's form for the periods of a schedule block, and the same
 * periods as a list, one operating mode at a time, as in the Loxone app.
 */

import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { localize, type StringKey } from "../localize";
import { noTapZoom } from "../no-tap-zoom";
import { scheduleDays, weekdayOf, type Entry, type Schedule } from "../room-controller/schedule";
import { deleteEntry, editEntry, editableDays, type DayData, type EntryDraft, type EntryEdit } from "../room-controller/schedule-edit";
import { LoxoneRoomScheduleForm } from "../room-controller/schedule-form";
import { clock, dayName, periodColor } from "../room-controller/schedule-view";
import type { HomeAssistant } from "../types";
import { newPeriod, outputText, type FormatValue } from "./calendar";

export const BLOCK_FORM_TAG = "loxone-schedule-form";
export const BLOCK_LIST_TAG = "loxone-schedule-list";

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
    removing: { attribute: false },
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
  /** The bin is on: a red minus on every period, as in the list of operating modes. */
  removing = false;
  /** Whether to delete all of this operating mode. */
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

  protected willUpdate(changed: PropertyValues): void {
    if (!changed.has("removing")) return;
    this._asking = null;
    this._failed = false;
  }

  private _go(day: number): void {
    this._asking = null;
    this._failed = false;
    this.dispatchEvent(new CustomEvent("choose-day", { detail: day }));
  }

  private async _store(days: DayData[]): Promise<void> {
    if (this._saving) return;
    this._saving = true;
    this._failed = false;
    try {
      await this.save!(days);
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
            <div class="buttons">
              <button @click=${() => (this._asking = null)} ?disabled=${this._saving}>${this._t("le_cancel")}</button>
              <button class="delete" @click=${() => this._store([{ mode: day, entries: [] }])} ?disabled=${this._saving}>${this._t(this._saving ? "rs_saving" : "le_delete")}</button>
            </div>
          </div>`
        : nothing}
      ${this._failed ? html`<div class="error" role="alert">${this._t("rs_failed")}</div>` : nothing}
      ${entries.length ? entries.map((entry) => this._renderEntry(entry, editableDays(schedule))) : html`<div class="hint">${this._t("sc_day_empty")}</div>`}
      ${this.removing && entries.length > 1 && this._asking !== day
        ? html`<button class="all" ?disabled=${this._saving} @click=${() => (this._asking = day)}>${this._t("sc_clear")}</button>`
        : nothing}
    `;
  }

  private _renderEntry(entry: Entry, changeable: number[]) {
    const text = html`<span class="text">
      <span class="output" style=${`color: ${periodColor(entry)}`}>${outputText(this.hass, entry, this.format)}</span>
      <span class="times">${clock(entry.from)}–${clock(entry.to)}${entry.presence ? ` · ${this._t("sc_needs")}` : ""}</span>
    </span>`;
    const lock = entry.presence ? html`<ha-icon class="lock" icon="mdi:lock"></ha-icon>` : nothing;
    if (this.removing && changeable.includes(entry.day)) {
      const label = this._t("sc_remove", { period: `${clock(entry.from)}–${clock(entry.to)}` });
      return html`<div class="row removing">
        <button class="remove" aria-label=${label} title=${label} ?disabled=${this._saving} @click=${() => this._store(deleteEntry(this.schedule!, entry))}>
          <ha-icon icon="mdi:minus"></ha-icon>
        </button>
        ${text}${lock}
      </div>`;
    }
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
      .row.removing {
        gap: 4px;
        padding-left: 4px;
      }
      .remove {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 44px;
        height: 44px;
        border-radius: 8px;
        color: var(--error-color, #db4437);
        --mdc-icon-size: 22px;
      }
      .all {
        align-self: center;
        min-height: 44px;
        padding: 12px 20px;
        font-weight: 700;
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
      .all,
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
  [BLOCK_FORM_TAG, LoxoneScheduleForm],
  [BLOCK_LIST_TAG, LoxoneScheduleList],
] as const) {
  if (!customElements.get(tag)) customElements.define(tag, element);
}
