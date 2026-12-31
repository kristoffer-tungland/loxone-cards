/**
 * The page behind the cogwheel of the schedule, as "Operating mode" in the
 * Loxone app: the operating modes the room has a plan for beside the weekdays,
 * by priority, and the others of the Miniserver to add. `save` is the card's.
 */

import { LitElement, css, html, nothing } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import { isWeekday, type Schedule } from "./schedule";
import { moveMode } from "./schedule-edit";
import { dayName } from "./schedule-view";

export const SCHEDULE_MODES_TAG = "loxone-room-schedule-modes";

export class LoxoneRoomScheduleModes extends LitElement {
  static properties = {
    hass: { attribute: false },
    schedule: { attribute: false },
    save: { attribute: false },
    _used: { state: true },
    _dragged: { state: true },
    _saving: { state: true },
    _failed: { state: true },
  };

  hass?: HomeAssistant;
  schedule?: Schedule;
  /** Fails when the Miniserver does not store it. */
  save?: (modes: number[]) => Promise<unknown>;
  /** The list as it is on the page; the schedule's own until something changes. */
  private _used: number[] | null = null;
  private _dragged: number | null = null;
  private _saving = false;
  private _failed = false;

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _change(used: number[]): void {
    this._used = used;
    this._failed = false;
  }

  private async _store(used: number[]): Promise<void> {
    if (this._saving) return;
    this._saving = true;
    this._failed = false;
    try {
      await this.save!(used);
    } catch {
      this._failed = true;
    } finally {
      this._saving = false;
    }
  }

  /** The row changes place as it passes the others. */
  private _drag(ev: PointerEvent, id: number): void {
    if (ev.button !== 0 || this._saving) return;
    ev.stopPropagation();
    ev.preventDefault();
    this._dragged = id;
    const move = (at: PointerEvent) => {
      if (at.pointerId !== ev.pointerId) return;
      const rows = [...this.shadowRoot!.querySelectorAll<HTMLElement>("[data-mode]")];
      const over = rows.findIndex((row) => {
        const box = row.getBoundingClientRect();
        return at.clientY >= box.top && at.clientY <= box.bottom;
      });
      const used = this._list();
      if (over >= 0 && over !== used.indexOf(id)) this._change(moveMode(used, id, over));
    };
    const end = (at: PointerEvent) => {
      if (at.pointerId !== ev.pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      this._dragged = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  private _key(ev: KeyboardEvent, id: number): void {
    const step = { ArrowUp: -1, ArrowDown: 1 }[ev.key];
    if (!step) return;
    ev.preventDefault();
    const used = this._list();
    this._change(moveMode(used, id, used.indexOf(id) + step));
    // The same mode keeps the focus in its new place.
    void this.updateComplete.then(() => this.shadowRoot?.querySelector<HTMLElement>(`[data-mode="${id}"] .handle`)?.focus());
  }

  private _stored(): number[] {
    return this.schedule!.modes.map((mode) => mode.id).filter((id) => !isWeekday(id));
  }

  private _list(): number[] {
    return this._used ?? this._stored();
  }

  protected render() {
    const { schedule } = this;
    if (!schedule) return nothing;
    const stored = this._stored();
    const used = this._list();
    const others = [...schedule.modes, ...schedule.others].map((mode) => mode.id).filter((id) => !isWeekday(id) && !used.includes(id));
    const name = (id: number) => dayName(this.hass, schedule, id);
    const lost = stored.filter((id) => !used.includes(id) && schedule.entries.some((entry) => entry.day === id));
    const same = used.length === stored.length && used.every((id, i) => id === stored[i]);
    return html`<fieldset ?disabled=${this._saving}>
      <div class="group">
        <span class="label">${this._t("rs_modes_used")}</span>
        ${used.length ? nothing : html`<div class="hint">${this._t("rs_modes_none")}</div>`}
        ${used.map(
          (id, i) => html`<div class="row ${this._dragged === id ? "dragged" : ""}" data-mode=${id}>
            <button class="tool remove" aria-label=${this._t("rs_mode_remove", { mode: name(id) })} @click=${() => this._change(used.filter((m) => m !== id))}>
              <ha-icon icon="mdi:minus"></ha-icon>
            </button>
            <span class="text"><span>${name(id)}</span><span class="about">${this._t("rs_priority", { number: i + 1 })}</span></span>
            <button
              class="tool handle"
              aria-label=${`${this._t("le_move")}: ${name(id)}`}
              title=${this._t("le_move")}
              @pointerdown=${(ev: PointerEvent) => this._drag(ev, id)}
              @keydown=${(ev: KeyboardEvent) => this._key(ev, id)}
            >
              <ha-icon icon="mdi:drag-horizontal-variant"></ha-icon>
            </button>
          </div>`,
        )}
        <div class="hint">${this._t("rs_modes_hint")}</div>
      </div>
      ${others.length
        ? html`<div class="group">
            <span class="label">${this._t("rs_modes_other")}</span>
            ${others.map(
              (id) => html`<button class="row add" aria-label=${this._t("rs_mode_add", { mode: name(id) })} @click=${() => this._change([id, ...used])}>
                <span class="tool"><ha-icon icon="mdi:plus"></ha-icon></span><span class="text">${name(id)}</span>
              </button>`,
            )}
          </div>`
        : nothing}
      <div class="foot">
        ${lost.length ? html`<div class="error">${this._t("rs_modes_lost", { modes: lost.map(name).join(", ") })}</div>` : nothing}
        ${this._failed ? html`<div class="error" role="alert">${this._t("rs_failed")}</div>` : nothing}
        <button class="save" ?disabled=${same || this._saving} @click=${() => this._store(used)}>${this._t(this._saving ? "rs_saving" : "le_save")}</button>
      </div>
    </fieldset>`;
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
      gap: 20px;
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
    .group {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .label,
    .hint,
    .about {
      font-size: 13px;
      color: var(--secondary-text-color);
    }
    .label {
      margin-bottom: 2px;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 4px;
      min-height: 52px;
      padding: 0 4px;
      border-radius: 10px;
      background: var(--lx-surface);
    }
    .row.dragged {
      background: color-mix(in srgb, var(--lx-green) 26%, var(--lx-surface));
    }
    .text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .tool {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      border-radius: 8px;
      --mdc-icon-size: 22px;
    }
    .remove {
      color: var(--error-color, #db4437);
    }
    .add .tool {
      color: var(--lx-green);
    }
    .handle {
      color: var(--secondary-text-color);
      cursor: grab;
      touch-action: none;
    }
    .error {
      color: var(--error-color, #db4437);
    }
    /* In reach below the long list. */
    .foot {
      position: sticky;
      bottom: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
      /* Covers the space below the page, where the list would show. */
      margin-bottom: -24px;
      padding: 10px 0 24px;
      box-shadow: 0 24px 0 var(--lx-dialog-surface, var(--ha-card-background, var(--card-background-color, #fff)));
      background: var(--lx-dialog-surface, var(--ha-card-background, var(--card-background-color, #fff)));
    }
    .save {
      padding: 12px;
      border-radius: 10px;
      text-align: center;
      font-weight: 700;
      background: var(--lx-green);
      color: #fff;
    }
    .save:disabled {
      opacity: 0.45;
      cursor: default;
    }
  `, noTapZoom];
}

if (!customElements.get(SCHEDULE_MODES_TAG)) customElements.define(SCHEDULE_MODES_TAG, LoxoneRoomScheduleModes);
