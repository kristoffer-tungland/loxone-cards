import { nothing } from "lit";

import { BlockCard, type BlockCardConfig, type BlockSummary } from "../block/card";
import { formatUntil, type StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";
import { isSmokeAlarm, smokeView, type SmokeView } from "./model";

export const SM_CARD_TAG = "loxone-smoke-alarm-card";
export const SM_EDITOR_TAG = "loxone-smoke-alarm-card-editor";

const TEXTS: Record<NonNullable<SmokeView["level"]>, StringKey> = {
  none: "sm_ok",
  pre: "sm_pre",
  main: "sm_main",
  alarm: "sm_alarm",
};

export class LoxoneSmokeAlarmCard extends BlockCard<BlockCardConfig> {
  protected readonly domain = "binary_sensor";
  protected readonly missing = "sm_missing" as const;

  static getConfigElement(): HTMLElement {
    return document.createElement(SM_EDITOR_TAG);
  }

  static getStubConfig(hass: HomeAssistant): BlockCardConfig {
    const found = Object.values(hass.states).find((item) => isSmokeAlarm(hass, item));
    return { type: `custom:${SM_CARD_TAG}`, ...(found ? { entity: found.entity_id } : {}) };
  }

  protected summary(stateObj: HassEntityState): BlockSummary {
    const { level, causes } = smokeView(stateObj);
    if (!level || level === "none") return { icon: "mdi:shield-check-outline", tone: level ? "on" : "", status: this._t("sm_ok") };
    const what = causes.map(({ text }) => this._t(text)).join(", ");
    return {
      icon: causes[0]?.icon ?? "mdi:alarm-light-outline",
      tone: "alarm",
      // The cause is what matters, also where there is one line only.
      status: what ? `${this._t(TEXTS[level])}: ${what}` : this._t(TEXTS[level]),
    };
  }

  protected content(stateObj: HassEntityState) {
    const { level, since } = smokeView(stateObj);
    return level !== "none" && since
      ? this._line(this._t("sm_since"), formatUntil(this.hass, since), () => this._moreInfo())
      : nothing;
  }
}

