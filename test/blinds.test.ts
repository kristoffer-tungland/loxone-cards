import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HoldToMove, type HoldAction } from "../src/blinds/hold";
import { blindStatus, blindView, extraButton, favoritePosition, positionCall, slatsCall, slatsLevel, stepCall, sunCall } from "../src/blinds/model";
import type { HassEntityState } from "../src/types";

const cover = (state: string, attributes: Record<string, unknown> = {}): HassEntityState => ({
  entity_id: "cover.a",
  state,
  attributes: { device_type: "Jalousie", device_class: "blind", supported_features: 191, ...attributes },
  last_changed: "2026-12-28T12:00:00Z",
  last_updated: "2026-12-28T12:00:00Z",
});
const actions = (...names: string[]) => ({ services: { loxone: Object.fromEntries(names.map((name) => [name, {}])) } });
const ALL = actions("step_cover", "quick_shade", "enable_sun_automation", "disable_sun_automation");
const view = (state: string, attributes?: Record<string, unknown>, hass = ALL) => blindView(hass, cover(state, attributes));

describe("position", () => {
  it("counts the closed share, as Loxone does", () => {
    expect(view("open", { current_position: 70, current_tilt_position: 100 })).toMatchObject({ position: 30, slats: 0 });
    expect(positionCall("cover.a", "blind", 30).data).toEqual({ entity_id: "cover.a", position: 70 });
    expect(slatsCall("cover.a", 20).data).toEqual({ entity_id: "cover.a", tilt_position: 80 });
  });
  it("counts the open share of a window", () => {
    const window = view("open", { device_type: "Window", device_class: "window", current_position: 40 });
    expect(window).toMatchObject({ kind: "window", position: 40, canShade: false });
    expect(blindStatus(window)).toEqual({ key: "bl_open_by", value: 40 });
    expect(positionCall("cover.a", "window", 40).data?.position).toBe(40);
  });
  it("is unknown until the first report", () => {
    const unknown = view("unknown", { current_position: null });
    expect(unknown.canSetPosition).toBe(false);
    expect(blindStatus(unknown)).toBeNull();
  });
});

describe("status", () => {
  it("names the ends, the share and the movement", () => {
    const key = (state: string, attributes: Record<string, unknown>) => blindStatus(view(state, attributes))?.key;
    expect(key("open", { current_position: 100 })).toBe("bl_open");
    expect(key("closed", { current_position: 0 })).toBe("bl_closed");
    expect(key("open", { current_position: 50 })).toBe("bl_closed_by");
    expect(key("closing", { current_position: 50 })).toBe("bl_closing");
    expect(key("open", { current_position: 100, device_class: "awning" })).toBe("bl_retracted");
    expect(key("opening", { current_position: 50, device_class: "awning" })).toBe("bl_retracting");
  });
  it("mentions level slats only where they show", () => {
    expect(slatsLevel(view("closed", { current_position: 0, current_tilt_position: 100 }))).toBe(true);
    expect(slatsLevel(view("open", { current_position: 100, current_tilt_position: 100 }))).toBe(false);
    expect(slatsLevel(view("closing", { current_position: 50, current_tilt_position: 100 }))).toBe(false);
  });
});

describe("what the blind and PyLoxone offer", () => {
  it("leaves out what an older PyLoxone lacks", () => {
    expect(view("open", {}, actions("quick_shade"))).toMatchObject({ canStep: false, canShade: true });
    expect(view("open")).toMatchObject({ canStep: true });
  });
  it("shows no Loxone actions for a cover of another integration", () => {
    expect(view("open", { device_type: undefined })).toMatchObject({ canStep: false, canShade: false, sun: null });
  });
  it("has the sun automation only where PyLoxone reports it", () => {
    expect(view("open").sun).toBeNull();
    expect(view("open", { auto_state: "off", automatic_text: "Wind" }).sun).toEqual({ on: false, text: "Wind" });
    expect(sunCall("cover.a", true).service).toBe("enable_sun_automation");
  });
  it("has the reason of a lock", () => {
    expect(view("open", { locked: true, locked_reason: "Rain" }).locked).toBe("Rain");
    expect(view("open", { locked: true, locked_reason: null }).locked).toBe("");
    expect(view("open", { locked: false }).locked).toBeNull();
  });
  it("sends steps to PyLoxone", () => {
    expect(stepCall("cover.a", "close", "start")).toEqual({
      domain: "loxone",
      service: "step_cover",
      data: { entity_id: "cover.a", direction: "close", action: "start" },
    });
  });
});

describe("extra button", () => {
  const extra = (wanted: Parameters<typeof extraButton>[2], attributes: Record<string, unknown> = {}, state = "open") =>
    extraButton("cover.a", view(state, { current_position: 70, ...attributes }), wanted, 60);
  it("does what was chosen", () => {
    expect(extra("shade")?.call.service).toBe("quick_shade");
    expect(extra("position")?.call.data).toEqual({ entity_id: "cover.a", position: 40 });
    expect(extra("sun", { auto_state: "on" })).toMatchObject({ active: true, call: { service: "disable_sun_automation" } });
    expect(extra("slats", { current_tilt_position: 100 })?.call.data?.tilt_position).toBe(0);
    expect(extra("slats", { current_tilt_position: 30 })?.call.data?.tilt_position).toBe(100);
  });
  it("can only stop what moves", () => {
    expect(extra("stop")?.enabled).toBe(false);
    expect(extra("stop", {}, "closing")?.enabled).toBe(true);
  });
  it("is left out when the blind cannot do it", () => {
    expect(extra("sun")).toBeNull();
    expect(extra("slats")).toBeNull();
    expect(extra("none")).toBeNull();
  });
  it("keeps the position within its limits", () => {
    expect([undefined, 130, "x", 0].map(favoritePosition)).toEqual([50, 100, 50, 0]);
  });
});

describe("hold to move", () => {
  const button = { getBoundingClientRect: () => ({ left: 0, right: 40, top: 0, bottom: 40 }) };
  const event = (type: string, more = {}) =>
    Object.assign(new Event(type), { button: 0, pointerId: 1, clientX: 20, clientY: 20, ...more }) as PointerEvent;
  let sent: HoldAction[];
  let hold: HoldToMove;
  const press = () => {
    const down = event("pointerdown");
    Object.defineProperty(down, "currentTarget", { value: button });
    hold.down(down, (action) => sent.push(action));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
    vi.stubGlobal("document", new EventTarget());
    sent = [];
    hold = new HoldToMove();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends one step for a tap, and none when the finger slid off", () => {
    press();
    window.dispatchEvent(event("pointerup"));
    expect(sent).toEqual(["pulse"]);
    press();
    window.dispatchEvent(event("pointerup", { clientX: 90 }));
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual(["pulse"]);
  });
  it("moves until released, wherever the finger is", () => {
    press();
    vi.advanceTimersByTime(400);
    expect(sent).toEqual(["start"]);
    window.dispatchEvent(event("pointerup", { pointerId: 2 }));
    expect(sent).toEqual(["start"]);
    window.dispatchEvent(event("pointerup", { clientX: 900 }));
    expect(sent).toEqual(["start", "stop"]);
  });
  it.each(["pointercancel", "blur"])("stops on %s, once", (type) => {
    press();
    vi.advanceTimersByTime(400);
    window.dispatchEvent(event(type));
    hold.end();
    expect(sent).toEqual(["start", "stop"]);
  });
});
