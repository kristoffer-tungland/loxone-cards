/** The page of a light controller for what concerns all its circuits: master colour, colour changer and daylight. */

import { css, html, nothing, type ReactiveController } from "lit";

import type { ServiceCall } from "../control/model";
import type { DialogHost } from "../dialog/dialog";
import { localize, type StringKey } from "../localize";
import type { HassEntityState } from "../types";
import {
  MAX_SEQUENCE,
  MIN_SEQUENCE,
  clampInterval,
  clock,
  cssOf,
  daylightCall,
  daylightConfig,
  favourites,
  hexToHsv,
  masterCall,
  masterColor,
  parseColor,
  sequenceCall,
  storeFavourites,
  toHex,
  toMinutes,
  type Daylight,
  type MasterColor,
  type Sequence,
} from "./colors";

const START: Sequence = { interval: 60, colors: ["hsv(0,100,100)", "hsv(240,100,100)"] };

export class ColorPage implements ReactiveController {
  /** The colour changer as put together here, until it is started. */
  private sequence: Sequence | null = null;
  /** Times of day chosen here, until the controller reports them. */
  private daylight: (Daylight & { over: unknown }) | null = null;

  constructor(
    private readonly host: DialogHost,
    private readonly call: (call: ServiceCall) => void,
  ) {
    host.addController(this);
  }

  hostDisconnected(): void {
    this.reset();
  }

  reset(): void {
    this.sequence = null;
    this.daylight = null;
  }

  /** There is something on the page. */
  available(stateObj: HassEntityState): boolean {
    const { hass } = this.host;
    return !!hass && (masterColor(hass, stateObj) !== null || daylightConfig(hass, stateObj) !== null);
  }

  private t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.host.hass, key, vars);
  }

  private update(): void {
    this.host.requestUpdate();
  }

  /** `swatch` opens the colour picker for the master colour. */
  template(stateObj: HassEntityState, swatch: unknown) {
    const { hass } = this.host;
    if (!hass) return nothing;
    const available = stateObj.state !== "unavailable" && stateObj.state !== "unknown";
    const master = masterColor(hass, stateObj);
    const daylight = daylightConfig(hass, stateObj);
    return html`${master ? this.renderMaster(stateObj.entity_id, master, available, swatch) : nothing}
    ${master && hass.services?.loxone?.set_color_sequence
      ? this.renderSequence(stateObj.entity_id, this.sequence ?? master.sequence ?? START, available)
      : nothing}
    ${daylight ? this.renderDaylight(stateObj, daylight, available) : nothing}`;
  }

  private heading(key: StringKey) {
    return html`<div class="section-head"><span class="section-title">${this.t(key)}</span></div>`;
  }

  private renderMaster(id: string, { color }: MasterColor, available: boolean, swatch: unknown) {
    const saved = favourites(id);
    const store = (colors: string[]) => {
      storeFavourites(id, colors);
      this.update();
    };
    return html`${this.heading("lc_master_color")}
      <div class="color-box">
        <div class="color-line">${swatch}<span class="color-label">${this.t("lc_all_circuits")}</span></div>
        <div class="color-label small-label">${this.t("lc_favourites")}</div>
        <div class="color-chips">
          ${saved.map(
            (value) => html`<span class="color-chip">
              <button
                class="color-dot"
                style="background: ${cssOf(value)}"
                aria-label=${`${this.t("lc_color")}: ${value}`}
                ?disabled=${!available}
                @click=${() => this.call(masterCall(id, parseColor(value)!))}
              ></button>
              <button
                class="color-remove"
                aria-label=${this.t("lc_remove_favourite")}
                @click=${() => store(saved.filter((other) => other !== value))}
              >
                <ha-icon icon="mdi:close"></ha-icon>
              </button>
            </span>`,
          )}
          <button
            class="color-add wide"
            ?disabled=${!color}
            @click=${() => store([...saved.filter((other) => other !== color), color!])}
          >
            <ha-icon icon="mdi:plus"></ha-icon>${this.t("lc_save_favourite")}
          </button>
        </div>
      </div>`;
  }

  /** Two to twenty colours, one after the other. */
  private renderSequence(id: string, sequence: Sequence, available: boolean) {
    const { colors, interval } = sequence;
    const change = (part: Partial<Sequence>) => {
      this.sequence = { ...sequence, ...part };
      this.update();
    };
    return html`${this.heading("lc_changer")}
      <div class="color-box">
        <div class="color-chips">
          ${colors.map(
            (value, index) => html`<span class="color-chip">
              <input
                type="color"
                aria-label=${`${this.t("lc_color")} ${index + 1}`}
                .value=${toHex(value)}
                @change=${(ev: Event) =>
                  change({
                    colors: colors.map((other, at) => (at === index ? hexToHsv((ev.target as HTMLInputElement).value) : other)),
                  })}
              />
              ${colors.length > MIN_SEQUENCE
                ? html`<button
                    class="color-remove"
                    aria-label=${this.t("lc_remove_color")}
                    @click=${() => change({ colors: colors.filter((_, at) => at !== index) })}
                  >
                    <ha-icon icon="mdi:close"></ha-icon>
                  </button>`
                : nothing}
            </span>`,
          )}
          ${colors.length < MAX_SEQUENCE
            ? html`<button
                class="color-add"
                aria-label=${this.t("lc_add_color")}
                @click=${() => change({ colors: [...colors, "hsv(120,100,100)"] })}
              >
                <ha-icon icon="mdi:plus"></ha-icon>
              </button>`
            : nothing}
        </div>
        <label class="color-line">
          <span class="color-label">${this.t("lc_interval")}</span>
          <input
            type="number"
            inputmode="numeric"
            min="1"
            max="3600"
            .value=${String(interval)}
            @change=${(ev: Event) => {
              const input = ev.target as HTMLInputElement;
              const next = clampInterval(Number(input.value));
              input.value = String(next);
              change({ interval: next });
            }}
          />
        </label>
        <button
          class="color-start"
          ?disabled=${!available}
          @click=${() => {
            // Shown until the controller has the same.
            this.sequence = sequence;
            this.call(sequenceCall(id, sequence));
          }}
        >
          ${this.t("lc_start_changer")}
        </button>
      </div>`;
  }

  /** When the white tone follows the sun, for all circuits of the controller. */
  private renderDaylight(stateObj: HassEntityState, reported: Daylight, available: boolean) {
    // What was chosen here stands until the controller reports a change.
    if (this.daylight && this.daylight.over !== stateObj.attributes.daylight_config) this.daylight = null;
    const now = this.daylight ?? reported;
    const change = (part: Partial<Daylight>) => {
      const next = { ...now, ...part };
      this.daylight = { ...next, over: stateObj.attributes.daylight_config };
      this.update();
      const call = daylightCall(stateObj.entity_id, next);
      if (call) this.call(call);
    };
    const time = (key: "from" | "until", label: StringKey) => html`<label class="color-line">
      <span class="color-label">${this.t(label)}</span>
      <input
        type="time"
        ?disabled=${!available || now.sun}
        .value=${now[key] === null ? "" : clock(now[key]!)}
        @change=${(ev: Event) => {
          const minutes = toMinutes((ev.target as HTMLInputElement).value);
          if (minutes !== null) change({ [key]: minutes });
        }}
      />
    </label>`;
    return html`${this.heading("lc_daylight")}
      <div class="color-box">
        <div class="color-hint">${this.t("lc_daylight_hint")}</div>
        <div class="color-modes" role="radiogroup" aria-label=${this.t("lc_daylight")}>
          ${[true, false].map(
            (sun) => html`<button
              class="color-mode ${sun === now.sun ? "current" : ""}"
              role="radio"
              aria-checked=${sun === now.sun ? "true" : "false"}
              ?disabled=${!available}
              @click=${() => {
                if (sun !== now.sun) change({ sun });
              }}
            >
              ${this.t(sun ? "lc_daylight_sun" : "lc_daylight_custom")}
            </button>`,
          )}
        </div>
        ${time("from", "lc_from")} ${time("until", "lc_until")}
      </div>`;
  }
}

export const colorPageStyles = css`
  .color-box {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--lx-surface-2);
  }
  .color-line {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 36px;
  }
  .color-label {
    flex: 1;
    min-width: 0;
  }
  .small-label,
  .color-hint {
    font-size: 0.85em;
    color: var(--secondary-text-color);
  }
  .color-chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }
  .color-chip {
    position: relative;
    display: flex;
  }
  .color-dot,
  .color-chip input {
    all: unset;
    box-sizing: border-box;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    overflow: hidden;
    border: 2px solid color-mix(in srgb, var(--primary-text-color) 25%, transparent);
    cursor: pointer;
  }
  .color-chip input::-webkit-color-swatch-wrapper {
    padding: 0;
  }
  .color-chip input::-webkit-color-swatch,
  .color-chip input::-moz-color-swatch {
    border: 0;
    border-radius: 0;
  }
  .color-remove,
  .color-add,
  .color-start,
  .color-mode,
  .color-link {
    all: unset;
    touch-action: manipulation;
    box-sizing: border-box;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .color-remove {
    position: absolute;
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
  .color-add {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 40px;
    height: 40px;
    border-radius: 20px;
    background: var(--lx-control-bg);
    --mdc-icon-size: 20px;
  }
  .color-add.wide {
    width: auto;
    padding: 0 14px 0 10px;
    font-size: 0.9em;
  }
  .color-start,
  .color-mode {
    min-height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 4px 12px;
    border-radius: 10px;
    background: var(--lx-control-bg);
    text-align: center;
    font-weight: 600;
  }
  .color-modes {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .color-mode {
    flex: 1 1 120px;
    font-size: 0.9em;
  }
  .color-mode.current {
    background: color-mix(in srgb, var(--lx-green, #69c350) 25%, transparent);
  }
  .color-box button:disabled,
  .color-line input:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .color-box button:focus-visible,
  .color-chip input:focus-visible,
  .color-link:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }
  .color-line input {
    box-sizing: border-box;
    min-width: 88px;
    padding: 7px 8px;
    border-radius: 8px;
    border: 1px solid var(--divider-color);
    background: var(--lx-control-bg);
    color: inherit;
    font: inherit;
    color-scheme: dark;
  }
  :host([light-theme]) .color-line input {
    color-scheme: light;
  }
  .color-link {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    margin-top: 12px;
    padding: 8px 8px 8px 14px;
    border-radius: 14px;
    background: var(--lx-surface-2);
  }
  .color-link span {
    flex: 1;
    min-width: 0;
  }
  .color-link ha-icon {
    flex: none;
    color: var(--secondary-text-color);
  }
  .color-daylight {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 8px;
    --mdc-icon-size: 20px;
  }
`;
