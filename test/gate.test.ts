import { describe, expect, it } from "vitest";

import { drawnShare, gateStatus, gateView, isGate } from "../src/gate/model";
import type { HassEntityState } from "../src/types";

/** As PyLoxone 0.16.0 gives a gate: open, close and stop, and a position that is only read. */
const gate = (state: string, attributes: Record<string, unknown> = {}): HassEntityState => ({
  entity_id: "cover.garage",
  state,
  attributes: { device_type: "Gate", device_class: "garage", supported_features: 11, ...attributes },
  last_changed: "",
  last_updated: "",
});
const status = (stateObj: HassEntityState) => gateStatus(gateView(stateObj));

describe("a gate", () => {
  it("is known by Loxone's block, or by the class of another integration", () => {
    expect(isGate(gate("open", { device_class: undefined }))).toBe(true);
    expect(isGate(gate("open", { device_type: undefined }))).toBe(true);
    expect(isGate(gate("open", { device_type: "Jalousie", device_class: "blind" }))).toBe(false);
  });

  it("says the open share, as Loxone does", () => {
    expect(status(gate("closed", { current_position: 0 }))).toEqual({ key: "bl_closed", value: 0 });
    expect(status(gate("open", { current_position: 100 }))).toEqual({ key: "bl_open", value: 100 });
    expect(status(gate("open", { current_position: 39.6 }))).toEqual({ key: "bl_open_by", value: 40 });
    expect(status(gate("opening", { current_position: 0 }))).toEqual({ key: "bl_opening", value: 0 });
    expect(status(gate("closing", { current_position: 70 }))).toEqual({ key: "bl_closing", value: 70 });
  });

  it("leaves out the direction it cannot go, but not while it moves", () => {
    const enabled = (stateObj: HassEntityState) => {
      const view = gateView(stateObj);
      return [view.open.enabled, view.stop.enabled, view.close.enabled];
    };
    expect(enabled(gate("closed", { current_position: 0 }))).toEqual([true, true, false]);
    expect(enabled(gate("open", { current_position: 100 }))).toEqual([false, true, true]);
    expect(enabled(gate("open", { current_position: 50 }))).toEqual([true, true, true]);
    expect(enabled(gate("opening", { current_position: 0 }))).toEqual([true, true, true]);
    expect(enabled(gate("unavailable"))).toEqual([false, false, false]);
  });

  it("leaves out a direction that the Miniserver holds back", () => {
    const view = gateView(gate("open", { current_position: 50, prevent_open: false, prevent_close: true }));
    expect([view.open.enabled, view.stop.enabled, view.close.enabled]).toEqual([true, true, false]);
    expect(view.prevented).toEqual({ open: false, close: true });
    expect(gateView(gate("closing", { prevent_close: true })).close.enabled).toBe(false);
  });

  it("goes by the state without a position", () => {
    const closed = gate("closed", { current_position: null });
    const view = gateView(closed);
    expect(gateStatus(view)).toBeNull();
    expect([view.open.enabled, view.close.enabled]).toEqual([true, true]);
    expect(["closed", "open", "opening"].map((state) => drawnShare(view, state))).toEqual([0, 1, null]);
    expect(drawnShare(gateView(gate("open", { current_position: 25 })), "open")).toBe(0.25);
  });

  it("has only the buttons that the cover supports", () => {
    const view = gateView(gate("open", { supported_features: 3 }));
    expect([view.open.shown, view.close.shown, view.stop.shown]).toEqual([true, true, false]);
  });
});
