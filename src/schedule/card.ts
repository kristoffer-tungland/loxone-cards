import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { ActivityLog, activityLogStyles } from "../activity-log/log";
import { ControlNotes, notesStyles } from "../notes/notes";
import { domainOf, formatState, type ServiceCall } from "../control/model";
import { Dialog, dialogButton, dialogPageChanged, type DialogContent, type DialogPage } from "../dialog/dialog";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { GridSnapper } from "../grid";
import { formatNumber, formatTime, formatUntil, localize, type StringKey } from "../localize";
import { composeName, type NameConfig } from "../name";
import { noTapZoom } from "../no-tap-zoom";
import { Pager, pagerStyles } from "../pager";
import { toLocalInput, tomorrowAt } from "../room-controller/model";
import { DAY_MINUTES, type Entry } from "../room-controller/schedule";
import { editableDays, type DayData, type EntryEdit } from "../room-controller/schedule-edit";
import "../room-controller/schedule-modes";
import { clock, dayName, type CalendarPosition } from "../room-controller/schedule-view";
import { iconStyles } from "../icon-size";
import { entityIcon } from "../loxone-icon";
import { RowSize, rowSizeStyles } from "../row-size";
import type { HassEntityState, HomeAssistant, LovelaceCardConfig } from "../types";
import { BLOCK_CALENDAR_TAG, type LoxoneScheduleCalendar } from "./calendar";
import {
  activateCall,
  IN_OWN_WORDS,
  blockStatus,
  blockView,
  isScheduleBlock,
  lockAt,
  modesCall,
  readBlockSchedule,
  shortStatus,
  specialModes,
  startTimerCall,
  stopTimerCall,
  withWeekdays,
  type BlockView,
} from "./model";
import { BLOCK_LIST_TAG, type LoxoneScheduleList } from "./pages";

export const SC_CARD_TAG = "loxone-schedule-card";
export const SC_EDITOR_TAG = "loxone-schedule-card-editor";

/** The line for now moves on. */
const REFRESH_MS = 30_000;
/** How long the Miniserver may take to report new operating modes. */
const CONFIRM_MS = 10_000;

export interface ScheduleCardConfig extends LovelaceCardConfig {
  entity?: string;
  /** A string or composed parts, like the built-in cards (default: the entity's name). */
  name?: NameConfig;
  layout?: "full" | "tile" | "row";
  /** Full layout: the buttons for activation and the timer (default). */
  controls?: boolean;
  /** Accepted for existing dashboards. PyLoxone cannot fetch a log for this control, so there is no button. */
  activity_log?: boolean;
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
}

/** The pages behind "Periods": the calendar or the list, and from there the modes or the form. */
type View = "calendar" | "list";
type Page = View | "modes" | EntryEdit;

export class LoxoneScheduleCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _timer: { state: true },
    _page: { state: true },
    _day: { state: true },
    _removing: { state: true },
    _failed: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view). */
  layout?: string;
  private _config?: ScheduleCardConfig;
  /** The open form for a timer: its output, and the value of the date and time field. */
  private _timer: { value: number; end: string; invalid: boolean } | null = null;
  private _page: Page | null = null;
  /** Where the modes and the form go back to. */
  private _from: View = "calendar";
  /** Where the calendar was scrolled to, and the operating mode of the list; null for today. */
  private _calendarAt: CalendarPosition | null = null;
  private _day: number | null = null;
  /** The bin of the list is on. */
  private _removing = false;
  /** The last command was refused. */
  private _failed = false;
  private _refreshTimer?: number;
  readonly log = new ActivityLog(this, () => (this._config?.activity_log === false ? undefined : this._config?.entity));
  private _notes = new ControlNotes(this, () => (this._config?.layout === "full" ? this._config.entity : undefined));
  private _grid = new GridSnapper(this);
  private _full = new FullCard(this);
  private _pager = new Pager(this, { card: "ha-card.full", body: ".full-body", items: ".today, .button, .panel, .error, .link, .control-note" });
  private _dialog = new Dialog(this, "schedule-pages", () => {
    this._page = null;
    this._removing = false;
  });

  constructor() {
    super();
    new RowSize(this);
  }

  static getConfigElement(): HTMLElement {
    return document.createElement(SC_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): ScheduleCardConfig {
    const entity = Object.values(hass.states).find((item) => isScheduleBlock(hass, item))?.entity_id;
    return { type: `custom:${SC_CARD_TAG}`, ...(entity ? { entity } : {}) };
  }

  setConfig(config: ScheduleCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && domainOf(String(config.entity)) !== "sensor") {
      throw new Error("'entity' must be a sensor entity");
    }
    if (config.entity !== this._config?.entity) {
      this._timer = null;
      this._page = null;
      this._failed = false;
    }
    this._config = { layout: "full", ...config };
  }

  getCardSize(): number {
    return { full: 6, tile: 2, row: 1 }[this._config?.layout ?? "full"] ?? 6;
  }

  getGridOptions() {
    switch (this._config?.layout) {
      case "row":
        return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
      case "tile":
        return { columns: 6, rows: 2, min_columns: 3, min_rows: 1 };
      default:
        return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
    }
  }

  connectedCallback(): void {
    super.connectedCallback();
    this._refreshTimer = window.setInterval(() => this.requestUpdate(), REFRESH_MS);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._refreshTimer);
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || !changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    if (old.formatEntityState !== this.hass.formatEntityState || old.services !== this.hass.services) return true;
    const id = this._config?.entity;
    return !!id && old.states[id] !== this.hass.states[id];
  }

  protected updated(): void {
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    this.toggleAttribute("fills-dialog", this.hasAttribute("in-dialog") && this._page === "calendar");
    this._grid.update(
      this.renderRoot.querySelector<HTMLElement>("ha-card.full"),
      this.renderRoot.querySelector<HTMLElement>(".full-body"),
    );
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  /** The card tells about an error itself. */
  private async _send(call: ServiceCall): Promise<void> {
    await this.hass!.callService!(call.domain, call.service, call.data, undefined, false);
  }

  private async _call(call: ServiceCall): Promise<void> {
    this._failed = false;
    try {
      await this._send(call);
    } catch {
      this._failed = true;
    }
  }

  private _moreInfo = (): void => {
    this.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId: this._config!.entity }, bubbles: true, composed: true }),
    );
  };

  /** A tap on a small layout: the full card, or Home Assistant's dialog. */
  private _openFull(name: string): void {
    if (this._config!.opens === "more-info") this._moreInfo();
    else this._full.open(this._config!, this._config!.entity, name);
  }

  private _stateObj(): HassEntityState | undefined {
    return this.hass?.states[this._config?.entity ?? ""];
  }

  private _format = (value: number): string => {
    const text = formatNumber(this.hass, value, Math.min(3, (String(value).split(".")[1] ?? "").length));
    const unit = this._unit();
    return unit ? `${text} ${unit}` : text;
  };

  private _unit(): string {
    return String(this._stateObj()?.attributes.unit_of_measurement ?? "");
  }

  private _status(stateObj: HassEntityState, view: BlockView, status = blockStatus(view)): string {
    let value = formatState(this.hass!, stateObj);
    if (!status || status.key === "value") return value;
    let key: StringKey = status.key;
    if (status.key in IN_OWN_WORDS) {
      const [other, state] = IN_OWN_WORDS[status.key as keyof typeof IN_OWN_WORDS];
      const name = view.names[state];
      if (name) {
        if (!other) return name;
        [key, value] = [other, name];
      }
    }
    if ("until" in status) {
      const time = typeof status.until === "number" ? clock(status.until) : formatUntil(this.hass, status.until);
      return this._t(key, { value, time });
    }
    return "from" in status ? this._t(key, { value, from: clock(status.from), to: clock(status.to) }) : this._t(key);
  }

  // --- Pages --------------------------------------------------------------------

  private _go(page: Page | null): void {
    if (page === "calendar" || page === "list") this._from = page;
    this._page = page;
    this._removing = false;
    if (this.hasAttribute("in-dialog")) dialogPageChanged(this);
    else if (page) this._dialog.focus();
    else this._dialog.close();
  }

  private _openPeriods = (): void => {
    this._calendarAt = null;
    this._day = null;
    this._go("calendar");
    if (!this.hasAttribute("in-dialog")) this._dialog.open();
  };

  private _toggleRemoving = (): void => {
    this._removing = !this._removing;
    if (this.hasAttribute("in-dialog")) dialogPageChanged(this);
  };

  private _pageBack = (): void => {
    this._go(this._page === "calendar" || this._page === "list" ? null : this._from);
  };

  private _calendar = () => this.shadowRoot?.querySelector<LoxoneScheduleCalendar>(BLOCK_CALENDAR_TAG);
  private _list = () => this.shadowRoot?.querySelector<LoxoneScheduleList>(BLOCK_LIST_TAG);

  private _leaveCalendar(page: Page): void {
    this._calendarAt = this._calendar()?.position() ?? this._calendarAt;
    this._go(page);
  }

  /** Null while the card shows itself. */
  private _pageContent(view: BlockView): Omit<DialogContent, "back"> | null {
    const { _page: page } = this;
    const { schedule } = view;
    if (!page || !schedule) return null;
    const editable = view.canEdit && editableDays(schedule).length > 0;
    const value = view.analog ? (view.value ?? schedule.fallback.value ?? 0) : undefined;
    const edit = (ev: CustomEvent<{ edit: EntryEdit }>) => this._leaveCalendar(ev.detail.edit);
    if (page === "calendar") {
      return {
        title: this._t("sc_periods"),
        actions: html`${view.canSetModes ? dialogButton("mdi:cog-outline", this._t("rs_modes"), () => this._leaveCalendar("modes")) : nothing}
        ${editable ? dialogButton("mdi:plus", this._t("rs_new"), () => this._calendar()?.startEdit()) : nothing}
        ${dialogButton("mdi:menu", this._t("sc_list"), () => this._leaveCalendar("list"))}`,
        body: html`<loxone-schedule-calendar
          fills-dialog
          .hass=${this.hass}
          .schedule=${schedule}
          .editable=${editable}
          .at=${this._calendarAt}
          .format=${this._format}
          .on=${view.names.on}
          .value=${value}
          .save=${editable ? this._store : undefined}
          @edit-entry=${edit}
        ></loxone-schedule-calendar>`,
      };
    }
    if (page === "list") {
      return {
        title: this._t("sc_periods"),
        actions: html`${editable ? dialogButton("mdi:plus", this._t("rs_new"), () => this._list()?.startEdit()) : nothing}
        ${dialogButton("mdi:calendar-week", this._t("sc_calendar"), () => this._go("calendar"))}
        ${editable ? dialogButton("mdi:delete-outline", this._t("sc_delete"), this._toggleRemoving, this._removing) : nothing}`,
        body: html`<loxone-schedule-list
          .hass=${this.hass}
          .schedule=${schedule}
          .editable=${editable}
          .day=${this._day}
          .format=${this._format}
          .on=${view.names.on}
          .value=${value}
          .removing=${this._removing}
          .save=${this._store}
          @choose-day=${(ev: CustomEvent<number>) => (this._day = ev.detail)}
          @edit-entry=${edit}
        ></loxone-schedule-list>`,
      };
    }
    if (page === "modes") {
      return {
        title: this._t("rs_modes"),
        body: html`<loxone-room-schedule-modes .hass=${this.hass} .schedule=${schedule} .save=${this._saveModes}></loxone-room-schedule-modes>`,
      };
    }
    return {
      title: this._t(page.original ? "rs_edit" : "rs_new"),
      body: html`<loxone-schedule-form
        ?dark=${this.hass?.themes?.darkMode ?? false}
        .hass=${this.hass}
        .schedule=${schedule}
        .unit=${this._unit()}
        .edit=${page}
        .save=${this._savePeriod}
      ></loxone-schedule-form>`,
    };
  }

  /** In the dialog around the card. */
  dialogPage(): DialogPage | undefined {
    const stateObj = this._stateObj();
    const content = stateObj ? this._pageContent(blockView(this.hass!, stateObj)) : null;
    return content ? { title: content.title, actions: content.actions, back: this._pageBack } : undefined;
  }

  private _renderPages(view: BlockView) {
    const content = this._pageContent(view);
    if (!content) return nothing;
    const main = this._page === "calendar" || this._page === "list";
    return this._dialog.template({
      ...content,
      back: main ? undefined : this._pageBack,
      body: html`<div class="lx-dialog-body ${this._page === "calendar" ? "" : "page"}">${content.body}</div>`,
    });
  }

  // --- Changes to the schedule ----------------------------------------------------

  /** Resolves once Home Assistant shows it: Loxone's own command has no answer. */
  private async _reported(done: () => boolean, timeout = CONFIRM_MS): Promise<void> {
    const end = Date.now() + timeout;
    while (!done()) {
      if (Date.now() > end) throw new Error("Not confirmed");
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }
  }

  private _schedule = () => readBlockSchedule(this._stateObj()?.attributes ?? {});

  private async _sendModes(modes: number[]): Promise<void> {
    await this._send(modesCall(this._config!.entity!, modes));
    const wanted = withWeekdays(modes).join();
    await this._reported(() => this._schedule()?.modes.map((mode) => mode.id).join() === wanted);
  }

  private _store = async (days: DayData[]): Promise<void> => {
    const schedule = this._schedule();
    // The block takes periods only for the modes it has: a new one goes first, as in the app.
    const added = days.map((day) => day.mode).filter((id) => schedule?.others.some((mode) => mode.id === id));
    if (added.length) await this._sendModes([...added, ...specialModes(schedule!)]);
    await this._send({ domain: "loxone", service: "daytimer_set_schedule", data: { entity_id: this._config!.entity, days } });
  };

  /** Goes back once the Miniserver has it, unless the page was left. */
  private _savePeriod = async (days: DayData[]): Promise<void> => {
    const page = this._page;
    await this._store(days);
    if (page && this._page === page) this._go(this._from);
  };

  private _saveModes = async (modes: number[]): Promise<void> => {
    const gone = specialModes(this._schedule()!).filter((id) => !modes.includes(id));
    const left = () => gone.filter((id) => this._schedule()?.entries.some((entry) => entry.day === id));
    await this._sendModes(modes);
    // A mode that goes takes its periods along; the Miniserver may tell a moment later, or keep them.
    await this._reported(() => !left().length, 2000).catch(() => this._store(left().map((mode) => ({ mode, entries: [] }))));
    if (this._page === "modes") this._go(this._from);
  };

  // --- The card -------------------------------------------------------------------

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const { entity, layout } = this._config;
    const stateObj = this._stateObj();
    if (!entity || !stateObj) {
      return html`<ha-card
        ><div class="missing">${entity ? `${this._t("cc_missing")}: ${entity}` : this._t("sc_missing")}</div></ha-card
      >`;
    }
    const view = blockView(this.hass, stateObj);
    const name = composeName(this.hass, entity, this._config.name, () =>
      String(stateObj.attributes.friendly_name ?? entity),
    );
    if (layout === "tile" || layout === "row") return this._renderSmall(stateObj, view, name, layout);
    const page = this.hasAttribute("in-dialog") ? this._pageContent(view) : null;
    if (page) return html`<ha-card class=${this._page === "calendar" ? "calendar-page" : "page"}>${page.body}</ha-card>`;
    return this._renderFull(stateObj, view, name);
  }

  private _icon(stateObj: HassEntityState, on: boolean) {
    const cls = `icon ${on ? "on" : ""}`;
    return entityIcon(this.hass, stateObj, cls, html`<ha-icon class=${cls} icon="mdi:calendar-month-outline"></ha-icon>`);
  }

  /** A timer runs, or the period waits to be activated. */
  private _badge(view: BlockView): string | null {
    return view.timer ? "mdi:timer-outline" : view.needsActivation ? "mdi:lock-outline" : null;
  }

  private _renderFull(stateObj: HassEntityState, view: BlockView, name: string) {
    const id = stateObj.entity_id;
    const controls = this._config!.controls !== false;
    const badge = this._badge(view);
    return html`
      <ha-card
        class="full ${view.available ? "" : "unavailable"}"
        @pointerdown=${this._pager.pointerdown}
        @pointerup=${this._pager.pointerup}
        @click=${this._pager.click}
      >
        <div class="full-body">
          <div class="top">
            <button class="header" @click=${this._moreInfo}>${name}</button>
            ${this.log.button(name)}
          </div>
          ${stateObj.attributes.room ? html`<div class="small room">${stateObj.attributes.room}</div>` : nothing}
          <button class="picture round" aria-label=${name} @click=${this._moreInfo}>
            ${this._icon(stateObj, view.on)}
            ${badge ? html`<span class="badge"><ha-icon icon=${badge}></ha-icon></span>` : nothing}
          </button>
          <div class="main" role="status">${this._status(stateObj, view)}</div>
          <div class="list">
            ${view.timer ? html`<div class="today note">${this._t("sc_timer_active")}</div>` : view.schedule ? this._renderToday(view) : nothing}
            ${controls && view.needsActivation && !view.timer && view.canActivate
              ? html`<button class="button" @click=${() => this._call(activateCall(id))}><span class="caption">${this._t("sc_activate")}</span></button>`
              : nothing}
            ${controls && view.canTimer ? this._renderTimer(id, view) : nothing}
            ${this._failed ? html`<div class="error" role="alert">${this._t("sc_failed")}</div>` : nothing}
            ${view.schedule
              ? html`<button class="link" aria-haspopup="dialog" @click=${this._openPeriods}>
                  <span>${this._t("sc_periods")}</span><ha-icon icon="mdi:chevron-right"></ha-icon>
                </button>`
              : nothing}
          </div>
          ${this._notes.template()}
        </div>
        ${this._pager.template()}
      </ha-card>
      ${this.log.template()} ${this.hasAttribute("in-dialog") ? nothing : this._renderPages(view)}
    `;
  }

  /** The day from 00 to 24: green, or orange with a padlock where activation is needed. */
  private _renderToday(view: BlockView) {
    const schedule = view.schedule!;
    const date = new Date();
    const now = date.getHours() * 60 + date.getMinutes();
    const at = (minutes: number) => `${(minutes / DAY_MINUTES) * 100}%`;
    const text = (entry: Entry) =>
      [`${clock(entry.from)}–${clock(entry.to)}`, entry.value === undefined ? "" : this._format(entry.value), entry.presence ? this._t("sc_needs") : ""]
        .filter(Boolean)
        .join(", ");
    const mode = schedule.active === null ? "" : dayName(this.hass, schedule, schedule.active);
    // Nothing is known about the day until Loxone tells which mode applies.
    const none = schedule.active === null ? "" : this._t("sc_no_periods");
    const about = view.today.length ? view.today.map(text).join("; ") : none;
    return html`<button class="today" aria-haspopup="dialog" aria-label=${`${mode}: ${about}. ${this._t("sc_periods")}`} @click=${this._openPeriods}>
      <div class="hours">${[0, 6, 12, 18, 24].map((hour) => html`<span style=${`left: ${at(hour * 60)}`}>${String(hour).padStart(2, "0")}</span>`)}</div>
      <div class="day">
        ${Array.from({ length: 25 }, (_, hour) => html`<span class="tick ${hour % 3 ? "" : "third"}" style=${`left: ${at(hour * 60)}`}></span>`)}
        ${view.today.map((entry) => {
          const waits = entry.presence && !(entry === view.current && view.on && !view.needsActivation);
          const running = entry === view.current && !waits && !view.reset;
          return html`<span
            class="period ${running ? "running" : ""} ${waits ? "waits" : ""}"
            style=${`left: ${at(entry.from)}; width: ${at(entry.to - entry.from)}`}
            title=${text(entry)}
          ></span>
          ${waits ? html`<span class="lock" style=${`left: ${at(lockAt(entry, now))}`}><ha-icon icon="mdi:lock-outline"></ha-icon></span>` : nothing}`;
        })}
        <span class="now" style=${`left: ${at(now)}`}></span>
      </div>
      <div class="mode">${mode}${view.today.length || !none ? nothing : html`<span class="small"> · ${none}</span>`}</div>
    </button>`;
  }

  private _renderTimer(id: string, view: BlockView) {
    if (view.timer) {
      return html`<button class="button" @click=${() => this._call(stopTimerCall(id))}><span class="caption">${this._t("sc_stop_timer")}</span></button>`;
    }
    const open = this._timer !== null;
    const start = () => {
      // An hour, switched on, as the app proposes.
      this._timer = { value: view.analog ? (view.value ?? 0) : 1, end: toLocalInput(new Date(Date.now() + 3_600_000)), invalid: false };
    };
    return html`<button class="button" aria-expanded=${open ? "true" : "false"} @click=${() => (open ? (this._timer = null) : start())}>
        <span class="caption">${this._t("sc_start_timer")}</span>
      </button>
      ${open ? this._renderTimerForm(id, view) : nothing}`;
  }

  private _renderTimerForm(id: string, view: BlockView) {
    const timer = this._timer!;
    const change = (part: Partial<typeof timer>) => (this._timer = { ...timer, invalid: false, ...part });
    const now = new Date();
    const tomorrow = tomorrowAt(now, 6);
    const quick = (label: string, at: () => Date) =>
      html`<button class="chip" @click=${() => change({ end: toLocalInput(at()) })}>${label}</button>`;
    const inHours = (hours: number) => () => new Date(Date.now() + hours * 3_600_000);
    const output = (value: number, label: StringKey) =>
      html`<button class="chip ${timer.value === value ? "current" : ""}" aria-pressed=${timer.value === value ? "true" : "false"} @click=${() => change({ value })}>
        ${view.names[value ? "on" : "off"] ?? this._t(label)}
      </button>`;
    const send = () => {
      // An emptied field has no valid date.
      const call = startTimerCall(id, timer.value, new Date(timer.end));
      this._timer = call ? null : { ...timer, invalid: true };
      if (call) void this._call(call);
    };
    return html`<div class="panel">
      ${view.analog
        ? html`<label class="line">
            <span>${this._t("sc_value")}${this._unit() ? ` (${this._unit()})` : ""}</span>
            <input
              type="number"
              step="any"
              .value=${String(timer.value)}
              @change=${(ev: Event) => {
                const field = ev.target as HTMLInputElement;
                if (Number.isFinite(field.valueAsNumber)) change({ value: field.valueAsNumber });
                else field.value = String(timer.value);
              }}
            />
          </label>`
        : html`<div class="chips" role="group" aria-label=${this._t("sc_output")}>${output(1, "sc_active")} ${output(0, "sc_inactive")}</div>`}
      <div class="chips">
        ${quick(this._t("rm_hours", { hours: 1 }), inHours(1))} ${quick(this._t("rm_hours", { hours: 3 }), inHours(3))}
        ${quick(this._t("rm_tomorrow", { time: formatTime(this.hass, tomorrow) }), () => tomorrow)}
      </div>
      <label class="line">
        <span>${this._t("rm_end")}</span>
        <input
          type="datetime-local"
          aria-invalid=${timer.invalid ? "true" : "false"}
          min=${toLocalInput(now)}
          .value=${timer.end}
          @change=${(ev: Event) => change({ end: (ev.target as HTMLInputElement).value })}
        />
      </label>
      ${timer.invalid ? html`<div class="error" role="alert">${this._t("rm_past")}</div>` : nothing}
      <button class="confirm" @click=${send}>${this._t("rm_start")}</button>
    </div>`;
  }

  private _renderSmall(stateObj: HassEntityState, view: BlockView, name: string, layout: "tile" | "row") {
    const status = this._status(stateObj, view, shortStatus(blockStatus(view)));
    const icon = this._icon(stateObj, view.on);
    const badge = this._badge(view);
    const mark = badge ? html`<ha-icon class="mark" icon=${badge}></ha-icon>` : nothing;
    return html`
      <ha-card
        class="${layout} ${view.available ? "" : "unavailable"}"
        tabindex="0"
        @click=${() => this._openFull(name)}
        @keydown=${(ev: KeyboardEvent) => {
          if (ev.target !== ev.currentTarget || (ev.key !== "Enter" && ev.key !== " ")) return;
          ev.preventDefault();
          this._openFull(name);
        }}
      >
        ${layout === "tile"
          ? html`<div class="head">${icon}<span class="corner">${mark}<span class="small">${name}</span></span></div>
              <span class="main">${status}</span>`
          : html`${icon}
              <div class="text">
                <span class="small">${name}</span>
                <span class="main">${status}</span>
              </div>
              ${mark}`}
      </ha-card>
      ${this._full.template()}
    `;
  }

  static styles = [
    css`
      :host {
        display: block;
        height: 100%;
        --lx-green: #69c350;
        --lx-orange: #f5862b;
        --lx-surface: var(--secondary-background-color, rgba(127, 127, 127, 0.18));
        --lx-schedule: #ec68d6;
        --lx-critical: var(--error-color);
        --lx-control-bg: rgba(0, 0, 0, 0.3);
      }
      :host([light-theme]) {
        --lx-schedule: #c93fb2;
        --lx-control-bg: rgba(0, 0, 0, 0.08);
      }
      ha-card {
        box-sizing: border-box;
        height: 100%;
        overflow: hidden;
      }
      ha-card:focus-visible,
      button:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .unavailable .icon,
      .unavailable .main {
        opacity: 0.5;
      }
      .small,
      .main,
      .header,
      .caption {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
        max-width: 100%;
      }
      .small {
        font-size: 0.85em;
        color: var(--secondary-text-color);
      }
      .main {
        font-weight: 700;
        color: var(--primary-text-color);
      }
      .icon {
        color: var(--secondary-text-color);
      }
      .icon.on {
        color: var(--lx-schedule);
      }

      /* Full: as in the app, all under each other. */
      .full {
        container-type: inline-size;
        padding: 12px 16px 14px;
      }
      .full-body {
        display: flow-root;
      }
      .header,
      .picture,
      .button,
      .link,
      :where(button.today),
      .chip,
      .confirm {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .top {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .header {
        flex: 1;
        min-width: 0;
        min-height: 36px;
        line-height: 36px;
        font-size: 1.15em;
      }
      .picture {
        position: relative;
      }
      .room {
        text-align: center;
      }
      .badge {
        position: absolute;
        right: -6px;
        bottom: -6px;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 40px;
        height: 40px;
        box-sizing: border-box;
        border: 3px solid var(--lx-dialog-surface, var(--ha-card-background, var(--card-background-color)));
        border-radius: 50%;
        background: var(--lx-surface);
        color: var(--lx-orange);
        --mdc-icon-size: 22px;
      }
      .full .main {
        margin: 12px 0 14px;
        text-align: center;
        white-space: normal;
        font-size: 1.15em;
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .button {
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 0;
        min-height: 48px;
        padding: 0 10px;
        border-radius: 10px;
        background: var(--lx-control-bg);
        color: var(--primary-text-color);
      }
      .button:active {
        background: color-mix(in srgb, var(--lx-schedule) 30%, transparent);
      }
      /* Long words on two lines rather than cut off. */
      .caption {
        padding: 6px 0;
        font-weight: 600;
        line-height: 1.2;
        text-align: center;
        white-space: normal;
        hyphens: auto;
        overflow-wrap: anywhere;
      }
      .link,
      .today {
        border-radius: 10px;
        background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
      }
      .link {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: 48px;
        padding: 0 10px 0 14px;
      }
      .link ha-icon {
        color: var(--secondary-text-color);
      }
      .today {
        display: block;
        padding: 10px 22px 12px;
      }
      button.today:focus-visible {
        outline: 2px solid var(--primary-color);
      }
      .note {
        padding: 14px;
        text-align: center;
        color: var(--secondary-text-color);
      }
      .hours {
        position: relative;
        height: 22px;
        font-size: 0.85em;
        color: var(--secondary-text-color);
        font-variant-numeric: tabular-nums;
      }
      .hours span {
        position: absolute;
        transform: translateX(-50%);
      }
      .day {
        position: relative;
        height: 44px;
      }
      .day > span {
        position: absolute;
        bottom: 0;
      }
      .tick {
        width: 1px;
        height: 36px;
        background: color-mix(in srgb, var(--primary-text-color) 28%, transparent);
      }
      .tick.third {
        height: 40px;
        background: color-mix(in srgb, var(--primary-text-color) 60%, transparent);
      }
      .period {
        --tone: var(--lx-green);
        box-sizing: border-box;
        min-width: 3px;
        height: 30px;
        border-radius: 7px 7px 0 0;
        border-bottom: 3px solid var(--tone);
        background: color-mix(in srgb, var(--tone) 22%, transparent);
      }
      .period.waits {
        --tone: var(--lx-orange);
      }
      .period.running {
        background: var(--tone);
      }
      .lock {
        z-index: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        margin: 0 0 14px -12px;
        border-radius: 50%;
        background: var(--lx-orange);
        color: #fff;
        --mdc-icon-size: 15px;
      }
      .day > .now {
        z-index: 2;
        width: 2px;
        height: 44px;
        margin-left: -1px;
        background: var(--primary-text-color);
      }
      .mode {
        min-height: 1.5em;
        margin-top: 10px;
        text-align: center;
      }
      .mode::first-letter {
        text-transform: uppercase;
      }
      .calendar-page {
        padding: 0;
      }
      .page {
        box-sizing: border-box;
        padding: 4px 16px 24px;
      }
      .chip.current {
        background: color-mix(in srgb, var(--lx-schedule) 30%, transparent);
      }
      .mark {
        flex: none;
        --mdc-icon-size: 16px;
        color: var(--lx-orange);
      }
      .corner {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
      }
      .panel {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .chip {
        flex: 1 1 auto;
        padding: 7px 8px;
        border-radius: 8px;
        background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
        text-align: center;
        white-space: nowrap;
        font-size: 0.9em;
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 10px;
      }
      input {
        min-width: 0;
        max-width: 100%;
        box-sizing: border-box;
        padding: 7px 8px;
        border-radius: 8px;
        border: 1px solid var(--divider-color);
        background: var(--lx-control-bg);
        color: inherit;
        font: inherit;
        color-scheme: dark;
      }
      :host([light-theme]) input {
        color-scheme: light;
      }
      input[aria-invalid="true"] {
        border-color: var(--lx-critical);
      }
      .error {
        font-size: 0.85em;
        color: var(--lx-critical);
      }
      .confirm {
        padding: 10px;
        border-radius: 8px;
        background: var(--lx-green);
        color: #000;
        font-weight: 600;
        text-align: center;
      }
      /* The dialog has the name and the log button. */
      :host([in-dialog]) .top {
        display: none;
      }
      :host([in-dialog]) .full .main {
        margin: 20px 0 24px;
      }
      :host([in-dialog]) .button {
        min-height: 56px;
      }
      :host([paged]) .full {
        padding: 8px 16px;
      }
      :host([paged]) .picture {
        display: none;
      }
      :host([paged]) .full .main {
        margin: 4px 0 8px;
      }

      .tile,
      .row {
        display: flex;
        cursor: pointer;
      }
      .tile {
        flex-direction: column;
        justify-content: space-between;
        gap: 2px;
        padding: 10px 12px;
      }
      .tile .main {
        flex: none;
      }
      .head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        min-height: var(--lx-icon);
        flex: none;
      }
      .row {
        align-items: center;
        gap: 12px;
        padding: 0 8px 0 14px;
      }
      .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .missing {
        padding: 16px;
        color: var(--secondary-text-color);
      }
    `,
    rowSizeStyles,
    iconStyles,
    css`
      /* The smallest row shows the name; the icon's colour tells the state. */
      :host([row-size="xs"]) .row .mark,
      :host([row-size="xs"]) .row .main {
        display: none;
      }
    `,
    pagerStyles,
    notesStyles,
    activityLogStyles,
    fullCardStyles,
    noTapZoom,
  ];
}
