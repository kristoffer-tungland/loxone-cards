import { css, html, nothing, type PropertyDeclarations } from "lit";

import { BlockCard, type BlockCardConfig, type BlockSummary } from "../block/card";
import { formatMinutes, formatUntil, formatWeekday, type StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";
import {
  clockView,
  daysText,
  dismissCall,
  durationCall,
  entryCall,
  entryProblem,
  isAlarmClock,
  isWeekday,
  modeNames,
  optionCall,
  snoozeCall,
  specialModes,
  stepDuration,
  stepVolume,
  type ClockDuration,
  type ClockEntry,
  type ClockView,
} from "./model";

export const AK_CARD_TAG = "loxone-alarm-clock-card";
export const AK_EDITOR_TAG = "loxone-alarm-clock-card-editor";

const WEEK = [3, 4, 5, 6, 7, 8, 9];
const DURATION_TEXTS: Record<ClockDuration, StringKey> = {
  snooze_duration: "ak_snooze_duration",
  ring_duration: "ak_ring_duration",
  prepare_duration: "ak_prepare_duration",
};
/** A changed setting is sent this long after the last tap. */
const SEND_MS = 1200;

export class LoxoneAlarmClockCard extends BlockCard<BlockCardConfig> {
  static properties: PropertyDeclarations = { _draft: { state: true }, _pending: { state: true } };

  protected readonly domain = "sensor";
  protected readonly missing = "ak_missing" as const;
  /** The alarm being changed. */
  private _draft: ClockEntry | null = null;
  /** Settings that are not sent yet, or not reported back. */
  private _pending: Record<string, number> = {};
  private _timers: Record<string, number> = {};

  static getConfigElement(): HTMLElement {
    return document.createElement(AK_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): BlockCardConfig {
    const found = Object.values(hass.states).find((item) => isAlarmClock(hass, item));
    return { type: `custom:${AK_CARD_TAG}`, ...(found ? { entity: found.entity_id } : {}) };
  }

  protected summary(stateObj: HassEntityState): BlockSummary {
    const view = clockView(stateObj);
    const until = view.until ? formatUntil(this.hass, view.until) : null;
    switch (view.phase) {
      case "snoozing":
        return { icon: "mdi:alarm-snooze", tone: "warn", status: this._t("ak_snoozing", { time: until! }), detail: view.entry ?? undefined };
      case "ringing":
        return { icon: "mdi:alarm", tone: "on", status: this._t("ak_ringing"), detail: view.entry ?? undefined };
      case "waiting":
        if (view.enabled) {
          const time = formatUntil(this.hass, view.next!);
          return {
            icon: "mdi:alarm",
            tone: "on",
            status: this._t("ak_next", { time }),
            short: time,
            detail: view.entry ?? undefined,
          };
        }
    }
    return view.enabled
      ? { icon: "mdi:alarm", tone: "", status: this._t("ak_none") }
      : { icon: "mdi:alarm-off", tone: "alarm", status: this._t("ak_disabled") };
  }

  protected content(stateObj: HassEntityState) {
    const id = stateObj.entity_id;
    const view = clockView(stateObj);
    const rings = view.phase === "ringing" || view.phase === "snoozing";
    const snooze = view.durations.snooze_duration;
    const options = this._controls && this._has("alarm_clock_set_options") && Object.keys(view.durations).length > 0;
    // As in the app, only what silences it while it rings.
    if (rings) {
      if (!this._controls || !this._has("alarm_clock_dismiss")) return nothing;
      return html`
        ${view.phase === "ringing" && snooze !== 0
          ? this._button(
              snooze ? this._t("ak_snooze_for", { time: this._duration(snooze) }) : this._t("ak_snooze"),
              () => this._call(snoozeCall(id)),
            )
          : nothing}
        ${this._button(this._t("ak_dismiss"), () => this._call(dismissCall(id)), "primary")}
      `;
    }
    return html`
      ${this._errorLine()}
      ${view.entries?.map((entry) => this._renderEntry(id, entry))}
      ${view.entries && !view.entries.length ? html`<div class="hint">${this._t("ak_no_entries")}</div>` : nothing}
      ${options ? this._line(this._t("ak_settings"), html`<ha-icon icon="mdi:chevron-right"></ha-icon>`, () => this._open("settings")) : nothing}
    `;
  }

  private _duration(seconds: number): string {
    return formatMinutes(this.hass, Math.round(seconds / 60));
  }

  private _days(entry: ClockEntry): string {
    if (!entry.modes) return this._t(entry.daily ? "ak_daily" : "ak_once");
    const word = daysText(entry.modes);
    if (word) return this._t(`ak_${word}`);
    const names = modeNames(this.hass!);
    return [...entry.modes].sort((a, b) => a - b).map((mode) => this._dayName(mode, names, true)).join(", ");
  }

  private _dayName(mode: number, names: Map<number, string>, short = false): string {
    if (!isWeekday(mode)) return names.get(mode) ?? this._t("ak_mode", { id: mode });
    return formatWeekday(this.hass, mode - 3, short ? "short" : "long");
  }

  private _renderEntry(id: string, entry: ClockEntry) {
    const change = this._controls && this._has("alarm_clock_set_entry");
    const text = html`<span class="time">${entry.time}</span>
      <span class="text"><span class="title">${entry.name}</span><span class="small">${this._days(entry)}</span></span>`;
    return html`<div class="item ${entry.active ? "" : "off"}">
      ${change
        ? html`<button
            class="entry"
            aria-label="${this._t("ak_edit")}: ${entry.name}"
            @click=${() => {
              this._draft = entry;
              this._open(`entry:${entry.id}`);
            }}
          >
            ${text}
          </button>`
        : html`<div class="entry">${text}</div>`}
      ${change
        ? this._switch(entry.active, `${entry.name} ${entry.time}`, () => {
            void this._store(entryCall(id, entry, { ...entry, active: !entry.active })!, "ak_failed");
          })
        : nothing}
    </div>`;
  }

  protected page(page: string, stateObj: HassEntityState) {
    const view = clockView(stateObj);
    if (page === "settings") return { title: this._t("ak_settings"), body: this._renderSettings(stateObj.entity_id, view) };
    const entry = view.entries?.find((item) => `entry:${item.id}` === page);
    // Deleted in the app while it was open here.
    return entry && this._draft ? { title: entry.name, body: this._renderForm(stateObj.entity_id, entry, this._draft) } : undefined;
  }

  // --- One alarm ---------------------------------------------------------------------

  private _change(change: Partial<ClockEntry>): void {
    this._draft = { ...this._draft!, ...change };
    this._error = null;
  }

  private async _save(id: string, entry: ClockEntry, draft: ClockEntry): Promise<void> {
    const problem = entryProblem(draft);
    if (problem) {
      this._error = problem;
      return;
    }
    // As in the app: an alarm that is saved is on.
    const call = entryCall(id, entry, { ...draft, active: true });
    if (!call || (await this._store(call, "ak_failed"))) this._open(null);
  }

  private _renderForm(id: string, entry: ClockEntry, draft: ClockEntry) {
    const names = modeNames(this.hass!);
    const others = specialModes(names, entry);
    const chip = (mode: number) => {
      const on = draft.modes!.includes(mode);
      return this._chip(this._dayName(mode, names, isWeekday(mode)), on, () =>
        this._change({ modes: on ? draft.modes!.filter((item) => item !== mode) : [...draft.modes!, mode] }),
      );
    };
    return html`
      <label class="line">
        <span>${this._t("ak_time")}</span>
        <input type="time" required .value=${draft.time} @change=${(ev: Event) => this._change({ time: (ev.target as HTMLInputElement).value })} />
      </label>
      <label class="line">
        <span>${this._t("ak_name")}</span>
        <input type="text" maxlength="60" .value=${draft.name} @input=${(ev: Event) => this._change({ name: (ev.target as HTMLInputElement).value })} />
      </label>
      ${draft.modes
        ? html`<div class="panel">
            <span>${this._t("ak_days")}</span>
            <div class="chips">${WEEK.map(chip)}</div>
            ${others.length ? html`<div class="chips">${others.map(chip)}</div>` : nothing}
          </div>`
        : html`<div class="panel">
            <div class="chips">
              ${this._chip(this._t("ak_once"), !draft.daily, () => this._change({ daily: false }))}
              ${this._chip(this._t("ak_daily"), draft.daily === true, () => this._change({ daily: true }))}
            </div>
          </div>`}
      ${this._errorLine()} ${this._button(this._t("ak_save"), () => void this._save(id, entry, draft), "primary")}
    `;
  }

  // --- Settings ----------------------------------------------------------------------

  disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const timer of Object.values(this._timers)) window.clearTimeout(timer);
    this._timers = {};
    this._pending = {};
  }

  /** Shown at once, sent after the last tap, and dropped once the action has answered. */
  private _later(name: string, value: number, send: () => Promise<unknown>): void {
    this._pending = { ...this._pending, [name]: value };
    this._error = null;
    window.clearTimeout(this._timers[name]);
    this._timers[name] = window.setTimeout(async () => {
      await send();
      // The Miniserver reports it a moment later.
      this._timers[name] = window.setTimeout(() => {
        const { [name]: _, ...rest } = this._pending;
        this._pending = rest;
      }, SEND_MS);
    }, SEND_MS);
  }

  private _renderSettings(id: string, view: ClockView) {
    const duration = (name: ClockDuration) => {
      const reported = view.durations[name];
      if (reported === undefined) return nothing;
      const value = this._pending[name] ?? reported;
      return this._stepper(this._t(DURATION_TEXTS[name]), this._duration(value), (direction) => {
        const next = stepDuration(name, value, direction);
        this._later(name, next, () => this._store(durationCall(id, name, next), "ak_failed"));
      });
    };
    const volume = this._pending.volume ?? view.volume;
    return html`
      ${duration("snooze_duration")} ${duration("ring_duration")} ${duration("prepare_duration")}
      ${view.sounds.length
        ? html`<label class="line">
            <span>${this._t("ak_sound")}</span>
            <select
              ?disabled=${this._busy}
              @change=${(ev: Event) => void this._store(optionCall(id, { wake_sound: (ev.target as HTMLSelectElement).value }), "ak_failed")}
            >
              ${view.sounds.map((sound) => html`<option .value=${sound} ?selected=${sound === view.sound}>${sound}</option>`)}
            </select>
          </label>`
        : nothing}
      ${volume === null
        ? nothing
        : this._stepper(this._t("ak_volume"), `${volume} %`, (direction) => {
            const next = stepVolume(volume, direction);
            this._later("volume", next, () => this._store(optionCall(id, { wake_volume: next }), "ak_failed"));
          })}
      ${view.rising === null
        ? nothing
        : html`<div class="line">
            <span>${this._t("ak_rising")}</span>
            ${this._switch(view.rising, this._t("ak_rising"), () => {
              void this._store(optionCall(id, { wake_volume_rising: !view.rising }), "ak_failed");
            })}
          </div>`}
      ${this._errorLine()}
    `;
  }

  static styles = [
    BlockCard.styles,
    css`
      :host {
        --lx-accent: var(--lx-green);
      }
      .entry {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 14px;
      }
      .time {
        flex: none;
        font-size: 1.5em;
        font-weight: 300;
        font-variant-numeric: tabular-nums;
      }
      .item.off .time {
        color: var(--secondary-text-color);
      }
      .item {
        padding-right: 6px;
      }
      input[type="text"] {
        flex: 1;
        width: 0;
        max-width: 240px;
      }
    `,
  ];
}
