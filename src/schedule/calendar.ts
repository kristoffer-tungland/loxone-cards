/**
 * The calendar of the schedule card: the room controller's, with every period
 * by itself. A period that is held comes loose: it can be dragged to another
 * time or day, or by its ends, and is stored with the button below.
 */

import { css, html, nothing, type PropertyValues } from "lit";

import { formatMinutes, localize, type StringKey } from "../localize";
import { noTapZoom } from "../no-tap-zoom";
import { DAY_MINUTES, dayEntries, scheduleDays, type Entry, type Period, type Schedule, type Span } from "../room-controller/schedule";
import { editEntry, editableDays, newEntry, overlaps, saveEntry, type DayData, type EntryDraft, type EntryEdit, type Gap } from "../room-controller/schedule-edit";
import { GAP, LoxoneRoomSchedule, clock, dayName, periodColor, px } from "../room-controller/schedule-view";
import type { HomeAssistant } from "../types";

export const BLOCK_CALENDAR_TAG = "loxone-schedule-calendar";

/** A value with its unit, as the sensor shows it. */
export type FormatValue = (value: number) => string;

/** "Active", or the value of an analog block. */
export const outputText = (hass: HomeAssistant | undefined, { value }: Period, format: FormatValue): string =>
  value === undefined ? localize(hass, "sc_active") : format(value);

export const newPeriod = (schedule: Schedule, value: number | undefined, gap?: Gap): EntryEdit =>
  newEntry(schedule, new Date(), gap, { mode: "output", temperature: null, ...(value === undefined ? {} : { value }) });

/** What is dragged: the whole period, or one of its ends. */
export type DragPart = "move" | "from" | "to";

/** A drag goes in steps of this many minutes, which is also the shortest period it leaves. */
const STEP = 15;

/** The period with its start (or its end) dragged to `minutes`, within the day. */
export function dragTo(draft: EntryDraft, part: DragPart, minutes: number, day: number): EntryDraft {
  const at = Math.round(minutes / STEP) * STEP;
  if (part === "from") return { ...draft, from: Math.max(0, Math.min(at, draft.to - STEP)) };
  if (part === "to") return { ...draft, to: Math.min(DAY_MINUTES, Math.max(at, draft.from + STEP)) };
  const length = draft.to - draft.from;
  const from = Math.max(0, Math.min(at, DAY_MINUTES - length));
  return { ...draft, from, to: from + length, days: [day] };
}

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

export class LoxoneScheduleCalendar extends LoxoneRoomSchedule {
  static properties = {
    ...LoxoneRoomSchedule.properties,
    format: { attribute: false },
    value: { attribute: false },
    save: { attribute: false },
    _loose: { state: true },
    _saving: { state: true },
    _failed: { state: true },
  };

  format: FormatValue = String;
  /** What a new period of an analog block starts with. */
  value?: number;
  /** Fails when the Miniserver does not store it. */
  save?: (days: DayData[]) => Promise<unknown>;
  /** The period that was taken loose, as it stands now. */
  private _loose: EntryEdit | null = null;
  private _saving = false;
  private _failed = false;
  private _press: Press | null = null;
  private _hold?: number;
  private _frame?: number;
  /** The click that follows a drag is not a tap. */
  private _swallow = false;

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

  protected _isLoose(entry: Entry): boolean {
    const original = this._loose?.original;
    return !!original && isSame(entry, original);
  }

  /** Every period by itself, and nothing in the gaps but room for a new one. */
  protected _blocks(day: number, editable: boolean): unknown {
    const blocks = dayEntries(this.schedule!, day).map((span) => {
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
    return html`${blocks}${this._loose?.original?.day === day ? this._renderLoose(day, this._loose.draft) : nothing}`;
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
    return html`<div class="loose" data-part="move" aria-hidden="true" style=${`${over} top: ${top}px; height: ${bottom - top}px; background: ${periodColor(draft)}`}>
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

  protected render() {
    return html`${super.render()}${this._loose && this.schedule ? this._renderBar(this._loose) : nothing}`;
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
        padding: 5px 4px;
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
    `,
    noTapZoom,
  ];
}

if (!customElements.get(BLOCK_CALENDAR_TAG)) customElements.define(BLOCK_CALENDAR_TAG, LoxoneScheduleCalendar);
