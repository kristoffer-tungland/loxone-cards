import { LitElement, css, html, nothing, type PropertyValues } from "lit";

import { noTapZoom } from "../no-tap-zoom";
import { ActivityLog, activityLogStyles } from "../activity-log/log";
import { ControlNotes, notesStyles } from "../notes/notes";
import { STOP_ICON, fullCall, stopCall } from "../blinds/model";
import { domainOf, formatState, type ServiceCall } from "../control/model";
import { GridSnapper } from "../grid";
import { localize, type StringKey } from "../localize";
import { composeName, type NameConfig } from "../name";
import { Pager, pagerStyles } from "../pager";
import type { HassEntityState, HomeAssistant, LovelaceCardConfig } from "../types";
import { gateDrawingStyles, renderGate } from "./drawing";
import { canOpenPartially, drawnShare, gateStatus, gateView, isGate, partialCall, type GateView } from "./model";

export const GT_CARD_TAG = "loxone-gate-card";
export const GT_EDITOR_TAG = "loxone-gate-card-editor";

/** Only a full card: the tile and row of a gate are the control card's, which opens this one. */
export interface GateCardConfig extends LovelaceCardConfig {
  entity?: string;
  /** A string or composed parts, like the built-in cards (default: the entity's name). */
  name?: NameConfig;
  /** The button for the control's activity log (default; needs PyLoxone 0.15.0). */
  activity_log?: boolean;
}

export class LoxoneGateCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    layout: { attribute: false },
    _config: { state: true },
  };

  hass?: HomeAssistant;
  /** Set by Home Assistant ("grid" in a sections view). */
  layout?: string;
  private _config?: GateCardConfig;
  /** Set by a card this one is opened in: it gets a back button that calls it. */
  back?: () => void;
  readonly log = new ActivityLog(this, () => (this._config?.activity_log === false ? undefined : this._config?.entity));
  private _notes = new ControlNotes(this, () => this._config?.entity);
  private _grid = new GridSnapper(this);
  private _pager = new Pager(this, { card: "ha-card.full", body: ".full-body", items: ".banner, .buttons, .control-note" });

  static getConfigElement(): HTMLElement {
    return document.createElement(GT_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): GateCardConfig {
    const gates = Object.values(hass.states).filter((item) => domainOf(item.entity_id) === "cover" && isGate(item));
    const entity = gates.find((item) => item.attributes.device_type === "Gate") ?? gates[0];
    return { type: `custom:${GT_CARD_TAG}`, ...(entity ? { entity: entity.entity_id } : {}) };
  }

  setConfig(config: GateCardConfig): void {
    if (!config) throw new Error("Invalid configuration");
    if (config.entity && domainOf(String(config.entity)) !== "cover") {
      throw new Error("'entity' must be a cover entity");
    }
    this._config = config;
  }

  getCardSize(): number {
    return 4;
  }

  getGridOptions() {
    return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || old.locale !== this.hass.locale || old.themes !== this.hass.themes) return true;
    if (old.formatEntityState !== this.hass.formatEntityState || old.services !== this.hass.services) return true;
    const id = this._config?.entity;
    return !!id && old.states[id] !== this.hass.states[id];
  }

  protected updated(): void {
    this.toggleAttribute("light-theme", this.hass?.themes?.darkMode === false);
    this._grid.update(
      this.renderRoot.querySelector<HTMLElement>("ha-card.full"),
      this.renderRoot.querySelector<HTMLElement>(".full-body"),
    );
  }

  private _t(key: StringKey, vars?: Record<string, string | number>): string {
    return localize(this.hass, key, vars);
  }

  private _call(call: ServiceCall): void {
    void this.hass?.callService?.(call.domain, call.service, call.data);
  }

  private _moreInfo = (): void => {
    this.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId: this._config!.entity }, bubbles: true, composed: true }),
    );
  };

  private _status(stateObj: HassEntityState, view: GateView): string {
    const status = gateStatus(view);
    return status ? this._t(status.key, { value: status.value }) : formatState(this.hass!, stateObj);
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const { entity } = this._config;
    const stateObj = entity ? this.hass.states[entity] : undefined;
    if (!entity || !stateObj) {
      return html`<ha-card
        ><div class="missing">${entity ? `${this._t("cc_missing")}: ${entity}` : this._t("gt_missing")}</div></ha-card
      >`;
    }
    const view = gateView(stateObj);
    const name = composeName(this.hass, entity, this._config.name, () =>
      String(stateObj.attributes.friendly_name ?? entity),
    );
    const button = (which: "open" | "stop" | "close" | "partial", icon: string, label: StringKey, call: ServiceCall, active = false) =>
      view[which].shown
        ? html`<button
            class="button ${which} ${active ? "active" : ""}"
            ?disabled=${!view[which].enabled}
            @click=${() => this._call(call)}
          >
            <ha-icon .icon=${icon}></ha-icon>
            <span class="caption">${this._t(label)}</span>
          </button>`
        : nothing;
    return html`
      <ha-card
        class="full ${view.available ? "" : "unavailable"}"
        @pointerdown=${this._pager.pointerdown}
        @pointerup=${this._pager.pointerup}
        @click=${this._pager.click}
      >
        <div class="full-body">
          <div class="top">
            ${this.back
              ? html`<button class="back" aria-label=${this._t("lc_back")} @click=${this.back}>
                  <ha-icon icon="mdi:chevron-left"></ha-icon>
                </button>`
              : nothing}
            <button class="header" @click=${this._moreInfo}>${name}</button>
            ${this.log.button(name)}
          </div>
          <button class="picture" aria-label=${name} @click=${this._moreInfo}>
            ${renderGate(view.kind, view.available ? drawnShare(view, stateObj.state) : null)}
          </button>
          <div class="main" role="status">${this._status(stateObj, view)}</div>
          ${view.prevented.open || view.prevented.close
            ? html`<div class="banner">
                <ha-icon icon="mdi:lock"></ha-icon>
                <span
                  >${this._t(
                    view.prevented.open && view.prevented.close
                      ? "gt_prevent_both"
                      : view.prevented.open
                        ? "gt_prevent_open"
                        : "gt_prevent_close",
                  )}</span
                >
              </div>`
            : nothing}
          <div class="buttons">
            ${button("close", "mdi:chevron-down", "bl_do_close", fullCall(entity, "close"), view.moving === "closing")}
            ${button("open", "mdi:chevron-up", "bl_do_open", fullCall(entity, "open"), view.moving === "opening")}
            ${canOpenPartially(this.hass, view) ? button("partial", "mdi:arrow-expand-vertical", "gt_partial", partialCall(entity)) : nothing}
            ${button("stop", STOP_ICON, "bl_stop", stopCall(entity))}
          </div>
          ${this._notes.template()}
        </div>
        ${this._pager.template()}
      </ha-card>
      ${this.log.template()}
    `;
  }

  static styles = [
    gateDrawingStyles,
    css`
      :host {
        display: block;
        height: 100%;
        --lx-green: #69c350;
        --lx-control-bg: rgba(0, 0, 0, 0.3);
      }
      :host([light-theme]) {
        --lx-control-bg: rgba(0, 0, 0, 0.08);
      }
      ha-card {
        box-sizing: border-box;
        height: 100%;
        overflow: hidden;
      }
      button:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .unavailable .picture,
      .unavailable .main {
        opacity: 0.5;
      }
      .header,
      .main,
      .caption {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
        max-width: 100%;
      }
      .main {
        margin: 10px 0 14px;
        text-align: center;
        font-size: 1.15em;
        font-weight: 700;
        color: var(--primary-text-color);
      }
      .full {
        container-type: inline-size;
        padding: 12px 16px 14px;
      }
      .full-body {
        display: flow-root;
      }
      .top {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .back,
      .header,
      .picture,
      .button {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .back {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: var(--lx-control-bg);
      }
      .header {
        flex: 1;
        min-width: 0;
        min-height: 36px;
        line-height: 36px;
        font-size: 1.15em;
      }
      /* As in the app: the picture, the status, and the buttons under them. */
      .picture {
        display: block;
        width: 100%;
        height: 128px;
        margin-top: 8px;
      }
      .buttons {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        grid-auto-rows: 48px;
        gap: 8px;
      }
      .button.partial,
      .button.stop {
        grid-column: 1 / -1;
      }
      /* The dialog has the name and the log button. */
      :host([in-dialog]) .top {
        display: none;
      }
      :host([in-dialog]) .picture {
        height: 190px;
      }
      :host([in-dialog]) .main {
        margin: 16px 0 24px;
      }
      :host([in-dialog]) .buttons {
        grid-auto-rows: 56px;
      }
      .button {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        min-width: 0;
        padding: 0 10px;
        border-radius: 10px;
        background: var(--lx-control-bg);
        color: var(--primary-text-color);
        --mdc-icon-size: 24px;
      }
      .button.active,
      .button:active:not(:disabled) {
        color: var(--lx-green);
        background: color-mix(in srgb, var(--lx-green) 20%, transparent);
      }
      .button:disabled {
        opacity: 0.4;
        cursor: default;
      }
      .banner {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 8px;
        padding: 8px 12px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--error-color) 18%, transparent);
        font-size: 0.9em;
        --mdc-icon-size: 18px;
      }
      .banner ha-icon {
        color: var(--error-color);
      }
      :host([paged]) .full {
        padding: 8px 16px;
      }
      :host([paged]) .picture {
        display: none;
      }
      :host([paged]) .main {
        margin: 4px 0 8px;
      }
      :host([paged]) .buttons {
        grid-auto-rows: 40px;
      }
      .missing {
        padding: 16px;
        color: var(--secondary-text-color);
      }
    `,
    pagerStyles,
    notesStyles,
    activityLogStyles,
    noTapZoom,
  ];
}
