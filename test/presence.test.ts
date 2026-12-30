import { describe, expect, it } from "vitest";

import { endCall, holdCall, isPresence, overrunCall, presenceView } from "../src/presence/model";
import type { HassEntityState, HomeAssistant } from "../src/types";

/** As PyLoxone 0.17.0 gives a presence block. */
const sensor = (state: string, attributes: Record<string, unknown> = {}): HassEntityState => ({
  entity_id: "binary_sensor.living_room",
  state,
  attributes: { device_type: "presence", device_class: "presence", state_uuid: "uuid", ...attributes },
  last_changed: "2026-12-30T12:38:00+00:00",
  last_updated: "2026-12-30T12:38:00+00:00",
});
const hass = (platform = "loxone", services: HomeAssistant["services"] = { loxone: { event_websocket_command: {} } }): HomeAssistant => ({
  states: {},
  entities: { "binary_sensor.living_room": { entity_id: "binary_sensor.living_room", platform } },
  devices: {},
  services,
});
/** With the presence actions. */
const newer = hass("loxone", {
  loxone: { event_websocket_command: {}, activate_presence: {}, deactivate_presence: {}, set_presence_overrun_time: {} },
});

describe("presence", () => {
  it("is active or not, since the last change", () => {
    const on = presenceView(hass(), sensor("on"));
    expect([on.active, on.status, on.since?.toISOString()]).toEqual([true, "pr_active", "2026-12-30T12:38:00.000Z"]);
    expect(presenceView(hass(), sensor("off")).status).toBe("pr_inactive");
  });

  it("says nothing of its own while the state is not known", () => {
    for (const state of ["unknown", "unavailable"]) {
      const view = presenceView(hass(), sensor(state));
      expect([view.status, view.since, view.canCommand]).toEqual([null, null, false]);
    }
  });

  it("takes commands only as a Loxone block, with the service for them", () => {
    expect(presenceView(hass(), sensor("on")).canCommand).toBe(true);
    expect(presenceView(hass("hue"), sensor("on")).canCommand).toBe(false);
    expect(presenceView(hass("loxone", {}), sensor("on")).canCommand).toBe(false);
    // The presence of a ventilation unit.
    expect(presenceView(hass(), sensor("on", { state_uuid: undefined })).canCommand).toBe(false);
  });

  it("takes Loxone's own start, but only while active", () => {
    const active_since = "2026-12-30T08:00:00+00:00";
    expect(presenceView(hass(), sensor("on", { active_since })).since?.getUTCHours()).toBe(8);
    expect(presenceView(hass(), sensor("off", { active_since })).since?.getUTCHours()).toBe(12);
  });

  it("knows the lock and the overrun time when PyLoxone gives them", () => {
    const old = presenceView(hass(), sensor("on"));
    expect([old.locked, old.overrun, old.canSetOverrun]).toEqual([null, null, false]);
    const view = presenceView(newer, sensor("on", { locked: true, locked_reason: null, overrun_time: 900 }));
    expect([view.locked, view.overrun, view.canCommand, view.canSetOverrun]).toEqual(["", 900, true, true]);
  });

  it("tells the end of a deactivation and an activation, while it is to come", () => {
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const off = presenceView(newer, sensor("off", { locked: true, locked_until: later, active_until: later }));
    expect([off.lockedUntil?.toISOString(), off.activeUntil]).toEqual([later, null]);
    expect(presenceView(newer, sensor("on", { active_until: later })).activeUntil?.toISOString()).toBe(later);
    expect(presenceView(newer, sensor("on", { active_until: "2026-01-01T00:00:00+00:00" })).activeUntil).toBeNull();
    // A deactivation has an end without the block being locked.
    expect(presenceView(newer, sensor("off", { locked: false, locked_until: later })).lockedUntil?.toISOString()).toBe(later);
    expect(presenceView(newer, sensor("on", { locked: false, locked_until: later })).lockedUntil).toBeNull();
  });

  it("is also a sensor of another integration", () => {
    expect(isPresence(sensor("on", { device_type: undefined, device_class: "motion" }))).toBe(true);
    expect(isPresence(sensor("on", { device_type: "smoke", device_class: "smoke" }))).toBe(false);
  });
});

describe("the commands", () => {
  const id = "binary_sensor.living_room";
  const now = new Date(2026, 11, 30, 20, 0);
  const end = new Date(2026, 11, 30, 21, 30);
  const action = (service: string, seconds: number) => ({ domain: "loxone", service, data: { entity_id: id, duration: { seconds } } });
  const sent = (value: string) => ({ domain: "loxone", service: "event_websocket_command", data: { device: id, value } });

  it("use the actions of PyLoxone", () => {
    expect(holdCall(newer, id, "on", end, now)).toEqual(action("activate_presence", 5400));
    expect(holdCall(newer, id, "off", end, now)).toEqual(action("deactivate_presence", 5400));
    expect(endCall(newer, id)).toEqual(action("deactivate_presence", 1));
    expect(overrunCall(id, 900)).toEqual(action("set_presence_overrun_time", 900));
  });

  it("are Loxone's own with an older PyLoxone", () => {
    expect(holdCall(hass(), id, "on", end, now)).toEqual(sent("presence/5400"));
    expect(holdCall(hass(), id, "off", end, now)).toEqual(sent("deactivate/5400"));
    expect(endCall(hass(), id)).toEqual(sent("deactivate/1"));
  });

  it("need an end in the future", () => {
    expect(holdCall(newer, id, "off", now, now)).toBeNull();
    expect(holdCall(newer, id, "on", new Date(""), now)).toBeNull();
  });
});
