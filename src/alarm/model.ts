/**
 * View model for Loxone's burglar alarm (`Alarm`), which PyLoxone gives as an
 * alarm control panel. Loxone knows armed with and without motion detection;
 * in Home Assistant those are away and home.
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { isAvailable, type ServiceCall } from "../control/model";
import type { StringKey } from "../localize";
import type { HassEntityState } from "../types";

/** Loxone's alarm levels, 1 to 6. */
const LEVELS: StringKey[] = ["am_level_silent", "am_level_acoustic", "am_level_optical", "am_level_internal", "am_level_external", "am_level_remote"];

export interface AlarmView {
  /** Null while the state is not known. */
  state: "disarmed" | "home" | "away" | "arming" | "triggered" | null;
  /** The level an alarm has reached. */
  level: StringKey | null;
  /** When it will be armed, and when an alarm reaches the next level. */
  armedAt: Date | null;
  nextLevelAt: Date | null;
  /** Needs the visualisation password; "number" for digits only. */
  code: "text" | "number" | null;
  /** Also for arming. */
  codeToArm: boolean;
}

const STATES: Record<string, AlarmView["state"]> = {
  disarmed: "disarmed",
  armed_home: "home",
  armed_night: "home",
  armed_away: "away",
  armed_vacation: "away",
  arming: "arming",
  pending: "triggered",
  triggered: "triggered",
};

/** Unix seconds, when still to come. */
function future(value: unknown, now: number): Date | null {
  const time = Number(value) * 1000;
  return Number.isFinite(time) && time > now ? new Date(time) : null;
}

export function alarmView(stateObj: HassEntityState, now = Date.now()): AlarmView {
  const a = stateObj.attributes;
  const state = isAvailable(stateObj) ? (STATES[stateObj.state] ?? null) : null;
  const code = a.code_format === "text" || a.code_format === "number" ? a.code_format : null;
  return {
    state,
    level: state === "triggered" ? (LEVELS[Number(a.level) - 1] ?? null) : null,
    armedAt: state === "arming" ? future(a.armed_at, now) : null,
    nextLevelAt: state === "triggered" ? future(a.next_level_at, now) : null,
    code,
    codeToArm: code !== null && a.code_arm_required !== false,
  };
}

export type AlarmAction = "disarm" | "arm_home" | "arm_away";

export const alarmCall = (id: string, action: AlarmAction, code?: string): ServiceCall => ({
  domain: "alarm_control_panel",
  service: `alarm_${action}`,
  data: { entity_id: id, ...(code ? { code } : {}) },
});

export const needsCode = (view: AlarmView, action: AlarmAction): boolean =>
  action === "disarm" ? view.code !== null : view.codeToArm;
