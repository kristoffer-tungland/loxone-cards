/**
 * The schedule page of the room controller, a calendar as in the Loxone app:
 * a column for each operating mode with the hours down the side, scrolled to
 * the one that applies now. A tap on a block shows its times, or opens the form
 * (`edit-entry`) where PyLoxone can change the schedule. A period that is held
 * comes loose there: it can be dragged to another time or day, or by its ends,
 * and is stored with the button below.
 */

import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { formatNumber, formatWeekday, localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import type { RunningMode } from "./model";
import { DAY_MINUTES, dayEntries, daySpans, isWeekday, periodLimits, scheduleDays, weekdayOf, type Entry, type Period, type Schedule, type Span } from "./schedule";
import {
  dragTo,
  editEntry,
  editableDays,
  newEntry,
  overlaps,
  saveEntry,
  type DayData,
  type DragPart,
  type EntryDraft,
  type EntryEdit,
  type Gap,
} from "./schedule-edit";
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

function degrees(hass: HomeAssistant | undefined, value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${formatNumber(hass, rounded, Number.isInteger(rounded) ? 0 : 1)}°`;
}

/** The temperatures a period keeps, and a sensor when it waits for presence. */
export function limitIcons(hass: HomeAssistant | undefined, period: Period, rows: TemperatureRow[]): unknown {
  const { heat, cool } = periodLimits(period, rows);
  const limit = (icon: string, text: string) => html`<span class="limit"><ha-icon icon=${icon}></ha-icon>${text}</span>`;
  return html`${heat === null ? nothing : limit("mdi:fire", degrees(hass, heat))}
  ${cool === null ? nothing : limit("mdi:snowflake", degrees(hass, cool))}
  ${period.presence ? limit("mdi:motion-sensor", "") : nothing}`;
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

const isSame = (entry: Entry, original: Entry): boolean => entry.day === original.day && entry.from === original.from && entry.to === original.to;

/** A finger that rests this long takes the period; before that it scrolls. */
const HOLD_MS = 350;
/** px that a press may move and still be one. */
const SLOP = 8;
/** px from an edge where a drag scrolls the calendar, up or down and to the sides. */
const EDGE = 48;
const EDGE_SIDE = 24;

interface Press {
  x: number;
  y: number;
  part: DragPart;
  /** To take loose when it is held; null when it already is. */
  entry: Entry | null;
  /** Between the pointer and the start or end that it drags, in minutes. */
  grip: number;
  active: boolean;
  moved: boolean;
}

export class LoxoneRoomSchedule extends LitElement {
  static properties = {
    hass: { attribute: false },
    schedule: { attribute: false },
    rows: { attribute: false },
    editable: { attribute: false },
    at: { attribute: false },
    save: { attribute: false },
    _chosen: { state: true },
    _loose: { state: true },
    _saving: { state: true },
    _failed: { state: true },
  };

  hass?: HomeAssistant;
  schedule?: Schedule;
  /** The stored temperatures behind comfort, eco and building protection. */
  rows: TemperatureRow[] = [];
  /** A tap opens the form. */
  editable = false;
  /** Where it was before the form; null for today. */
  at: CalendarPosition | null = null;
  /** Fails when the Miniserver does not store it. */
  save?: (days: DayData[]) => Promise<unknown>;
  /** The block that was tapped; its exact times stand below. */
  private _chosen: { day: number; from: number } | null = null;
  private _sized?: ResizeObserver;
  /** The period that was taken loose, as it stands now. */
  private _loose: EntryEdit | null = null;
  private _saving = false;
  private _failed = false;
  private _press: Press | null = null;
  private _hold?: number;
  private _frame?: number;
  /** The click that follows a drag is not a tap. */
  private _swallow = false;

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

  /**
   * On the root from the start: Safari on iOS lets no listener that is added
   * during a touch stop its scrolling. A mouse has no touch events.
   */
  protected createRenderRoot() {
    const root = super.createRenderRoot();
    const on = <K extends keyof HTMLElementEventMap>(type: K, handler: (ev: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) =>
      root.addEventListener(type, handler as EventListener, options);
    on("touchstart", (ev) => (ev.touches.length > 1 ? this._drop() : this._down(ev, ev.touches[0])), { passive: true });
    on("touchmove", (ev) => this._move(ev, ev.touches[0]), { passive: false });
    on("touchend", (ev) => {
      // No click follows then.
      if (this._press?.active && ev.cancelable) ev.preventDefault();
      this._up();
    });
    on("touchcancel", () => this._drop());
    on("pointerdown", (ev) => {
      if (ev.pointerType !== "mouse" || ev.button !== 0) return;
      this._down(ev, ev);
      if (!this._press) return;
      const move = (at: PointerEvent) => this._move(at, at);
      const end = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        this._swallow = this._press?.active === true;
        this._up();
        window.setTimeout(() => (this._swallow = false));
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    });
    on("contextmenu", (ev) => this._press && ev.preventDefault());
    on("click", (ev) => this._click(ev), { capture: true });
    return root;
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._sized?.disconnect();
    this._drop();
  }

  protected willUpdate(changed: PropertyValues): void {
    const original = this._loose?.original;
    if (!changed.has("schedule") || !original || this._saving) return;
    // It was changed elsewhere meanwhile.
    if (!this.schedule?.entries.some((entry) => isSame(entry, original))) this._letGo();
  }

  protected updated(): void {
    this.toggleAttribute("dragging", this._loose !== null);
  }

  private get _changed(): boolean {
    const { original, draft } = this._loose ?? {};
    return !!original && !!draft && !(draft.days[0] === original.day && draft.from === original.from && draft.to === original.to);
  }

  private _letGo(): void {
    this._drop();
    this._loose = null;
    this._failed = false;
  }

  // --- The drag -------------------------------------------------------------------

  private _down(ev: Event, { clientX: x, clientY: y }: Pick<MouseEvent, "clientX" | "clientY">): void {
    this._drop();
    if (this._saving || !this.save || !(ev.target instanceof HTMLElement)) return;
    const part = ev.target.closest<HTMLElement>("[data-part]")?.dataset.part as DragPart | undefined;
    if (part && this._loose) {
      ev.stopPropagation();
      this._press = { x, y, part, entry: null, grip: 0, active: false, moved: false };
      this._start();
      return;
    }
    const index = ev.target.closest<HTMLElement>("[data-entry]")?.dataset.entry;
    const entry = index === undefined ? undefined : this.schedule!.entries[Number(index)];
    // A change that is not stored yet goes first.
    if (!entry || this._changed) return;
    this._press = { x, y, part: "move", entry, grip: 0, active: false, moved: false };
    this._hold = window.setTimeout(() => this._start(), HOLD_MS);
  }

  private _start(): void {
    const press = this._press!;
    window.clearTimeout(this._hold);
    if (press.entry) {
      this._loose = editEntry(press.entry);
      this._failed = false;
    }
    const { draft } = this._loose!;
    press.grip = this._minutes(press.y) - (press.part === "to" ? draft.to : draft.from);
    press.active = true;
  }

  private _move(ev: Event, { clientX: x, clientY: y }: Pick<MouseEvent, "clientX" | "clientY">): void {
    const press = this._press;
    if (!press) return;
    const far = Math.hypot(x - press.x, y - press.y) > SLOP;
    if (!press.active) {
      if (!far) return;
      // A finger scrolls, a mouse drags at once.
      if (ev.type === "touchmove") return this._drop();
      this._start();
    }
    if (ev.cancelable) ev.preventDefault();
    // Nor does the dialog follow the finger down.
    ev.stopPropagation();
    if (!press.moved && !far) return;
    Object.assign(press, { x, y, moved: true });
    this._follow();
    this._frame ??= window.requestAnimationFrame(this._scroll);
  }

  private _up(): void {
    const press = this._press;
    this._drop();
    // A tap on the loose period opens it in the form, as it stands.
    if (press?.active && !press.moved && !press.entry && press.part === "move") this.startEdit(this._loose!);
  }

  private _drop(): void {
    window.clearTimeout(this._hold);
    if (this._frame !== undefined) window.cancelAnimationFrame(this._frame);
    this._frame = undefined;
    this._press = null;
  }

  private _click(ev: MouseEvent): void {
    if (this._swallow) ev.stopPropagation();
    else if (this._loose && !(ev.target as Element).closest(".bar")) {
      ev.stopPropagation();
      // A tap beside it lets go, but does not lose a change.
      if (!this._changed && !(ev.target as Element).closest("[data-part]")) this._letGo();
    }
  }

  private _minutes(y: number): number {
    return ((y - this.shadowRoot!.querySelector(".body")!.getBoundingClientRect().top) / px(60)) * 60;
  }

  private _follow(): void {
    const press = this._press!;
    const { draft, original } = this._loose!;
    const days = scheduleDays(this.schedule!);
    const over = [...this.shadowRoot!.querySelectorAll(".column")].findIndex((column) => {
      const { left, right } = column.getBoundingClientRect();
      return press.x >= left && press.x < right;
    });
    const day = editableDays(this.schedule!).includes(days[over]) ? days[over] : draft.days[0];
    this._loose = { original, draft: dragTo(draft, press.part, this._minutes(press.y) - press.grip, day) };
  }

  /** On while the drag is near an edge. */
  private _scroll = (): void => {
    this._frame = undefined;
    const press = this._press;
    const scroller = this.shadowRoot?.querySelector<HTMLElement>(".scroller");
    if (!press?.active || !scroller) return;
    const box = scroller.getBoundingClientRect();
    const head = scroller.querySelector(".head")!.getBoundingClientRect().height;
    const width = scroller.querySelector(".corner")!.getBoundingClientRect().width;
    // Slow at first, as a period may just end there.
    const speed = (at: number, start: number, end: number, edge: number) => {
      const past = at < start + edge ? at - start - edge : Math.max(0, at - end + edge);
      return Math.sign(past) * Math.min(1, Math.abs(past) / edge) ** 2;
    };
    const bottom = this.shadowRoot!.querySelector(".bar")?.getBoundingClientRect().top ?? box.bottom;
    const down = speed(press.y, box.top + head, bottom, EDGE) * 5;
    const side = press.part === "move" ? speed(press.x, box.left + width, box.right, EDGE_SIDE) * 6 : 0;
    const { scrollTop, scrollLeft } = scroller;
    if (down || side) scroller.scrollBy(side, down);
    if (scroller.scrollTop !== scrollTop || scroller.scrollLeft !== scrollLeft) this._follow();
    this._frame = window.requestAnimationFrame(this._scroll);
  };

  private async _store(): Promise<void> {
    if (this._saving || !this._loose) return;
    this._saving = true;
    this._failed = false;
    try {
      await this.save!(saveEntry(this.schedule!, this._loose));
      this._letGo();
    } catch {
      this._failed = true;
    } finally {
      this._saving = false;
    }
  }

  // --- What it shows ----------------------------------------------------------------

  private _name(day: number): string {
    return dayName(this.hass, this.schedule!, day);
  }

  protected _text(span: Span): string {
    const text = `${clock(span.from)}–${clock(span.to)} ${periodLabel(this.hass, span)}`;
    return span.presence ? `${text}, ${localize(this.hass, "rs_presence")}` : text;
  }

  /** What stands in a block with room for it. */
  protected _content(period: Span): unknown {
    return html`<span class="limits">${limitIcons(this.hass, period, this.rows)}</span>`;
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
                ${this._blocks(day, editable.includes(day))}${this._loose?.original?.day === day ? this._renderLoose(day, this._loose.draft) : nothing}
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
      ${this._loose ? this._renderBar(this._loose) : nothing}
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
  private _isLoose(entry: Entry): boolean {
    const original = this._loose?.original;
    return !!original && isSame(entry, original);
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

  /**
   * Stays in the column it came from, moved over to its day: a touch ends for
   * good when the element it began on goes. Not for a keyboard or a screen
   * reader, which have the form.
   */
  private _renderLoose(home: number, draft: EntryDraft) {
    const days = scheduleDays(this.schedule!);
    const columns = days.indexOf(draft.days[0]) - days.indexOf(home);
    const over = `transform: translateX(calc((100% + ${GAP}px) * ${columns}));`;
    const top = px(draft.from);
    const bottom = px(draft.to);
    return html`<div class="loose ${draft.to - draft.from < LINES_MINUTES ? "short" : ""}" data-part="move" aria-hidden="true" style=${`${over} top: ${top}px; height: ${bottom - top}px; background: ${periodColor(draft)}`}>
        ${this._content(draft)}
      </div>
      <span class="end" data-part="from" aria-hidden="true" style=${`${over} top: ${Math.max(0, top - 22)}px`}></span>
      <span class="end last" data-part="to" aria-hidden="true" style=${`${over} top: ${Math.min(px(DAY_MINUTES) - 32, bottom - 10)}px`}></span>`;
  }

  private _renderBar(edit: EntryEdit) {
    const t = (key: StringKey) => localize(this.hass, key);
    const { draft } = edit;
    return html`<div class="bar" role="group" aria-label=${t("rs_edit")}>
      <div class="about" aria-live="polite">
        <b>${dayName(this.hass, this.schedule!, draft.days[0])}</b> ${clock(draft.from)}–${clock(draft.to)}
        ${this._failed
          ? html`<div class="error" role="alert">${t("rs_failed")}</div>`
          : !this._changed
            ? html`<div class="small">${t("sc_drag")}</div>`
            : overlaps(this.schedule!, edit)
              ? html`<div class="small">${t("rs_overlap")}</div>`
              : nothing}
      </div>
      <div class="buttons">
        <button ?disabled=${this._saving} @click=${() => this._letGo()}>${t("le_cancel")}</button>
        <button class="store" ?disabled=${this._saving || !this._changed} @click=${() => this._store()}>${t(this._saving ? "rs_saving" : "le_save")}</button>
      </div>
    </div>`;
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
    .short.short {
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
    /* A held finger takes the period, not its text. */
    .calendar {
      -webkit-user-select: none;
      user-select: none;
      -webkit-touch-callout: none;
    }
    /* The end of the day comes clear of the bar. */
    :host([dragging]) .calendar {
      padding-bottom: 130px;
    }
    .block.dimmed {
      opacity: 0.3;
    }
    .loose {
      position: absolute;
      left: 0;
      right: 0;
      z-index: 1;
      box-sizing: border-box;
      padding: 5px 8px;
      overflow: clip;
      border-radius: 8px;
      color: #fff;
      box-shadow:
        inset 0 0 0 2px var(--primary-text-color),
        0 4px 14px rgba(0, 0, 0, 0.45);
      cursor: grab;
      touch-action: none;
    }
    /* Large enough for a finger; the dot is on the edge of the period. */
    .end {
      position: absolute;
      left: 0;
      right: 0;
      z-index: 2;
      height: 32px;
      cursor: ns-resize;
      touch-action: none;
    }
    .end::after {
      content: "";
      position: absolute;
      top: 14px;
      left: calc(50% - 8px);
      box-sizing: border-box;
      width: 16px;
      height: 16px;
      border: 2px solid var(--surface);
      border-radius: 50%;
      background: var(--primary-text-color);
    }
    .end.last::after {
      top: 2px;
    }
    .bar {
      position: absolute;
      left: 12px;
      right: 12px;
      bottom: 12px;
      z-index: 5;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 16px;
      padding: 12px 12px 12px 16px;
      border-radius: 14px;
      background: color-mix(in srgb, var(--primary-text-color) 12%, var(--surface));
      box-shadow: 0 2px 14px rgba(0, 0, 0, 0.4);
    }
    .about {
      flex: 1 1 150px;
      font-variant-numeric: tabular-nums;
    }
    .about b {
      display: inline-block;
    }
    .about b::first-letter {
      text-transform: uppercase;
    }
    .small {
      margin-top: 2px;
      font-size: 12px;
      color: var(--secondary-text-color);
    }
    .error {
      margin-top: 2px;
      color: var(--error-color, #db4437);
    }
    .buttons {
      display: flex;
      gap: 8px;
      margin-inline-start: auto;
    }
    .buttons button {
      all: unset;
      touch-action: manipulation;
      box-sizing: border-box;
      min-height: 44px;
      padding: 0 16px;
      border-radius: 10px;
      font-weight: 700;
      text-align: center;
      background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .buttons .store {
      background: var(--lx-green);
      color: #fff;
    }
    .buttons button:disabled {
      opacity: 0.45;
      cursor: default;
    }
    .buttons button:focus-visible {
      outline: 2px solid var(--primary-color);
    }
  `, noTapZoom];
}

if (!customElements.get(SCHEDULE_TAG)) customElements.define(SCHEDULE_TAG, LoxoneRoomSchedule);
