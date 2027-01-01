import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { ActivityLog, activityLogStyles } from "../activity-log/log";
import type { DialogPage } from "../dialog/dialog";
import { FullCard, fullCardStyles, type Opens } from "../full-card/dialog";
import { domainOf, formatState, isAvailable, type ServiceCall } from "../control/model";
import { localize, type StringKey } from "../localize";
import { composeName, type NameConfig } from "../name";
import { iconStyles } from "../icon-size";
import { entityIcon } from "../loxone-icon";
import { RowSize, rowSizeStyles } from "../row-size";
import { narrowTileStyles } from "../tile-text";
import type { HassEntityState, HomeAssistant, LovelaceCardConfig } from "../types";
import { canBrowse } from "./browse";
import type { LoxoneMediaLibrary } from "./library";
import {
  VOLUME_DOMAINS,
  mediaProgress,
  mediaView,
  playButton,
  playerName,
  skipCall,
  stepVolume,
  volumeView,
  type MediaView,
  type PlayKind,
  type VolumeView,
} from "./model";

export const MP_CARD_TAG = "loxone-media-player-card";
export const MP_EDITOR_TAG = "loxone-media-player-card-editor";

export interface MediaPlayerCardConfig extends LovelaceCardConfig {
  entity?: string;
  /** Where the volume is, when not on the player: a media player or a number. */
  volume_entity?: string;
  /** A string or composed parts, like the built-in cards (default: the area). */
  name?: NameConfig;
  /** `wide` (default, Loxone's wide favourite), `full` (the library too), `tile` or `row`. */
  layout?: "wide" | "full" | "tile" | "row";
  /** Full layout: the button for the control's activity log (default; needs PyLoxone 0.15.0). */
  activity_log?: boolean;
  /** Small layouts: what a tap opens (default: the full card in a dialog). */
  opens?: Opens;
}

/** Several − / + taps make one change. */
const SEND_MS = 400;
/** How long the new volume shows before the entity has reported back. */
const REPORT_MS = 2000;

const PLAY_ICONS: Record<PlayKind, string> = {
  play: "mdi:play-outline",
  pause: "mdi:pause",
  stop: "mdi:stop",
  power: "mdi:power",
};
const PLAY_LABELS: Record<PlayKind, StringKey> = {
  play: "mp_play",
  pause: "mp_pause",
  stop: "mp_stop",
  power: "mp_turn_on",
};

export class LoxoneMediaPlayerCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
    _pending: { state: true },
    _brokenPicture: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view); the sizes are fixed rows. */
  layout?: string;
  private _config?: MediaPlayerCardConfig;
  /** The volume picked with − / +, until the entity reports back. */
  private _pending: number | null = null;
  /** A cover that did not load; the player's icon takes its place. */
  private _brokenPicture: string | null = null;
  readonly log = new ActivityLog(this, () => (this._config?.activity_log === false ? undefined : this._config?.entity));
  private _volumeTimer?: number;
  private _full = new FullCard(this);
  private _clock?: number;

  constructor() {
    super();
    new RowSize(this);
  }

  static getConfigElement(): HTMLElement {
    return document.createElement(MP_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): MediaPlayerCardConfig {
    const players = Object.keys(hass.states).filter((id) => domainOf(id) === "media_player");
    const entity = players.find((id) => hass.entities[id]?.platform === "loxone") ?? players[0];
    return { type: `custom:${MP_CARD_TAG}`, ...(entity ? { entity } : {}) };
  }

  setConfig(config: MediaPlayerCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && domainOf(String(config.entity)) !== "media_player") {
      throw new Error("'entity' must be a media_player entity");
    }
    if (config.volume_entity && !VOLUME_DOMAINS.includes(domainOf(String(config.volume_entity)))) {
      throw new Error("'volume_entity' must be a media_player, number or input_number entity");
    }
    // A change that is not sent yet belongs to the old entity.
    this._dropPending();
    this._config = { layout: "wide", ...config };
  }

  getCardSize(): number {
    return { full: 9, wide: 3, tile: 2, row: 1 }[this._config?.layout ?? "wide"] ?? 3;
  }

  getGridOptions() {
    switch (this._config?.layout) {
      case "row":
        return { columns: 12, rows: 1, min_columns: 3, min_rows: 1 };
      case "tile":
        return { columns: 6, rows: 2, min_columns: 4, min_rows: 2 };
      case "full":
        return { columns: 12, rows: 9, min_columns: 6, min_rows: 6 };
      default:
        return { columns: 12, rows: 3, min_columns: 6, min_rows: 3 };
    }
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._runClock(false);
    this._dropPending();
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (this._full.active || !changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    if (old.formatEntityState !== this.hass.formatEntityState || old.services !== this.hass.services) return true;
    return [this._config?.entity, this._config?.volume_entity].some(
      (id) => id && old.states[id] !== this.hass!.states[id],
    );
  }

  protected updated(): void {
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    this.toggleAttribute("in-grid", this.layout === "grid");
    const stateObj = this._player();
    // Only the larger cards have the progress line, and only a playing track moves it.
    this._runClock(
      this.isConnected &&
        ["wide", "full"].includes(this._config?.layout ?? "") &&
        stateObj?.state === "playing" &&
        mediaProgress(stateObj, Date.now()) !== null,
    );
  }

  private _runClock(run: boolean): void {
    if (run === (this._clock !== undefined)) return;
    window.clearInterval(this._clock);
    this._clock = run ? window.setInterval(() => this.requestUpdate(), 1000) : undefined;
  }

  private _player(): HassEntityState | undefined {
    return this._config?.entity ? this.hass?.states[this._config.entity] : undefined;
  }

  private _t(key: StringKey): string {
    return localize(this.hass, key);
  }

  private _call(call: ServiceCall | null): void {
    if (call) void this.hass?.callService?.(call.domain, call.service, call.data);
  }

  private _moreInfo(entityId: string): void {
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  /** A tap on a small layout: the full card, or Home Assistant's dialog. */
  private _openFull(entityId: string, name: string): void {
    if (this._config!.opens === "more-info") this._moreInfo(entityId);
    else this._full.open(this._config!, entityId, name);
  }

  /** In the dialog around the card: a page of the library. */
  dialogPage(): DialogPage | undefined {
    return this.shadowRoot?.querySelector<LoxoneMediaLibrary>("loxone-media-library")?.dialogPage();
  }

  // --- Volume ------------------------------------------------------------------

  private _dropPending(): void {
    window.clearTimeout(this._volumeTimer);
    this._pending = null;
  }

  private _nudge(volume: VolumeView, direction: 1 | -1): void {
    const { spec } = volume;
    if (!spec) return this._call(direction > 0 ? volume.up : volume.down);
    const next = stepVolume(spec, this._pending ?? spec.value!, direction);
    this._pending = next;
    window.clearTimeout(this._volumeTimer);
    this._volumeTimer = window.setTimeout(() => {
      this._call(spec.set(next));
      this._volumeTimer = window.setTimeout(() => this._dropPending(), REPORT_MS);
    }, SEND_MS);
  }

  private _volumeText(volume: VolumeView): string {
    const value = this._pending ?? volume.value;
    const language = this.hass?.locale?.language ?? this.hass?.language ?? "en";
    return value === null ? "–" : value.toLocaleString(language, { maximumFractionDigits: 1 });
  }

  // --- Render ------------------------------------------------------------------

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const { entity, volume_entity } = this._config;
    const stateObj = this._player();
    if (!entity || !stateObj) {
      return html`<ha-card
        ><div class="missing">${entity ? `${this._t("cc_missing")}: ${entity}` : this._t("mp_missing")}</div></ha-card
      >`;
    }
    const layout = this._config.layout ?? "wide";
    const media = mediaView(stateObj);
    const volume = volumeView(volume_entity ? this.hass.states[volume_entity] : stateObj);
    const name = composeName(this.hass, entity, this._config.name, () => playerName(this.hass!, stateObj));
    const title = media.title || formatState(this.hass, stateObj);
    const body =
      layout === "row"
        ? this._renderRow(stateObj, media, volume, name, title)
        : layout === "tile"
          ? this._renderTile(stateObj, media, volume, name, title)
          : layout === "full"
            ? this._renderFull(stateObj, media, volume, name, title)
            : this._renderWide(stateObj, media, volume, name, title);
    // The full card has buttons all over; its now-playing bar and title open the dialog.
    if (layout === "full") {
      return html`<ha-card class="full ${media.playing ? "playing" : ""}">${body}</ha-card>${this.log.template()}`;
    }
    return html`
      <ha-card
        class="${layout} ${media.playing ? "playing" : ""} ${isAvailable(stateObj) ? "" : "unavailable"}"
        tabindex="0"
        @click=${() => this._openFull(entity, name)}
        @keydown=${(ev: KeyboardEvent) => {
          if (ev.target !== ev.currentTarget || (ev.key !== "Enter" && ev.key !== " ")) return;
          ev.preventDefault();
          this._openFull(entity, name);
        }}
      >
        ${body}
      </ha-card>
      ${this._full.template()}
    `;
  }

  private _renderWide(
    stateObj: HassEntityState,
    media: MediaView,
    volume: VolumeView | null,
    name: string,
    title: string,
  ) {
    const progress = mediaProgress(stateObj, Date.now());
    return html`
      <div class="head">
        ${this._cover(stateObj, media)}
        <div class="about">
          <span class="small name">${name}</span>
          <div class="titles">
            <span class="main">${title}</span>
            ${media.subtitle ? html`<span class="small">${media.subtitle}</span>` : nothing}
          </div>
        </div>
      </div>
      ${this._progress(progress)}
      <div class="controls">
        ${volume
          ? html`<div class="volume">
              ${this._volumeButton(volume, -1)}${this._volumeValue(volume)}${this._volumeButton(volume, 1)}
            </div>`
          : html`<span></span>`}
        <div class="transport">
          ${this._skipButton(stateObj, "previous")}${this._playButton(stateObj)}${this._skipButton(stateObj, "next")}
        </div>
      </div>
    `;
  }

  private _progress(progress: number | null) {
    return html`<div class="progress">
      ${progress === null ? nothing : html`<div class="played" style=${`width: ${(progress * 100).toFixed(2)}%`}></div>`}
    </div>`;
  }

  /** The library over the bar with what plays, and the volume, as in the Loxone app. */
  private _renderFull(
    stateObj: HassEntityState,
    media: MediaView,
    volume: VolumeView | null,
    name: string,
    title: string,
  ) {
    const library = canBrowse(stateObj) && isAvailable(stateObj);
    const open = (ev: Event) => {
      ev.stopPropagation();
      this._moreInfo(stateObj.entity_id);
    };
    return html`
      ${library
        ? html`<loxone-media-library ?no-title=${this.hasAttribute("in-dialog")} .hass=${this.hass} .stateObj=${stateObj} .name=${name}></loxone-media-library>`
        : html`<button class="stage" @click=${open}>
            <span class="main">${name}</span>
            ${this._cover(stateObj, media)}
          </button>`}
      <div class="dock">
        <div class="now">
          <button class="about-now" @click=${open}>
            ${library ? this._cover(stateObj, media) : nothing}
            <span class="titles">
              <span class="now-title">
                ${media.playing ? html`<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>` : nothing}
                <span class="main">${title}</span>
              </span>
              ${media.subtitle ? html`<span class="small">${media.subtitle}</span>` : nothing}
            </span>
          </button>
          <div class="transport">
            ${this._skipButton(stateObj, "previous")}${this._playButton(stateObj)}${this._skipButton(stateObj, "next")}
          </div>
          ${this._progress(mediaProgress(stateObj, Date.now()))}
        </div>
        ${volume || (this.log.available && !this.hasAttribute("in-dialog"))
          ? html`<div class="sound">
              ${volume?.mute
                ? this._square(
                    volume.muted ? "mdi:volume-off" : "mdi:volume-high",
                    this._t(volume.muted ? "mp_unmute" : "mp_mute"),
                    true,
                    () => this._call(volume.mute),
                    volume.muted ? "mute muted" : "mute",
                  )
                : html`<span></span>`}
              ${this.log.button(name)}
              ${volume
                ? html`<div class="volume">
                    ${this._volumeButton(volume, -1)}${this._volumeValue(volume)}${this._volumeButton(volume, 1)}
                  </div>`
                : nothing}
            </div>`
          : nothing}
      </div>
    `;
  }

  private _renderTile(
    stateObj: HassEntityState,
    media: MediaView,
    volume: VolumeView | null,
    name: string,
    title: string,
  ) {
    return html`
      <div class="head">
        ${this._cover(stateObj, media)}
        <div class="text">
          <span class="small">${name}</span>
          <span class="main">${this._smallStatus(volume, title)}</span>
        </div>
      </div>
      <div class="controls">
        ${volume
          ? html`${this._volumeButton(volume, -1)}${this._playButton(stateObj)}${this._volumeButton(volume, 1)}`
          : html`${this._skipButton(stateObj, "previous")}${this._playButton(stateObj)}${this._skipButton(
              stateObj,
              "next",
            )}`}
      </div>
    `;
  }

  private _renderRow(
    stateObj: HassEntityState,
    media: MediaView,
    volume: VolumeView | null,
    name: string,
    title: string,
  ) {
    return html`
      ${this._cover(stateObj, media)}
      <div class="text">
        <span class="small">${name}</span>
        <span class="main">${this._smallStatus(volume, title)}</span>
      </div>
      <div class="controls">
        ${volume ? html`${this._volumeButton(volume, -1)}${this._volumeButton(volume, 1)}` : nothing}
        ${this._playButton(stateObj)}
      </div>
    `;
  }

  /** The small layouts have no number, so the new volume takes the title's place for a moment. */
  private _smallStatus(volume: VolumeView | null, title: string): string {
    return volume && this._pending !== null ? `${this._t("mp_volume")} ${this._volumeText(volume)}` : title;
  }

  private _cover(stateObj: HassEntityState, media: MediaView) {
    const { picture } = media;
    if (picture && picture !== this._brokenPicture) {
      const src = this.hass!.hassUrl?.(picture) ?? picture;
      return html`<img class="icon cover" alt="" src=${src} @error=${() => (this._brokenPicture = picture)} />`;
    }
    return html`<div class="icon cover empty">
      ${entityIcon(this.hass, stateObj)}
    </div>`;
  }

  private _volumeValue(volume: VolumeView) {
    // Muted: the crossed-out speaker, which a tap turns back on. The full card has a button for it.
    if (volume.muted && this._pending === null && this._config!.layout !== "full") {
      return html`<button
        class="value"
        aria-label=${this._t("mp_unmute")}
        ?disabled=${!volume.mute}
        @click=${(ev: Event) => {
          ev.stopPropagation();
          this._call(volume.mute);
        }}
      >
        <ha-icon icon="mdi:volume-off"></ha-icon>
      </button>`;
    }
    return html`<button
      class="value"
      aria-label="${this._t("mp_volume")} ${this._volumeText(volume)}"
      @click=${(ev: Event) => {
        ev.stopPropagation();
        this._moreInfo(volume.entityId);
      }}
    >
      ${this._volumeText(volume)}
    </button>`;
  }

  private _volumeButton(volume: VolumeView, direction: 1 | -1) {
    const up = direction > 0;
    return this._square(
      up ? "mdi:volume-plus" : "mdi:volume-minus",
      this._t(up ? "mp_volume_up" : "mp_volume_down"),
      !!volume.spec || !!(up ? volume.up : volume.down),
      () => this._nudge(volume, direction),
    );
  }

  private _playButton(stateObj: HassEntityState) {
    const { kind, call } = playButton(stateObj);
    return this._square(PLAY_ICONS[kind], this._t(PLAY_LABELS[kind]), !!call, () => this._call(call), "play");
  }

  private _skipButton(stateObj: HassEntityState, direction: "previous" | "next") {
    const call = skipCall(stateObj, direction);
    return this._square(
      direction === "next" ? "mdi:skip-next-outline" : "mdi:skip-previous-outline",
      this._t(direction === "next" ? "mp_next" : "mp_previous"),
      !!call,
      () => this._call(call),
      direction,
    );
  }

  private _square(icon: string, label: string, enabled: boolean, press: () => void, cls = "") {
    return html`<button
      class="square ${cls}"
      aria-label=${label}
      title=${label}
      ?disabled=${!enabled}
      @click=${(ev: Event) => {
        ev.stopPropagation();
        press();
      }}
    >
      <ha-icon .icon=${icon}></ha-icon>
    </button>`;
  }

  static styles = [
    activityLogStyles,
    fullCardStyles,
    css`
      :host {
        display: block;
        height: 100%;
        --lx-green: #69c350;
        --lx-control: 44px;
        --lx-control-bg: rgba(0, 0, 0, 0.3);
      }
      :host([light-theme]) {
        --lx-green-text: color-mix(in srgb, var(--lx-green) 50%, #000);
        --lx-control-bg: rgba(0, 0, 0, 0.08);
      }
      ha-card {
        box-sizing: border-box;
        height: 100%;
        overflow: hidden;
        display: flex;
        cursor: pointer;
        container-type: inline-size;
      }
      ha-card:focus-visible,
      button:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .unavailable .cover,
      .unavailable .main {
        opacity: 0.5;
      }

      .cover {
        flex: none;
        box-sizing: border-box;
        width: var(--cover);
        height: var(--cover);
        border-radius: 8px;
        object-fit: cover;
      }
      .cover.empty {
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--lx-control-bg);
        color: var(--secondary-text-color);
        --mdc-icon-size: calc(var(--cover) * 0.55);
      }
      .playing .cover.empty {
        color: var(--lx-green);
      }

      .small,
      .main {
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
      .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .head {
        display: flex;
        min-width: 0;
      }

      .controls {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .square,
      .value {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 0;
        height: var(--lx-control);
        border-radius: 10px;
        color: var(--primary-text-color);
        cursor: pointer;
        --mdc-icon-size: 24px;
      }
      .square {
        flex: none;
        width: var(--lx-control);
        background: var(--lx-control-bg);
      }
      .square:active:not(:disabled) {
        background: color-mix(in srgb, var(--lx-green) 35%, transparent);
      }
      .square:disabled {
        opacity: 0.4;
        cursor: default;
      }

      /* Wide: 12 columns x 3 rows, Loxone's wide favourite. */
      .wide {
        flex-direction: column;
        gap: 8px;
        padding: 10px 12px 12px;
        --cover: 84px;
      }
      .wide .head {
        flex: 1;
        gap: 16px;
        min-height: var(--cover);
      }
      .about {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .about .name {
        align-self: flex-end;
      }
      .titles {
        display: flex;
        flex-direction: column;
      }
      .wide .main {
        font-size: 1.15em;
      }
      .progress {
        flex: none;
        height: 3px;
        border-radius: 2px;
        overflow: hidden;
      }
      .progress:has(.played) {
        background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
      }
      .played {
        height: 100%;
        border-radius: inherit;
        background: var(--primary-text-color);
      }
      .wide .controls {
        flex: none;
        justify-content: space-between;
      }
      .volume {
        display: flex;
        align-items: center;
        border-radius: 10px;
        background: var(--lx-control-bg);
      }
      .volume .square {
        background: none;
      }
      .value {
        width: 40px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .value:disabled {
        cursor: default;
      }
      .transport {
        display: flex;
        gap: 6px;
      }
      /* Half a section: smaller, then without the number and the previous track. */
      @container (max-width: 310px) {
        .wide .head {
          --cover: 72px;
        }
        .volume,
        .transport {
          --lx-control: 36px;
          gap: 4px;
        }
        .volume {
          gap: 0;
        }
        .value {
          width: 32px;
        }
      }
      @container (max-width: 250px) {
        .wide .head {
          gap: 10px;
          --cover: 56px;
        }
        .volume,
        .transport {
          --lx-control: 34px;
        }
        .wide .value,
        .transport .previous,
        .now .next {
          display: none;
        }
      }

      /* Full: the library, and at the bottom what plays and the volume. */
      .full {
        flex-direction: column;
        cursor: default;
      }
      /* Outside a sections view nothing else gives it a height. */
      :host(:not([in-grid])) .full {
        height: var(--lx-full-height, 568px);
      }
      loxone-media-library {
        flex: 1;
        min-height: 0;
      }
      .stage,
      .about-now {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        cursor: pointer;
        min-width: 0;
      }
      .stage:focus-visible,
      .about-now:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      /* A player without a library: its cover, as large as there is room for. */
      .stage {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
        padding: 14px 16px 4px;
        --cover: 120px;
      }
      /* In a dialog, which has the name and the log button. */
      :host([in-dialog]) .stage > .main,
      :host([in-dialog]) ha-card .log-button {
        display: none;
      }
      .stage .cover {
        flex: 1;
        width: auto;
        max-width: 100%;
        min-height: 0;
        aspect-ratio: 1;
        border-radius: 12px;
      }
      .dock {
        flex: none;
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 8px 12px 12px;
        --cover: 44px;
      }
      .now {
        position: relative;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px;
        border-radius: 12px;
        overflow: hidden;
        background: var(--lx-control-bg);
      }
      .now .progress {
        position: absolute;
        inset: auto 0 0;
      }
      .about-now {
        flex: 1;
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .about-now .titles {
        min-width: 0;
      }
      .now-title {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .full.playing .now-title {
        --primary-text-color: var(--lx-green-text, var(--lx-green));
        color: var(--lx-green-text, var(--lx-green));
      }
      .now .transport {
        gap: 0;
      }
      .now .square {
        background: none;
        width: 40px;
      }
      .sound {
        display: flex;
        justify-content: space-between;
      }
      .sound .volume,
      .sound .square {
        border-radius: 22px;
      }
      /* Beside mute, in the same size. */
      .sound .log-button {
        width: var(--lx-control);
        height: var(--lx-control);
        margin: 0 auto 0 6px;
        background: var(--lx-control-bg);
        color: var(--primary-text-color);
      }
      .muted {
        color: var(--error-color);
      }
      .bars {
        flex: none;
        display: flex;
        align-items: flex-end;
        gap: 2px;
        height: 12px;
      }
      .bars i {
        width: 2px;
        height: 100%;
        background: currentColor;
        transform-origin: bottom;
        animation: bar 1.1s ease-in-out infinite alternate;
      }
      .bars i:nth-child(2) {
        animation-duration: 0.7s;
      }
      .bars i:nth-child(3) {
        animation-duration: 0.9s;
      }
      @keyframes bar {
        from {
          transform: scaleY(0.2);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .bars i {
          animation: none;
        }
        .bars i:nth-child(2) {
          height: 50%;
        }
      }
      @container (max-width: 310px) {
        .now .previous {
          display: none;
        }
      }

      /* Tile: 6 columns x 2 rows, controls along the bottom. */
      .tile {
        flex-direction: column;
        justify-content: space-between;
        gap: 6px;
        padding: 10px 12px;
        --cover: 44px;
        --lx-control: 36px;
      }
      .tile .head {
        align-items: center;
        gap: 10px;
      }
      .tile .square {
        flex: 1;
        width: auto;
      }

      /* Row: one grid row, square buttons on the right. */
      .row {
        align-items: center;
        gap: 12px;
        padding: 0 8px;
        --cover: 40px;
        --lx-control: 40px;
      }

      .missing {
        padding: 16px;
        color: var(--secondary-text-color);
      }
    `,
    rowSizeStyles,
    iconStyles,
    css`
      :host([row-size]) .row {
        padding-left: 8px;
      }
      /* Half: the cover, the text and the play button. */
      :host([row-size="s"]) .row .controls > .square:not(.play) {
        display: none;
      }
      :host([row-size="s"]) .row .controls > .square.play:nth-child(n) {
        display: flex;
      }
      /* The cover stays where the other cards drop their icon. */
      :host([row-size]) .row:has(.square) > .cover.icon {
        display: flex;
      }
      /* A third or less: the cover over the title. */
      :host([row-size="xs"]) .row {
        --cover: 26px;
      }
      :host([row-size="xs"]) .row .icon {
        height: var(--cover);
        border-radius: 5px;
        --mdc-icon-size: 18px;
      }
      :host([row-size="xs"]) .row .small {
        display: none;
      }
    `,
    narrowTileStyles,
    css`
      /* The play button alone; the volume is in the full card. */
      :host([tile-size]) .tile .controls > .square:not(.play) {
        display: none;
      }
      :host([tile-size]) .tile .controls > .square.play:nth-child(n) {
        display: flex;
      }
    `,
    noTapZoom,
  ];
}
