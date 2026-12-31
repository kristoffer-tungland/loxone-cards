/**
 * The form for one period of the schedule, as "New entry" in the Loxone app:
 * the temperature, the days and other operating modes, the times and whether it
 * waits for presence. `save` is the card's; the form closes once it is stored.
 */

import { LitElement, css, html, nothing } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { formatNumber, localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import { stepTarget, type RoomView, type RunningMode } from "./model";
import { DAY_MINUTES, isWeekday, type Schedule } from "./schedule";
import { deleteEntry, editableDays, overlaps, parseClock, roomUses, saveEntry, type DayData, type EntryDraft, type EntryEdit } from "./schedule-edit";
import { MODE_LABELS, clock, dayName, periodColor } from "./schedule-view";
import type { TemperatureRow } from "./temperatures";

export const SCHEDULE_FORM_TAG = "loxone-room-schedule-form";

const MODES: RunningMode[] = ["comfort", "eco", "building_protection", "fixed"];

export class LoxoneRoomScheduleForm extends LitElement {
  static properties = {
    hass: { attribute: false },
    view: { attribute: false },
    rows: { attribute: false },
    edit: { attribute: false },
    save: { attribute: false },
    _draft: { state: true },
    _saving: { state: true },
    _error: { state: true },
    _asking: { state: true },
    _all: { state: true },
  };

  hass?: HomeAssistant;
  view?: RoomView;
  rows: TemperatureRow[] = [];
  edit?: EntryEdit;
  /** Fails when the Miniserver does not store it. */
  save?: (days: DayData[]) => Promise<unknown>;
  protected _draft?: EntryDraft;
  protected _texts: Record<"wait" | "newMode", StringKey> = { wait: "rs_wait", newMode: "rs_new_mode" };
  private _saving = false;
  private _error: StringKey | null = null;
  /** Delete was pressed once. */
  private _asking = false;
  /** The operating modes the room does not use yet are shown too. */
  private _all = false;

  protected willUpdate(changed: Map<string, unknown>): void {
    if (changed.has("edit")) this._draft = this.edit?.draft;
  }

  protected get _schedule(): Schedule | null | undefined {
    return this.view?.schedule;
  }

  protected _t(key: StringKey): string {
    return localize(this.hass, key);
  }

  protected _change(change: Partial<EntryDraft>): void {
    this._draft = { ...this._draft!, ...change };
    this._error = null;
    this._asking = false;
  }

  private _setMode(mode: RunningMode): void {
    if (mode !== "fixed") return this._change({ mode, temperature: null, heating: undefined, cooling: undefined });
    const view = this.view!;
    if (this._draft!.mode === "fixed") return;
    this._change({ mode, temperature: stepTarget(view, view.target ?? view.current ?? 21), ...roomUses(this.rows) });
  }

  /** At least one of the two stays on. */
  private _toggleUse(use: "heating" | "cooling"): void {
    const { heating, cooling } = this._draft!;
    const next = { heating: heating === true, cooling: cooling === true };
    next[use] = !next[use];
    if (!next.heating && !next.cooling) next[use === "heating" ? "cooling" : "heating"] = true;
    this._change(next);
  }

  private _toggleDay(day: number): void {
    const { days } = this._draft!;
    this._change({ days: days.includes(day) ? days.filter((d) => d !== day) : [...days, day] });
  }

  private async _store(days: DayData[]): Promise<void> {
    if (this._saving) return;
    this._saving = true;
    this._error = null;
    try {
      await this.save!(days);
    } catch {
      this._error = "rs_failed";
    } finally {
      this._saving = false;
    }
  }

  private _submit(schedule: Schedule): void {
    const draft = this._draft!;
    if (!draft.days.length) this._error = "rs_no_day";
    else if (!(draft.from >= 0 && draft.to > draft.from)) this._error = "rs_end_first";
    else this._store(saveEntry(schedule, { draft, original: this.edit!.original }));
  }

  private _delete(schedule: Schedule): void {
    if (!this._asking) this._asking = true;
    else this._store(deleteEntry(schedule, this.edit!.original!));
  }

  protected render() {
    const draft = this._draft;
    const schedule = this._schedule;
    if (!draft || !schedule) return nothing;
    const original = this.edit!.original;
    const days = editableDays(schedule);
    const allDay = draft.from === 0 && draft.to === DAY_MINUTES;
    const chip = (day: number) => html`<button
      class="chip"
      aria-pressed=${draft.days.includes(day) ? "true" : "false"}
      @click=${() => this._toggleDay(day)}
    >${dayName(this.hass, schedule, day)}</button>`;
    const special = days.filter((day) => !isWeekday(day));
    const others = schedule.others.map((mode) => mode.id).filter((day) => !isWeekday(day));
    return html`<fieldset ?disabled=${this._saving}>
      ${this._renderPeriod(draft)}
      <div class="group">
        <span class="label">${this._t("rs_days")}</span>
        <div class="chips">${days.filter(isWeekday).map(chip)}</div>
        ${special.length || others.length
          ? html`<div class="chips">
              ${special.map(chip)}
              ${others.length
                ? html`<button class="chip more" aria-expanded=${this._all ? "true" : "false"} @click=${() => (this._all = !this._all)}>
                    ${this._t("rs_more_modes")}<ha-icon icon=${this._all ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon>
                  </button>`
                : nothing}
            </div>`
          : nothing}
        ${this._all || others.some((day) => draft.days.includes(day))
          ? html`<div class="chips">${others.filter((day) => this._all || draft.days.includes(day)).map(chip)}</div>`
          : nothing}
        ${others.some((day) => draft.days.includes(day)) ? html`<div class="hint">${this._t(this._texts.newMode)}</div>` : nothing}
      </div>
      <div class="box">
        ${this._renderSwitch("rs_all_day", allDay, (on) => this._change(on ? { from: 0, to: DAY_MINUTES } : { from: 480, to: 960 }))}
        ${allDay
          ? nothing
          : html`${this._renderTime("rs_start", draft.from, (from) => this._change({ from }), false)}
            ${this._renderTime("rm_end", draft.to, (to) => this._change({ to }), true)}`}
        ${this._renderSwitch(this._texts.wait, draft.presence === true, (presence) => this._change({ presence }))}
      </div>
      ${overlaps(schedule, { draft, original }) ? html`<div class="hint">${this._t("rs_overlap")}</div>` : nothing}
      ${this._error ? html`<div class="error" role="alert">${this._t(this._error)}</div>` : nothing}
      <div class="buttons">
        ${original
          ? html`<button class="delete" @click=${() => this._delete(schedule)}>${this._t(this._asking ? "rs_delete_ask" : "le_delete")}</button>`
          : nothing}
        <button class="save" @click=${() => this._submit(schedule)}>${this._t(this._saving ? "rs_saving" : "le_save")}</button>
      </div>
    </fieldset>`;
  }

  /** What the period asks for. */
  protected _renderPeriod(draft: EntryDraft): unknown {
    return html`<div class="group">
      <span class="label">${this._t("rs_temperature")}</span>
      <div class="modes">
        ${MODES.map(
          (mode) => html`<button class="chip" aria-pressed=${draft.mode === mode ? "true" : "false"} @click=${() => this._setMode(mode)}>
            <span class="dot" style=${`background: ${periodColor({ mode, temperature: null })}`}></span>${this._t(MODE_LABELS[mode])}
          </button>`,
        )}
      </div>
      ${draft.mode === "fixed" ? this._renderFixed(draft) : nothing}
    </div>`;
  }

  private _renderFixed(draft: EntryDraft) {
    const view = this.view!;
    const step = (direction: 1 | -1) => this._change({ temperature: stepTarget(view, draft.temperature! + direction * view.step) });
    const uses = roomUses(this.rows);
    const use = (key: "heating" | "cooling", icon: string, label: StringKey) =>
      html`<button class="chip" aria-pressed=${draft[key] ? "true" : "false"} @click=${() => this._toggleUse(key)}><ha-icon icon=${icon}></ha-icon>${this._t(label)}</button>`;
    return html`<div class="setpoint">
        <button class="step" aria-label="−" @click=${() => step(-1)}><ha-icon icon="mdi:minus"></ha-icon></button>
        <span class="temperature" aria-live="polite">${formatNumber(this.hass, draft.temperature!, 1)}°</span>
        <button class="step" aria-label="+" @click=${() => step(1)}><ha-icon icon="mdi:plus"></ha-icon></button>
      </div>
      ${uses.heating && uses.cooling
        ? html`<div class="modes">${use("heating", "mdi:fire", "rm_heating")}${use("cooling", "mdi:snowflake", "rm_cooling")}</div>`
        : nothing}`;
  }

  private _renderSwitch(label: StringKey, on: boolean, change: (on: boolean) => void) {
    return html`<label class="line">
      <span>${this._t(label)}</span>
      <input type="checkbox" role="switch" .checked=${on} @change=${(ev: Event) => change((ev.target as HTMLInputElement).checked)} />
    </label>`;
  }

  private _renderTime(label: StringKey, minutes: number, change: (minutes: number) => void, end: boolean) {
    return html`<label class="line">
      <span>${this._t(label)}</span>
      <input
        type="time"
        required
        .value=${clock(minutes % DAY_MINUTES)}
        @change=${(ev: Event) => {
          const field = ev.target as HTMLInputElement;
          const value = parseClock(field.value, end);
          if (value === null) field.value = clock(minutes % DAY_MINUTES);
          else change(value);
        }}
      />
    </label>`;
  }

  static styles = [css`
    :host {
      display: block;
      font-size: 14px;
      font-weight: 400;
      text-align: start;
      color: var(--primary-text-color);
    }
    fieldset {
      all: unset;
      touch-action: manipulation;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    fieldset:disabled {
      opacity: 0.6;
    }
    button {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    button:focus-visible,
    input:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .group {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .label {
      font-size: 13px;
      color: var(--secondary-text-color);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .modes {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .chip {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 40px;
      padding: 6px 12px;
      border-radius: 10px;
      background: var(--lx-surface);
      --mdc-icon-size: 18px;
    }
    .chip::first-letter {
      text-transform: uppercase;
    }
    .chips .chip {
      display: inline-block;
      line-height: 28px;
    }
    .chips .more {
      display: inline-flex;
      gap: 4px;
      color: var(--secondary-text-color);
    }
    .chip[aria-pressed="true"] {
      background: color-mix(in srgb, var(--lx-green) 26%, var(--lx-surface));
      box-shadow: inset 0 0 0 1.5px var(--lx-green);
    }
    .dot {
      flex: none;
      width: 11px;
      height: 11px;
      border-radius: 50%;
    }
    .setpoint {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 12px;
    }
    .temperature {
      min-width: 64px;
      text-align: center;
      font-size: 22px;
      font-weight: 300;
      font-variant-numeric: tabular-nums;
    }
    .step {
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 10px;
      background: var(--lx-surface);
      --mdc-icon-size: 20px;
    }
    .box {
      border-radius: 10px;
      background: var(--lx-surface);
    }
    .line {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 48px;
      padding: 0 12px;
    }
    .line + .line {
      border-top: 1px solid var(--divider-color);
    }
    input[type="checkbox"] {
      flex: none;
      width: 20px;
      height: 20px;
      margin: 0;
      accent-color: var(--lx-green);
    }
    input[type="time"],
    input[type="number"] {
      box-sizing: border-box;
      padding: 6px 8px;
      border: 1px solid var(--divider-color);
      border-radius: 8px;
      background: transparent;
      color: inherit;
      /* Below 16px an iPhone zooms in. */
      font-size: 16px;
      font-family: inherit;
      color-scheme: light;
    }
    :host([dark]) input {
      color-scheme: dark;
    }
    .hint {
      color: var(--secondary-text-color);
    }
    .error {
      color: var(--error-color, #db4437);
    }
    .buttons {
      display: flex;
      gap: 8px;
    }
    .buttons button {
      flex: 1;
      padding: 12px;
      border-radius: 10px;
      text-align: center;
      font-weight: 700;
    }
    .save {
      background: var(--lx-green);
      color: #fff;
    }
    .delete {
      background: var(--lx-surface);
      color: var(--error-color, #db4437);
    }
  `, noTapZoom];
}

if (!customElements.get(SCHEDULE_FORM_TAG)) customElements.define(SCHEDULE_FORM_TAG, LoxoneRoomScheduleForm);
