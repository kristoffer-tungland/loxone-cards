import { css, html, nothing, type PropertyDeclarations } from "lit";

import { BlockCard, type BlockCardConfig, type BlockSummary } from "../block/card";
import { formatTime, type StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";
import { alarmCall, alarmView, needsCode, type AlarmAction, type AlarmView } from "./model";

export const AM_CARD_TAG = "loxone-alarm-card";
export const AM_EDITOR_TAG = "loxone-alarm-card-editor";

const LOOKS: Record<NonNullable<AlarmView["state"]>, { icon: string; tone: BlockSummary["tone"]; text: StringKey }> = {
  disarmed: { icon: "mdi:shield-off-outline", tone: "", text: "am_disarmed" },
  home: { icon: "mdi:shield-home-outline", tone: "on", text: "am_home" },
  away: { icon: "mdi:shield-lock-outline", tone: "on", text: "am_away" },
  arming: { icon: "mdi:shield-sync-outline", tone: "warn", text: "am_arming" },
  triggered: { icon: "mdi:shield-alert-outline", tone: "alarm", text: "am_triggered" },
};
const ACTIONS: Record<AlarmAction, StringKey> = { arm_away: "am_arm_away", arm_home: "am_arm_home", disarm: "am_disarm" };
/** A first press that is not followed by a second is forgotten. */
const ASK_MS = 5000;

export class LoxoneAlarmCard extends BlockCard<BlockCardConfig> {
  static properties: PropertyDeclarations = { _asking: { state: true }, _code: { state: true } };

  protected readonly domain = "alarm_control_panel";
  protected readonly missing = "am_missing" as const;
  /** What was pressed once, and waits for the code or a second press. */
  private _asking: AlarmAction | null = null;
  private _code = "";
  private _timer?: number;

  static getConfigElement(): HTMLElement {
    return document.createElement(AM_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): BlockCardConfig {
    const panels = Object.keys(hass.states).filter((id) => id.startsWith("alarm_control_panel."));
    const entity = panels.find((id) => hass.entities[id]?.platform === "loxone") ?? panels[0];
    return { type: `custom:${AM_CARD_TAG}`, ...(entity ? { entity } : {}) };
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._ask(null);
  }

  protected summary(stateObj: HassEntityState): BlockSummary {
    const view = alarmView(stateObj);
    if (!view.state) return { icon: "mdi:shield-outline", tone: "", status: this._t("lo_unavailable") };
    const { icon, tone, text } = LOOKS[view.state];
    const detail = view.armedAt
      ? this._t("am_armed_at", { time: formatTime(this.hass, view.armedAt) })
      : view.level
        ? this._t(view.level)
        : undefined;
    return { icon, tone, status: this._t(text), detail };
  }

  protected content(stateObj: HassEntityState) {
    const view = alarmView(stateObj);
    const actions: AlarmAction[] = view.state === "disarmed" ? ["arm_away", "arm_home"] : ["disarm"];
    return html`
      ${view.nextLevelAt ? this._line(this._t("am_next_level"), formatTime(this.hass, view.nextLevelAt)) : nothing}
      ${this._controls && view.state
        ? actions.map(
            (action) => html`${this._button(
                this._t(this._asking === action && !needsCode(view, action) ? "am_again" : ACTIONS[action]),
                () => this._press(stateObj.entity_id, view, action),
                action === "disarm" && view.state === "triggered" ? "danger" : "",
              )}
              ${this._asking === action && needsCode(view, action) ? this._renderCode(stateObj.entity_id, view, action) : nothing}`,
          )
        : nothing}
      ${this._errorLine()}
    `;
  }

  private _ask(action: AlarmAction | null): void {
    window.clearTimeout(this._timer);
    this._asking = action;
    this._code = "";
  }

  /** Arming is one press. Disarming without a code asks once more, as anyone could brush the button. */
  private _press(id: string, view: AlarmView, action: AlarmAction): void {
    this._error = null;
    if (needsCode(view, action)) {
      this._ask(this._asking === action ? null : action);
    } else if (action === "disarm" && this._asking !== action) {
      this._ask(action);
      this._timer = window.setTimeout(() => this._ask(null), ASK_MS);
    } else {
      this._ask(null);
      void this._store(alarmCall(id, action), "am_failed");
    }
  }

  private async _send(id: string, action: AlarmAction): Promise<void> {
    const code = this._code;
    if (!code) return;
    // Not kept any longer than it takes.
    this._ask(null);
    await this._store(alarmCall(id, action, code), "am_failed");
  }

  private _renderCode(id: string, view: AlarmView, action: AlarmAction) {
    return html`<form
      class="panel"
      @submit=${(ev: Event) => {
        ev.preventDefault();
        void this._send(id, action);
      }}
    >
      <label class="code">
        <span>${this._t("am_code")}</span>
        <input
          type="password"
          autocomplete="off"
          inputmode=${view.code === "number" ? "numeric" : "text"}
          .value=${this._code}
          @input=${(ev: Event) => (this._code = (ev.target as HTMLInputElement).value)}
        />
      </label>
      <button class="button primary" type="submit" ?disabled=${!this._code}><span class="caption">${this._t(ACTIONS[action])}</span></button>
    </form>`;
  }

  static styles = [
    BlockCard.styles,
    css`
      .code {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
    `,
  ];
}
