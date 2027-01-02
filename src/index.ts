import { localize, type StringKey } from "./localize";
import type { HomeAssistant } from "./types";
import { CARD_TAG, EDITOR_TAG, LoxoneLoadManagerCard } from "./load-manager/card";
import { LoxoneLoadManagerCardEditor } from "./load-manager/editor";
import { LoxoneRoomControllerCard, RC_CARD_TAG, RC_EDITOR_TAG } from "./room-controller/card";
import { LoxoneRoomControllerCardEditor } from "./room-controller/editor";
import { LC_CARD_TAG, LC_EDITOR_TAG, LoxoneLightControllerCard } from "./light-controller/card";
import { LoxoneLightControllerCardEditor } from "./light-controller/editor";
import { LO_CARD_TAG, LO_EDITOR_TAG, LoxoneLightOverviewCard } from "./light-overview/card";
import { LoxoneLightOverviewCardEditor } from "./light-overview/editor";
import { CC_CARD_TAG, CC_EDITOR_TAG, LoxoneControlCard } from "./control/card";
import { LoxoneControlCardEditor } from "./control/editor";
import { EF_CARD_TAG, EF_EDITOR_TAG, LoxoneEnergyFlowCard } from "./energy-flow/card";
import { LoxoneEnergyFlowCardEditor } from "./energy-flow/editor";
import { LoxoneMediaPlayerCard, MP_CARD_TAG, MP_EDITOR_TAG } from "./media-player/card";
import { LoxoneMediaLibrary, MP_LIBRARY_TAG } from "./media-player/library";
import { LoxoneMediaPlayerCardEditor } from "./media-player/editor";
import { BL_CARD_TAG, BL_EDITOR_TAG, LoxoneBlindsCard } from "./blinds/card";
import { LoxoneBlindsCardEditor } from "./blinds/editor";
import { BO_CARD_TAG, BO_EDITOR_TAG, LoxoneBlindsOverviewCard } from "./blinds-overview/card";
import { LoxoneBlindsOverviewCardEditor } from "./blinds-overview/editor";
import { GT_CARD_TAG, GT_EDITOR_TAG, LoxoneGateCard } from "./gate/card";
import { LoxoneGateCardEditor } from "./gate/editor";
import { LoxonePresenceCard, PR_CARD_TAG, PR_EDITOR_TAG } from "./presence/card";
import { LoxonePresenceCardEditor } from "./presence/editor";
import { LoxoneScheduleCard, SC_CARD_TAG, SC_EDITOR_TAG } from "./schedule/card";
import { LoxoneScheduleCardEditor } from "./schedule/editor";
import { HV_CARD_TAG, HV_EDITOR_TAG, LoxoneHvacCard } from "./hvac/card";
import { LoxoneHvacCardEditor } from "./hvac/editor";
import { AK_CARD_TAG, AK_EDITOR_TAG, LoxoneAlarmClockCard } from "./alarm-clock/card";
import { LoxoneAlarmClockCardEditor } from "./alarm-clock/editor";
import { AM_CARD_TAG, AM_EDITOR_TAG, LoxoneAlarmCard } from "./alarm/card";
import { LoxoneAlarmCardEditor } from "./alarm/editor";
import { SM_CARD_TAG, SM_EDITOR_TAG, LoxoneSmokeAlarmCard } from "./smoke-alarm/card";
import { LoxoneSmokeAlarmCardEditor } from "./smoke-alarm/editor";
import { VE_CARD_TAG, VE_EDITOR_TAG, LoxoneVentilationCard } from "./ventilation/card";
import { LoxoneVentilationCardEditor } from "./ventilation/editor";
import { WB_CARD_TAG, WB_EDITOR_TAG, LoxoneWallboxCard } from "./wallbox/card";
import { LoxoneWallboxCardEditor } from "./wallbox/editor";
import { WI_CARD_TAG, WI_EDITOR_TAG, LoxoneWindowsCard } from "./windows/card";
import { LoxoneWindowsCardEditor } from "./windows/editor";

import { LoxoneEntityDialog } from "./entity/card";
import { EN_CARD_TAG } from "./entity/model";
import { LOXONE_ICON_TAG, LoxoneCardsIcon } from "./loxone-icon";

declare const __VERSION__: string;

declare global {
  interface Window {
    customCards?: Array<Record<string, unknown>>;
  }
}

const define = (tag: string, element: CustomElementConstructor) => {
  if (!customElements.get(tag)) customElements.define(tag, element);
};

define(CARD_TAG, LoxoneLoadManagerCard);
define(EDITOR_TAG, LoxoneLoadManagerCardEditor);
define(RC_CARD_TAG, LoxoneRoomControllerCard);
define(RC_EDITOR_TAG, LoxoneRoomControllerCardEditor);
define(LC_CARD_TAG, LoxoneLightControllerCard);
define(LC_EDITOR_TAG, LoxoneLightControllerCardEditor);
define(LO_CARD_TAG, LoxoneLightOverviewCard);
define(LO_EDITOR_TAG, LoxoneLightOverviewCardEditor);
define(CC_CARD_TAG, LoxoneControlCard);
define(CC_EDITOR_TAG, LoxoneControlCardEditor);
define(EF_CARD_TAG, LoxoneEnergyFlowCard);
define(EF_EDITOR_TAG, LoxoneEnergyFlowCardEditor);
define(MP_CARD_TAG, LoxoneMediaPlayerCard);
define(MP_LIBRARY_TAG, LoxoneMediaLibrary);
define(MP_EDITOR_TAG, LoxoneMediaPlayerCardEditor);
define(BL_CARD_TAG, LoxoneBlindsCard);
define(BL_EDITOR_TAG, LoxoneBlindsCardEditor);
define(BO_CARD_TAG, LoxoneBlindsOverviewCard);
define(BO_EDITOR_TAG, LoxoneBlindsOverviewCardEditor);
define(GT_CARD_TAG, LoxoneGateCard);
define(GT_EDITOR_TAG, LoxoneGateCardEditor);
define(PR_CARD_TAG, LoxonePresenceCard);
define(LOXONE_ICON_TAG, LoxoneCardsIcon);
define(PR_EDITOR_TAG, LoxonePresenceCardEditor);
define(SC_CARD_TAG, LoxoneScheduleCard);
define(SC_EDITOR_TAG, LoxoneScheduleCardEditor);
define(HV_CARD_TAG, LoxoneHvacCard);
define(HV_EDITOR_TAG, LoxoneHvacCardEditor);
define(AK_CARD_TAG, LoxoneAlarmClockCard);
define(AK_EDITOR_TAG, LoxoneAlarmClockCardEditor);
define(AM_CARD_TAG, LoxoneAlarmCard);
define(AM_EDITOR_TAG, LoxoneAlarmCardEditor);
define(SM_CARD_TAG, LoxoneSmokeAlarmCard);
define(SM_EDITOR_TAG, LoxoneSmokeAlarmCardEditor);
define(VE_CARD_TAG, LoxoneVentilationCard);
define(VE_EDITOR_TAG, LoxoneVentilationCardEditor);
define(WB_CARD_TAG, LoxoneWallboxCard);
define(WB_EDITOR_TAG, LoxoneWallboxCardEditor);
define(WI_CARD_TAG, LoxoneWindowsCard);
define(WI_EDITOR_TAG, LoxoneWindowsCardEditor);
// Only in a dialog, so the card picker does not have it.
define(EN_CARD_TAG, LoxoneEntityDialog);

/** Read when the card picker asks, so that its texts follow a change of language. */
const currentHass = () => (document.querySelector("home-assistant") as unknown as { hass?: HomeAssistant } | null)?.hass;
const cards: Array<[string, StringKey, StringKey]> = [
  [CARD_TAG, "card_name", "card_description"],
  [RC_CARD_TAG, "rc_card_name", "rc_card_description"],
  [LC_CARD_TAG, "lc_card_name", "lc_card_description"],
  [LO_CARD_TAG, "lo_card_name", "lo_card_description"],
  [CC_CARD_TAG, "cc_card_name", "cc_card_description"],
  [EF_CARD_TAG, "ef_card_name", "ef_card_description"],
  [MP_CARD_TAG, "mp_card_name", "mp_card_description"],
  [BL_CARD_TAG, "bl_card_name", "bl_card_description"],
  [BO_CARD_TAG, "bo_card_name", "bo_card_description"],
  [GT_CARD_TAG, "gt_card_name", "gt_card_description"],
  [PR_CARD_TAG, "pr_card_name", "pr_card_description"],
  [SC_CARD_TAG, "sc_card_name", "sc_card_description"],
  [HV_CARD_TAG, "hv_card_name", "hv_card_description"],
  [AK_CARD_TAG, "ak_card_name", "ak_card_description"],
  [AM_CARD_TAG, "am_card_name", "am_card_description"],
  [SM_CARD_TAG, "sm_card_name", "sm_card_description"],
  [VE_CARD_TAG, "ve_card_name", "ve_card_description"],
  [WB_CARD_TAG, "wb_card_name", "wb_card_description"],
  [WI_CARD_TAG, "wi_card_name", "wi_card_description"],
];
window.customCards = window.customCards || [];
for (const [type, name, description] of cards) {
  if (window.customCards.some((card) => card.type === type)) continue;
  window.customCards.push({
    type,
    get name() {
      return localize(currentHass(), name);
    },
    get description() {
      return localize(currentHass(), description);
    },
    preview: true,
    documentationURL: "https://github.com/kristoffer-tungland/pyloxone-cards",
  });
}

console.info(
  `%c PYLOXONE-CARDS %c ${__VERSION__} `,
  "color: #fff; background: #69c350; font-weight: 700;",
  "color: #69c350; background: transparent;",
);
