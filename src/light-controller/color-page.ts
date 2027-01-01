/**
 * The page for the colour of one light circuit, or of all of them, as in the
 * Loxone app: white, colours, a sequence of colours, and the daylight. The
 * light follows at once; the cross puts back what it had.
 */

import { css, html, nothing, svg, type ReactiveController } from "lit";
import { live } from "lit/directives/live.js";

import type { ServiceCall } from "../control/model";
import type { DialogHost } from "../dialog/dialog";
import { localize, type StringKey } from "../localize";
import type { HassEntityState } from "../types";
import {
  COLD,
  COLORS,
  KELVIN_STEP,
  LAST_INTERVAL,
  MASTER,
  MAX_SEQUENCE,
  MIN_SEQUENCE,
  SEQUENCES,
  WARM,
  WHITES,
  clock,
  colorName,
  colorText,
  cssOf,
  daylightCall,
  daylightConfig,
  daylightKey,
  duration,
  favourites,
  hexToHsv,
  intervalAt,
  intervalIndex,
  kelvinCall,
  parseColor,
  restoreCalls,
  running,
  savedSequences,
  sequenceCall,
  sequenceKey,
  setsKelvin,
  startDaylightCall,
  storeFavourites,
  storeSequences,
  stripes,
  toHex,
  toMinutes,
  withBrightness,
  withKelvin,
  type Daylight,
  type LoxoneColor,
  type Sequence,
} from "./colors";
import type { LightView } from "./model";
import { renderSwitch } from "./switch";

type Tab = "white" | "color" | "sequence" | "daylight";

const START: Sequence = { interval: 7, colors: ["hsv(0,100,100)", "hsv(60,100,100)", "hsv(240,100,100)"] };
/** What was set here stands until the light has had time to report back. */
const SETTLE_MS = 2000;
/** A press this near a colour of the sequence, in pixels, takes that one. */
const NEAR = 22;

const TABS: Record<Tab, StringKey> = { white: "lc_white", color: "lc_colors", sequence: "lc_sequence", daylight: "lc_daylight" };

/** The light's colour now, in Loxone's terms; null when it tells none. */
export function colorOf({ color, brightness }: LightView): LoxoneColor | null {
  const level = brightness ?? 0;
  if (color.white) return color.kelvin ? { mode: "white", kelvin: color.kelvin, brightness: level } : null;
  return color.hsColor ? { mode: "color", hue: color.hsColor[0], saturation: color.hsColor[1], brightness: level } : null;
}

/** Hue from left to right, white at the top. */
export function colorAt(x: number, y: number, width: number, height: number): { hue: number; saturation: number } {
  const part = (value: number, of: number) => Math.min(1, Math.max(0, of ? value / of : 0));
  return { hue: Math.min(359, Math.round(part(x, width) * 360)), saturation: Math.round(part(y, height) * 100) };
}

/** Swaps the colour at `index` with its neighbour. */
export function moved(colors: string[], index: number, by: 1 | -1): string[] {
  const to = index + by;
  if (to < 0 || to >= colors.length) return colors;
  const next = [...colors];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export interface ColorPageOptions {
  /** The lighting controller. */
  entity: () => string;
  /** One of its circuits, or `MASTER`. */
  view: (id: string) => LightView | undefined;
  /** Changes that light, with the data of `light.turn_on`. */
  set: (id: string, data: Record<string, unknown>) => void;
  call: (call: ServiceCall) => void;
  /** A sequence or the daylight was started on that light. */
  started: () => void;
  /** Leaves the page. */
  close: () => void;
  /** It shows another page: the daylight of the room, or the colour again. */
  turned: () => void;
}

export class ColorPage implements ReactiveController {
  private id: string | null = null;
  private tab: Tab | null = null;
  /** While dragged, and until the light reports back. */
  private color: LoxoneColor | null = null;
  private level: number | null = null;
  private timer?: number;
  /** The sequence as put together here. */
  private draft: Sequence | null = null;
  /** The colour of the sequence that is changed. */
  private at = 0;
  /** What was saved can be removed. */
  private removing = false;
  /** What was sent last from here; the light tells it a little later. */
  private sent: "color" | "sequence" | "daylight" | null = null;
  /** Puts the light back to how it was when the page was opened. */
  private undo: (() => void) | null = null;
  /** The page for the daylight of the whole room is open. */
  private room = false;
  /** Times of day chosen here, until the controller reports them. */
  private daylight: (Daylight & { over: unknown }) | null = null;

  constructor(
    private readonly host: DialogHost,
    private readonly options: ColorPageOptions,
  ) {
    host.addController(this);
  }

  hostDisconnected(): void {
    window.clearTimeout(this.timer);
  }

  /** The light the page is for. */
  get light(): string | null {
    return this.id;
  }

  /** With no light: closes the page. */
  open(id: string | null): void {
    window.clearTimeout(this.timer);
    this.id = id;
    this.tab = this.color = this.level = this.draft = this.daylight = this.sent = null;
    this.at = 0;
    this.removing = this.room = false;
    this.undo = id ? this.restore(id) : null;
  }

  private restore(id: string): (() => void) | null {
    const { hass } = this.host;
    const view = this.options.view(id);
    if (!hass || !view) return null;
    const calls = restoreCalls(hass, this.options.entity(), id);
    if (calls.length) return () => calls.forEach((call) => this.options.call(call));
    if (id === MASTER) return null;
    const color = colorOf(view);
    const brightness_pct = view.on ? (view.brightness ?? 100) : 0;
    return () =>
      this.options.set(id, {
        brightness_pct,
        ...(!brightness_pct || !color ? {} : color.mode === "white" ? { color_temp_kelvin: color.kelvin } : { hs_color: [color.hue, color.saturation] }),
      });
  }

  // --- The buttons at the top ---------------------------------------------------------------

  /** The daylight of the room is shown, which has its own title and the way back. */
  get inRoom(): boolean {
    return this.room;
  }

  /** From the daylight of the room to the colour. */
  back = (): void => this.turn(false);

  private turn(room: boolean): void {
    this.room = room;
    this.options.turned();
  }

  /** The cross: what was changed here is put back. */
  cancel = (): void => {
    if (this.sent) this.undo?.();
    this.options.close();
  };

  /** The check mark: what is shown stays, and a sequence that was only looked at starts. */
  apply = (): void => {
    const now = this.now();
    if (now?.view.available && now.tab === "sequence" && !now.active.sequence) this.sendSequence(now.view, this.draft ?? START);
    if (now?.view.available && now.tab === "daylight" && now.startsDaylight && !now.active.daylight) this.sendDaylight(now.view, now.startsDaylight);
    this.options.close();
  };

  private sendSequence(view: LightView, { interval, colors }: Sequence): void {
    const controller = this.options.entity();
    const key = sequenceKey(this.host.hass!, controller, view.entityId);
    if (!key || !view.available) return;
    this.sent = "sequence";
    const level = this.level ?? (view.brightness || 100);
    this.options.call(sequenceCall(controller, key, { interval, colors: colors.map((value) => withBrightness(value, level)) }));
    this.options.started();
  }

  private sendDaylight(view: LightView, circuit: string): void {
    if (!view.available) return;
    this.sent = "daylight";
    this.options.call(startDaylightCall(this.options.entity(), circuit, this.level ?? view.brightness));
    this.options.started();
    this.settle();
  }

  private t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.host.hass, key, vars);
  }

  private update(): void {
    this.host.requestUpdate();
  }

  private settle(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.color = this.level = null;
      this.update();
    }, SETTLE_MS);
  }

  /** What the page shows, and what runs on the light. */
  private now() {
    const { hass } = this.host;
    const { id } = this;
    const view = id ? this.options.view(id) : undefined;
    const controller = this.options.entity();
    const stateObj = hass?.states[controller];
    if (!hass || !id || !view || !stateObj) return null;
    const runs = running(hass, controller, id);
    const config = daylightConfig(hass, stateObj);
    const startsDaylight = daylightKey(hass, controller, id);
    const tabs: Tab[] = [
      ...(view.color.temp ? (["white"] as const) : []),
      ...(view.color.hs ? (["color"] as const) : []),
      ...(view.color.hs && sequenceKey(hass, controller, id) ? (["sequence"] as const) : []),
      ...(startsDaylight || (id === MASTER && config) ? (["daylight"] as const) : []),
    ];
    const first: Tab = runs.sequence ? "sequence" : runs.daylight ? "daylight" : view.color.white || !view.color.hs ? "white" : "color";
    const tab = this.tab && tabs.includes(this.tab) ? this.tab : tabs.includes(first) ? first : tabs[0];
    const active = {
      sequence: this.sent ? this.sent === "sequence" : !!runs.sequence,
      daylight: this.sent ? this.sent === "daylight" : runs.daylight,
    };
    return { hass, view, stateObj, runs, config, startsDaylight, tabs, tab, active };
  }

  /** As in the Loxone app the daylight starts when it is chosen. */
  private choose(tab: Tab): void {
    const now = this.now();
    if (now && tab !== now.tab) {
      this.level = null;
      this.draft ??= now.runs.sequence;
    }
    this.tab = tab;
    this.removing = false;
    if (tab === "daylight" && now?.startsDaylight && !now.active.daylight) this.sendDaylight(now.view, now.startsDaylight);
    this.update();
  }

  template() {
    const now = this.now();
    if (!now) return nothing;
    const { hass, view, stateObj, runs, config, startsDaylight, tabs, tab, active } = now;
    if (this.room && config) return this.renderRoom(stateObj, view, config, setsKelvin(hass));
    return html`${tabs.length > 1
        ? html`<div class="cx-tabs" role="tablist" aria-label=${this.t("lc_edit_color")}>
            ${tabs.map(
              (key) => html`<button
                class="cx-tab ${key === tab ? "current" : ""}"
                role="tab"
                aria-selected=${key === tab ? "true" : "false"}
                @click=${() => this.choose(key)}
              >
                ${this.t(TABS[key])}
              </button>`,
            )}
          </div>`
        : nothing}
      ${tab === "daylight" && !startsDaylight ? nothing : this.renderLevel(view, tab, startsDaylight)}
      ${tab === "white"
        ? this.renderWhite(view)
        : tab === "color"
          ? this.renderColor(view)
          : tab === "sequence"
            ? this.renderSequence(view, this.draft ?? runs.sequence ?? START)
            : this.renderDaylight(stateObj, config, startsDaylight, active.daylight)}`;
  }

  // --- Parts ------------------------------------------------------------------------------

  /** A thin line with a round knob; `track` is its background. */
  private range(options: {
    value: number | null; min: number; max: number; step: number; label: string; text: string; available: boolean;
    track?: string; knob?: string; drag: (value: number) => void; commit: (value: number) => void;
  }) {
    const { value, min, max, step, label, text, available, track, knob, drag, commit } = options;
    const part = value === null ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min || 1)));
    return html`<div class="cx-range ${track ? "wide" : ""}" style=${`--part: ${part}; ${track ? `--track: ${track};` : ""} ${knob ? `--knob: ${knob}` : ""}`}>
      <span class="cx-track"></span>
      ${value === null ? nothing : html`<span class="cx-knob"></span>`}
      <input
        type="range"
        min=${min}
        max=${max}
        step=${step}
        .value=${String(value ?? min)}
        aria-label=${label}
        aria-valuetext=${text}
        ?disabled=${!available}
        @input=${(ev: Event) => drag(Number((ev.target as HTMLInputElement).value))}
        @change=${(ev: Event) => commit(Number((ev.target as HTMLInputElement).value))}
      />
    </div>`;
  }

  /** The brightness: of the light itself, or of its sequence or daylight. */
  private renderLevel(view: LightView, tab: Tab, circuit: string | null) {
    const level = this.level ?? view.brightness ?? 0;
    const drag = (value: number) => {
      window.clearTimeout(this.timer);
      this.level = value;
      this.update();
    };
    return html`<div class="cx-block">
      <div class="cx-line"><span>${this.t("lc_brightness")}</span><span class="cx-quiet">${level ? `${level} %` : this.t("lc_off")}</span></div>
      <div class="cx-line">
        <ha-icon class="cx-sun" icon="mdi:white-balance-sunny"></ha-icon>
        ${this.range({
          value: level,
          min: 0,
          max: 100,
          step: 1,
          label: this.t("lc_brightness"),
          text: `${level} %`,
          available: view.available,
          drag,
          commit: (value) => {
            drag(Math.max(1, value));
            if (tab === "sequence") return this.sendSequence(view, this.draft ?? this.now()?.runs.sequence ?? START);
            if (tab === "daylight" && circuit) return this.sendDaylight(view, circuit);
            this.sent ??= "color";
            this.options.set(view.entityId, { brightness_pct: Math.max(1, value) });
            this.settle();
          },
        })}
        <ha-icon class="cx-sun big" icon="mdi:white-balance-sunny"></ha-icon>
      </div>
    </div>`;
  }

  private renderNow(background: string, title: string, sub: string, wide = false) {
    return html`<div class="cx-now">
      <span class="cx-swatch ${wide ? "wide" : ""}" style=${`background: ${background}`}></span>
      <div class="cx-text"><span class="cx-title">${title}</span><span class="cx-quiet">${sub}</span></div>
    </div>`;
  }

  private change(view: LightView, color: LoxoneColor, send = true): void {
    window.clearTimeout(this.timer);
    this.color = color;
    if (send) {
      this.sent = "color";
      this.options.set(
        view.entityId,
        color.mode === "white" ? { color_temp_kelvin: Math.round(color.kelvin) } : { hs_color: [color.hue, color.saturation] },
      );
      this.settle();
    }
    this.update();
  }

  private renderWhite(view: LightView) {
    const { minKelvin, maxKelvin } = view.color;
    const color = this.color ?? colorOf(view);
    const white = color?.mode === "white" ? color : null;
    const at = (kelvin: number): LoxoneColor => ({ mode: "white", kelvin, brightness: view.brightness ?? 100 });
    const steps = [0, 0.25, 0.5, 0.75, 1].map((part) => cssOf(colorText(at(minKelvin + part * (maxKelvin - minKelvin)))));
    return html`<div class="cx-block">
        ${white ? this.renderNow(cssOf(colorText(white)), `${Math.round(white.kelvin)} K`, this.t(colorName(white))) : nothing}
        ${this.range({
          value: white ? white.kelvin : null,
          min: minKelvin,
          max: maxKelvin,
          step: 50,
          label: this.t("lc_white"),
          text: `${Math.round(white?.kelvin ?? minKelvin)} K`,
          available: view.available,
          track: `linear-gradient(90deg, ${steps.join(", ")})`,
          knob: white ? cssOf(colorText(white)) : undefined,
          drag: (kelvin) => this.change(view, at(kelvin), false),
          commit: (kelvin) => this.change(view, at(kelvin)),
        })}
        ${this.renderSave("lc_save_white", white ? () => this.saveColor(white) : null)}
      </div>
      ${this.renderPresets(
        WHITES.filter(([, kelvin]) => kelvin >= minKelvin && kelvin <= maxKelvin).map(([name, kelvin]) => ({
          background: cssOf(colorText(at(kelvin))),
          title: this.t(name),
          sub: `${kelvin} K`,
          pick: () => this.change(view, at(kelvin)),
        })),
        this.savedColors(view, "white"),
        view.available,
      )}`;
  }

  private renderColor(view: LightView) {
    const color = this.color ?? colorOf(view);
    const hue = color?.mode === "color" ? color : null;
    const at = (part: { hue: number; saturation: number }): LoxoneColor => ({ mode: "color", ...part, brightness: view.brightness ?? 100 });
    return html`<div class="cx-block">
        ${hue ? this.renderNow(cssOf(colorText(hue)), this.t(colorName(hue)), this.hex(colorText(hue))) : nothing}
        ${this.renderField(
          hue ? [colorText(hue)] : [],
          0,
          view.available,
          () => undefined,
          (part, done) => this.change(view, at(part), done),
        )}
        ${this.renderSave("lc_save_color", hue ? () => this.saveColor(hue) : null)}
      </div>
      ${this.renderPresets(
        COLORS.map(([name, value]) => ({
          background: cssOf(value),
          title: this.t(name),
          sub: this.hex(value),
          pick: () => this.change(view, { ...parseColor(value)!, brightness: view.brightness ?? 100 }),
        })),
        this.savedColors(view, "color"),
        view.available,
      )}`;
  }

  /** As it looks at full brightness. */
  private hex(value: string): string {
    return toHex(withBrightness(value, 100)).toUpperCase();
  }

  /** The field of all colours, with a knob for each given one; one of them follows the pointer or the arrow keys. */
  private renderField(
    values: string[],
    current: number,
    available: boolean,
    pick: (index: number) => void,
    move: (part: { hue: number; saturation: number }, done: boolean) => void,
  ) {
    const knobs = values.map((value) => {
      const color = parseColor(value)!;
      const { hue, saturation } = color.mode === "color" ? color : (parseColor(hexToHsv(toHex(value))) as typeof color & { mode: "color" });
      return { hue, saturation, css: cssOf(value) };
    });
    const where = (ev: PointerEvent) => {
      const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
      return { x: ev.clientX - rect.left, y: ev.clientY - rect.top, width: rect.width, height: rect.height };
    };
    const read = (ev: PointerEvent) => {
      const { x, y, width, height } = where(ev);
      return colorAt(x, y, width, height);
    };
    const holds = (ev: PointerEvent) => (ev.currentTarget as HTMLElement).hasPointerCapture(ev.pointerId);
    const now = knobs[current] ?? { hue: 0, saturation: 0 };
    return html`<div
      class="cx-field"
      role="slider"
      tabindex=${available ? 0 : -1}
      aria-label=${this.t("lc_color")}
      aria-disabled=${available ? "false" : "true"}
      aria-valuemin="0"
      aria-valuemax="360"
      aria-valuenow=${Math.round(now.hue)}
      aria-valuetext=${knobs[current] ? `${this.t(colorName({ mode: "color", ...now, brightness: 100 }))}, ${Math.round(now.saturation)} %` : nothing}
      @pointerdown=${(ev: PointerEvent) => {
        if (!available) return;
        (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
        const { x, y, width, height } = where(ev);
        const away = knobs.map((knob) => Math.hypot((knob.hue / 360) * width - x, (knob.saturation / 100) * height - y));
        const near = away.indexOf(Math.min(...away));
        // A press on another colour only chooses it.
        if (knobs.length > 1 && near !== current && away[near] < NEAR) pick(near);
        else move(read(ev), false);
      }}
      @pointermove=${(ev: PointerEvent) => {
        if (holds(ev) && (ev.movementX || ev.movementY)) move(read(ev), false);
      }}
      @pointerup=${(ev: PointerEvent) => {
        if (holds(ev) && (this.color || knobs.length > 1)) move(read(ev), true);
      }}
      @keydown=${(ev: KeyboardEvent) => {
        const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[ev.key];
        if (!step || !available) return;
        ev.preventDefault();
        move({ hue: (now.hue + step[0] + 360) % 360, saturation: Math.min(100, Math.max(0, now.saturation + step[1])) }, true);
      }}
    >
      ${knobs.map(
        (knob, i) => html`<span
          class="cx-dot ${i === current ? "current" : ""}"
          style=${`left: ${(knob.hue / 360) * 100}%; top: ${knob.saturation}%; background: ${knob.css}`}
          >${knobs.length > 1 ? i + 1 : nothing}</span
        >`,
      )}
    </div>`;
  }

  private renderSave(label: StringKey, save: (() => void) | null) {
    return html`<button class="cx-save" ?disabled=${!save} @click=${() => save?.()}>
      <ha-icon icon="mdi:plus"></ha-icon>${this.t(label)}
    </button>`;
  }

  /** Ready-made ones, and after them what was saved in this browser. */
  private renderPresets(
    presets: Array<{ background: string; title: string; sub: string; pick: () => void }>,
    saved: Array<{ background: string; title: string; sub: string; pick: () => void; remove: () => void }>,
    available: boolean,
  ) {
    const removing = this.removing && saved.length > 0;
    return html`<div class="section-head">
        <span class="section-title">${this.t("lc_presets")}</span>
        ${saved.length
          ? html`<button
              class="more"
              @click=${() => {
                this.removing = !removing;
                this.update();
              }}
            >
              ${this.t(removing ? "lc_edit_done" : "le_edit_short")}
            </button>`
          : nothing}
      </div>
      <div class="cx-tiles">
        ${[...presets.map((item) => ({ ...item, remove: undefined })), ...saved].map(
          (item) => html`<div class="cx-tile">
            <button class="cx-pick" style=${`background: ${item.background}`} ?disabled=${!available || removing} @click=${item.pick}>
              <span class="cx-tag"><span class="cx-title">${item.title}</span><span>${item.sub}</span></span>
            </button>
            ${removing && item.remove
              ? html`<button class="cx-remove" aria-label=${`${this.t("lc_remove_favourite")}: ${item.title}`} @click=${item.remove}>
                  <ha-icon icon="mdi:close"></ha-icon>
                </button>`
              : nothing}
          </div>`,
        )}
      </div>
      <div class="cx-hint">${this.t("lc_favourites")}</div>`;
  }

  /** Favourites belong to the controller, so that all its circuits have them. */
  private saveColor(color: LoxoneColor): void {
    const id = this.options.entity();
    const value = colorText({ ...color, brightness: 100 });
    storeFavourites(id, [...favourites(id).filter((other) => other !== value), value]);
    this.update();
  }

  private savedColors(view: LightView, mode: LoxoneColor["mode"]) {
    const id = this.options.entity();
    const all = favourites(id);
    const { minKelvin, maxKelvin } = view.color;
    return all.flatMap((value) => {
      const color = parseColor(value)!;
      if (color.mode !== mode || (color.mode === "white" && (color.kelvin < minKelvin || color.kelvin > maxKelvin))) return [];
      return [
        {
          background: cssOf(value),
          title: this.t(colorName(color)),
          sub: color.mode === "white" ? `${color.kelvin} K` : this.hex(value),
          pick: () => this.change(view, { ...color, brightness: view.brightness ?? 100 }),
          remove: () => {
            storeFavourites(id, all.filter((other) => other !== value));
            this.update();
          },
        },
      ];
    });
  }

  // --- Sequence -----------------------------------------------------------------------------

  /** Put together here, and sent as a whole with every change. */
  private renderSequence(view: LightView, sequence: Sequence) {
    const controller = this.options.entity();
    const { colors, interval } = sequence;
    const at = Math.min(this.at, colors.length - 1);
    const change = (part: Partial<Sequence>, index = at, send = true) => {
      this.draft = { ...sequence, ...part };
      this.at = index;
      if (send) this.sendSequence(view, this.draft);
      this.update();
    };
    const take = (next: Sequence) => change({ interval: next.interval, colors: [...next.colors] }, 0);
    const step = intervalIndex(interval);
    const saved = savedSequences(controller);
    const sub = (one: Sequence) => this.t("lc_per_color", { time: duration(one.interval) });
    return html`<div class="cx-block">
        ${this.renderNow(stripes(colors), this.t("lc_sequence_of", { count: colors.length }), sub(sequence), true)}
        <div class="cx-steps">
          ${colors.map(
            (value, i) => html`<span class="cx-step">
              <button
                class="cx-number ${i === at ? "current" : ""}"
                style=${`background: ${cssOf(value)}`}
                aria-pressed=${i === at ? "true" : "false"}
                aria-label=${this.t("lc_color_of", { number: i + 1, count: colors.length })}
                @click=${() => change({}, i, false)}
              >
                ${i + 1}
              </button>
              ${i === at && colors.length > MIN_SEQUENCE
                ? html`<button
                    class="cx-remove"
                    aria-label=${this.t("lc_remove_color")}
                    @click=${() => change({ colors: colors.filter((_, other) => other !== i) }, Math.max(0, i - 1))}
                  >
                    <ha-icon icon="mdi:close"></ha-icon>
                  </button>`
                : nothing}
            </span>`,
          )}
          ${colors.length < MAX_SEQUENCE
            ? html`<button
                class="cx-number add"
                aria-label=${this.t("lc_add_color")}
                @click=${() => change({ colors: [...colors, `hsv(${(colors.length * 67) % 360},100,100)`] }, colors.length)}
              >
                <ha-icon icon="mdi:plus"></ha-icon>
              </button>`
            : nothing}
        </div>
        <div class="cx-line">
          <span>${this.t("lc_color_of", { number: at + 1, count: colors.length })}</span>
          <span class="cx-buttons">
            ${([-1, 1] as const).map(
              (by) => html`<button
                class="cx-round"
                aria-label=${this.t(by < 0 ? "lc_move_earlier" : "lc_move_later")}
                ?disabled=${at + by < 0 || at + by >= colors.length}
                @click=${() => change({ colors: moved(colors, at, by) }, at + by)}
              >
                <ha-icon icon=${by < 0 ? "mdi:chevron-left" : "mdi:chevron-right"}></ha-icon>
              </button>`,
            )}
          </span>
        </div>
        ${this.renderField(
          colors,
          at,
          true,
          (index) => change({}, index, false),
          ({ hue, saturation }, done) => change({ colors: colors.map((other, i) => (i === this.at ? colorText({ mode: "color", hue, saturation, brightness: 100 }) : other)) }, this.at, done),
        )}
      </div>
      <div class="cx-block">
        <div class="cx-line"><span>${this.t("lc_interval")}</span><span class="cx-quiet">${duration(interval)}</span></div>
        <div class="cx-line">
          <button class="cx-round" aria-label=${this.t("lc_shorter")} ?disabled=${step <= 0} @click=${() => change({ interval: intervalAt(step - 1) })}>
            <ha-icon icon="mdi:minus"></ha-icon>
          </button>
          ${this.range({
            value: step,
            min: 0,
            max: LAST_INTERVAL,
            step: 1,
            label: this.t("lc_interval"),
            text: duration(interval),
            available: true,
            drag: (index) => change({ interval: intervalAt(index) }, at, false),
            commit: (index) => change({ interval: intervalAt(index) }),
          })}
          <button class="cx-round" aria-label=${this.t("lc_longer")} ?disabled=${step >= LAST_INTERVAL} @click=${() => change({ interval: intervalAt(step + 1) })}>
            <ha-icon icon="mdi:plus"></ha-icon>
          </button>
        </div>
        ${this.renderSave("lc_save_sequence", () => {
          storeSequences(controller, [...saved, { interval, colors: colors.map((value) => withBrightness(value, 100)) }]);
          this.update();
        })}
      </div>
      ${this.renderPresets(
        SEQUENCES.map(([name, one]) => ({ background: stripes(one.colors), title: this.t(name), sub: sub(one), pick: () => take(one) })),
        saved.map((one, index) => ({
          background: stripes(one.colors),
          title: this.t("lc_sequence_of", { count: one.colors.length }),
          sub: sub(one),
          pick: () => take(one),
          remove: () => {
            storeSequences(controller, saved.filter((_, other) => other !== index));
            this.update();
          },
        })),
        true,
      )}`;
  }

  // --- Daylight -----------------------------------------------------------------------------

  /** What was chosen here stands until the controller reports a change. */
  private chosen(stateObj: HassEntityState, reported: Daylight): Daylight {
    if (this.daylight && this.daylight.over !== stateObj.attributes.daylight_config) this.daylight = null;
    return this.daylight ?? reported;
  }

  /** It is started on a circuit; when and how white it is belongs to the whole controller. */
  private renderDaylight(stateObj: HassEntityState, reported: Daylight | null, circuit: string | null, runs: boolean) {
    const now = reported && this.chosen(stateObj, reported);
    return html`<div class="cx-block">
      ${circuit && runs ? html`<div class="cx-runs"><ha-icon icon="mdi:check"></ha-icon>${this.t("lc_daylight_on")}</div>` : nothing}
      ${now
        ? html`${this.renderKelvin(now)} ${this.renderCurve(now)}
            <div class="cx-marks">
              ${this.renderMark("rise", now.sun, html`<span class="cx-title">${now.from === null ? "–" : clock(now.from)}</span>`)}
              ${this.renderMark("peak", now.sun)}
              ${this.renderMark("set", now.sun, html`<span class="cx-title">${now.until === null ? "–" : clock(now.until)}</span>`)}
            </div>
            <button class="cx-save" @click=${() => this.turn(true)}>${this.t("lc_edit_daylight")}</button>`
        : html`<div class="cx-hint">${this.t("lc_daylight_hint")}</div>`}
      ${circuit ? nothing : html`<div class="cx-hint">${this.t("lc_daylight_all")}</div>`}
    </div>`;
  }

  /** The page for the whole room. Every change is saved at once, as in the Loxone app. */
  private renderRoom(stateObj: HassEntityState, { available }: LightView, reported: Daylight, setsKelvin: boolean) {
    const now = this.chosen(stateObj, reported);
    const show = (next: Daylight) => {
      this.daylight = { ...next, over: stateObj.attributes.daylight_config };
      this.update();
    };
    const send = (next: Daylight, call: typeof daylightCall) => {
      show(next);
      const sent = call(stateObj.entity_id, next);
      if (sent) this.options.call(sent);
    };
    // A time of one's own ends the times of the sun.
    const time = (key: "from" | "until", label: StringKey) => html`<input
      type="time"
      step="300"
      aria-label=${this.t(label)}
      ?disabled=${!available || now.from === null || now.until === null}
      .value=${live(now[key] === null ? "" : clock(now[key]!))}
      @change=${(ev: Event) => {
        const minutes = toMinutes((ev.target as HTMLInputElement).value);
        const next = { ...now, sun: false, ...(minutes === null ? {} : { [key]: minutes }) };
        if (minutes !== null && next.from! < next.until!) send(next, daylightCall);
        else this.update();
      }}
    />`;
    const kelvin = (key: "warm" | "cold", label: StringKey, { min, max }: typeof WARM) => {
      const value = now[key]!;
      const to = (kelvin: number) => withKelvin(now, key === "warm" ? { warm: kelvin } : { cold: kelvin });
      const at = (part: number) => cssOf(`temp(100,${min + part * (max - min)})`);
      return html`<div class="cx-line"><span>${this.t(label)}</span><span class="cx-title">${value} K</span></div>
        ${this.range({
          value,
          min,
          max,
          step: KELVIN_STEP,
          label: this.t(label),
          text: `${value} K`,
          available,
          track: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map(at).join(", ")})`,
          knob: cssOf(`temp(100,${value})`),
          drag: (kelvin) => show(to(kelvin)),
          commit: (kelvin) => send(to(kelvin), kelvinCall),
        })}`;
    };
    const known = now.warm !== null && now.cold !== null;
    return html`<div class="cx-block"><div class="cx-hint">${this.t("lc_daylight_hint")} ${this.t("lc_daylight_room")}</div></div>
      ${known && setsKelvin
        ? html`<div class="cx-block">${kelvin("warm", "lc_warm", WARM)} ${kelvin("cold", "lc_peak", COLD)}</div>`
        : nothing}
      <div class="cx-block">
        ${known && !setsKelvin ? this.renderKelvin(now) : nothing} ${this.renderCurve(now)}
        <div class="cx-marks">
          ${this.renderMark("rise", now.sun, time("from", now.sun ? "lc_sunrise" : "lc_from"))}
          ${this.renderMark("peak", now.sun)}
          ${this.renderMark("set", now.sun, time("until", now.sun ? "lc_sunset" : "lc_until"))}
        </div>
        <div class="cx-line">
          <span>${this.t("lc_daylight_sun")}</span>
          ${renderSwitch(now.sun, available && now.from !== null && now.until !== null, this.t("lc_daylight_sun"), () =>
            send({ ...now, sun: !now.sun }, daylightCall),
          )}
        </div>
      </div>`;
  }

  private renderKelvin({ warm, cold }: Daylight) {
    if (warm === null || cold === null) return nothing;
    const one = (label: StringKey, value: number) => html`<div class="cx-text">
      <span class="cx-quiet">${this.t(label)}</span><span class="cx-kelvin">${value}<small> K</small></span>
    </div>`;
    return html`<div class="cx-pair">${one("lc_warm", warm)} ${one("lc_peak", cold)}</div>`;
  }

  private renderMark(what: "rise" | "peak" | "set", sun: boolean, time: unknown = nothing) {
    const label: StringKey = what === "peak" ? "lc_peak" : what === "rise" ? (sun ? "lc_sunrise" : "lc_from") : sun ? "lc_sunset" : "lc_until";
    const icon = { rise: "mdi:weather-sunset-up", peak: "mdi:white-balance-sunny", set: "mdi:weather-sunset-down" }[what];
    return html`<div class="cx-mark ${what}"><ha-icon icon=${icon}></ha-icon><span class="cx-quiet">${this.t(label)}</span>${time}</div>`;
  }

  /** The higher the curve, the colder the light. It is a drawing, not to scale with the day, so that the marks stand under it. */
  private renderCurve({ warm, cold }: Daylight) {
    const points = daylightCurve(warm ?? 2700, cold ?? 6500).map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`);
    return html`<div class="cx-curve">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        ${svg`<defs><linearGradient id="cx-day" gradientUnits="userSpaceOnUse" x1="0" y1=${kelvinTop(warm ?? 2700)} x2="0" y2=${kelvinTop(cold ?? 6500)}>
            <stop offset="0" stop-color="#ffb35c"></stop><stop offset="1" stop-color="#9cc0ff"></stop>
          </linearGradient></defs>
          ${[RISE, 50, 100 - RISE].map((x) => svg`<line x1=${x} y1="0" x2=${x} y2="100" stroke="currentColor" opacity="0.15" vector-effect="non-scaling-stroke"></line>`)}
          <polygon points=${`0,100 ${points.join(" ")} 100,100`} fill="url(#cx-day)" opacity="0.25"></polygon>
          <polyline points=${points.join(" ")} fill="none" stroke="url(#cx-day)" stroke-width="3" vector-effect="non-scaling-stroke"></polyline>`}
      </svg>
    </div>`;
  }
}

/** Where the day begins in the drawing, in percent of its width; it ends as far from the other side. */
const RISE = 100 / 6;
/** To each side of that the light goes from warm to cold. */
const SLOPE = 10;

/** In percent from the top, on a scale that holds every temperature the Miniserver takes. */
const kelvinTop = (kelvin: number): number => 94 - (84 * (kelvin - WARM.min)) / (COLD.max - WARM.min);

/** Warm, softly up to cold, and back. */
export function daylightCurve(warm: number, cold: number): Array<[number, number]> {
  return Array.from({ length: 101 }, (_, x) => {
    const part = Math.min(1, Math.max(0, (Math.min(x, 100 - x) - RISE + SLOPE) / (2 * SLOPE)));
    return [x, kelvinTop(warm + part * part * (3 - 2 * part) * (cold - warm))];
  });
}

export const colorPageStyles = css`
  .cx-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 12px;
  }
  .cx-tab,
  .cx-save,
  .cx-pick,
  .cx-remove,
  .cx-number,
  .cx-round,
  .color-open {
    all: unset;
    touch-action: manipulation;
    box-sizing: border-box;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .cx-tab {
    flex: 1 1 auto;
    min-height: 40px;
    padding: 8px 6px;
    border-radius: 20px;
    background: var(--lx-surface-2);
    color: var(--secondary-text-color);
    text-align: center;
    font-size: 0.95em;
    font-weight: 600;
  }
  .cx-tab.current {
    background: var(--primary-text-color);
    color: var(--card-background-color, #1c1c1c);
  }
  .cx-block {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--lx-surface-2);
  }
  .cx-block + .cx-block {
    margin-top: 12px;
  }
  .cx-line {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .cx-line > span:first-child {
    flex: 1;
    min-width: 0;
  }
  .cx-quiet,
  .cx-hint {
    font-size: 0.9em;
    color: var(--secondary-text-color);
    font-variant-numeric: tabular-nums;
  }
  .cx-tiles + .cx-hint {
    margin: 8px 2px 0;
    font-size: 0.85em;
  }
  .cx-sun {
    flex: none;
    color: var(--secondary-text-color);
    --mdc-icon-size: 16px;
  }
  .cx-sun.big {
    --mdc-icon-size: 24px;
  }
  .cx-now {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .cx-swatch {
    flex: none;
    width: 52px;
    height: 52px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgba(127, 127, 127, 0.4);
  }
  .cx-swatch.wide {
    width: 72px;
    border-radius: 14px;
  }
  .cx-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .cx-title {
    font-weight: 700;
  }

  .cx-range {
    position: relative;
    flex: 1;
    min-width: 0;
    height: 36px;
    --size: 22px;
  }
  .cx-block > .cx-range {
    flex: none;
  }
  .cx-range.wide {
    --size: 30px;
  }
  .cx-track {
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: 6px;
    margin-top: -3px;
    border-radius: 3px;
    background: linear-gradient(var(--primary-text-color) 0 0) 0 0 / calc(var(--size) / 2 + (100% - var(--size)) * var(--part)) 100% no-repeat
      color-mix(in srgb, var(--primary-text-color) 16%, transparent);
  }
  .cx-range.wide .cx-track {
    height: 24px;
    margin-top: -12px;
    border-radius: 12px;
    background: var(--track);
  }
  .cx-knob {
    position: absolute;
    top: calc(50% - var(--size) / 2);
    left: calc((100% - var(--size)) * var(--part));
    box-sizing: border-box;
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    background: var(--knob, var(--primary-text-color));
  }
  .cx-range.wide .cx-knob,
  .cx-dot {
    border: 3px solid #fff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45), 0 1px 4px rgba(0, 0, 0, 0.4);
  }
  .cx-range input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .cx-range:has(input:focus-visible) {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
    border-radius: 12px;
  }

  /* Hue from left to right, white at the top. */
  .cx-field {
    position: relative;
    height: 180px;
    margin: 4px 0 8px;
    border-radius: 14px;
    background:
      linear-gradient(to bottom, #fff, rgba(255, 255, 255, 0)),
      linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
    cursor: crosshair;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .cx-dot {
    position: absolute;
    box-sizing: border-box;
    width: 26px;
    height: 26px;
    margin: -13px 0 0 -13px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #000;
    font-size: 11px;
    font-weight: 700;
    pointer-events: none;
  }
  .cx-dot.current {
    z-index: 1;
    width: 34px;
    height: 34px;
    margin: -17px 0 0 -17px;
  }
  .cx-save {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 44px;
    padding: 4px 12px;
    border-radius: 22px;
    background: var(--lx-control-bg);
    font-weight: 600;
    --mdc-icon-size: 20px;
  }
  .cx-tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 10px;
  }
  .cx-tile {
    position: relative;
    min-width: 0;
  }
  .cx-pick {
    display: flex;
    align-items: flex-end;
    width: 100%;
    height: 84px;
    padding: 6px;
    border-radius: 14px;
    box-shadow: inset 0 0 0 1px rgba(127, 127, 127, 0.35);
  }
  /* Readable on every colour. */
  .cx-tag {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 4px 8px;
    border-radius: 9px;
    background: rgba(0, 0, 0, 0.62);
    color: #fff;
    font-size: 0.8em;
  }

  .cx-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 9px;
  }
  .cx-step {
    position: relative;
  }
  .cx-number {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    color: #fff;
    text-shadow: 0 0 3px #000, 0 0 3px #000;
    font-weight: 700;
  }
  .cx-number.current {
    box-shadow: 0 0 0 2px var(--card-background-color, #1c1c1c), 0 0 0 4px var(--primary-text-color);
  }
  .cx-number.add,
  .cx-round {
    background: var(--lx-control-bg);
    color: var(--primary-text-color);
    --mdc-icon-size: 20px;
  }
  .cx-remove {
    position: absolute;
    z-index: 1;
    top: -8px;
    right: -8px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 1px solid var(--divider-color);
    background: var(--card-background-color, #fff);
    color: var(--primary-text-color);
    --mdc-icon-size: 14px;
  }
  .cx-buttons {
    display: flex;
    gap: 8px;
  }
  .cx-round {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
  }

  .cx-pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: end;
    gap: 12px;
  }
  .cx-kelvin {
    font-size: 1.7em;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .cx-kelvin small {
    font-size: 0.55em;
    color: var(--secondary-text-color);
  }
  .cx-curve {
    height: 130px;
  }
  .cx-curve svg {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 10px;
    background: var(--lx-control-bg);
  }
  /* Each under its line in the curve: at a sixth, in the middle and at five sixths. */
  .cx-marks {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .cx-mark {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    text-align: center;
    --mdc-icon-size: 22px;
  }
  .cx-mark ha-icon {
    color: #e8893a;
  }
  .cx-mark.peak ha-icon {
    color: #5c98e0;
  }
  .cx-runs {
    display: flex;
    align-items: center;
    gap: 8px;
    --mdc-icon-size: 20px;
  }
  .cx-mark input[type="time"] {
    position: relative;
    box-sizing: border-box;
    max-width: 100%;
    min-height: 40px;
    padding: 7px 8px;
    border-radius: 8px;
    border: 1px solid var(--divider-color);
    background: var(--lx-control-bg);
    color: inherit;
    font: inherit;
    color-scheme: dark;
  }
  /* The whole field opens the clock: with its own icon there, "09:05 AM" is cut off. */
  .cx-mark input[type="time"]::-webkit-calendar-picker-indicator {
    position: absolute;
    inset: 0;
    width: auto;
    height: auto;
    margin: 0;
    padding: 0;
    opacity: 0;
  }
  :host([light-theme]) .cx-mark input[type="time"] {
    color-scheme: light;
  }

  /* Beside the brightness: the colour of all circuits. */
  .color-open {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 56px;
    border-radius: 12px;
    background: var(--lx-surface-2);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary-text-color) 7%, transparent);
  }
  .color-open span {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background:
      radial-gradient(closest-side, #fff, rgba(255, 255, 255, 0)),
      conic-gradient(from 90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  }

  .cx-block button:disabled,
  .cx-tile button:disabled,
  .color-open:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .cx-tab:focus-visible,
  .cx-block button:focus-visible,
  .cx-tile button:focus-visible,
  .cx-field:focus-visible,
  .color-open:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  :host([paged]) .cx-block {
    gap: 8px;
    padding: 8px 12px;
  }
  :host([paged]) .cx-field {
    height: 96px;
  }
  :host([paged]) .cx-swatch {
    height: 36px;
  }
  :host([paged]) .cx-swatch:not(.wide) {
    width: 36px;
  }
  :host([paged]) .cx-pick {
    height: 60px;
  }
`;
