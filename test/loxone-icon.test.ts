import { afterEach, describe, expect, it, vi } from "vitest";

import { blockIcon, dataUrl, entityIcon, loadIcon, ownIcon } from "../src/loxone-icon";
import type { HassEntityState, HomeAssistant } from "../src/types";

const state = (attributes: Record<string, unknown>): HassEntityState => ({
  entity_id: "switch.pump",
  state: "on",
  attributes,
  last_changed: "",
  last_updated: "",
});
const hass = (icon?: string, callWS?: unknown) =>
  ({ states: {}, entities: { "switch.pump": { entity_id: "switch.pump", icon } }, devices: {}, callWS }) as unknown as HomeAssistant;
const SVG = { content_type: "image/svg+xml", content: btoa("<svg></svg>") };
/** The elements of a template, in order. */
const elements = (template: { strings: readonly string[]; values: unknown[] }): string[] => [
  ...template.strings.join("").matchAll(/<([a-z-]+)/g),
].map(([, tag]) => tag);

describe("the icon of an entity", () => {
  afterEach(() => vi.useRealTimers());

  it("is the user's, then the block's, then the usual one", () => {
    const block = "IconsFilled/house.svg";
    expect(elements(entityIcon(hass("mdi:pump"), state({ icon: "mdi:pump", loxone_icon: block })))).toEqual(["ha-state-icon"]);
    expect(elements(entityIcon(hass(), state({ loxone_icon: block })))).toEqual(["loxone-cards-icon"]);
    expect(elements(entityIcon(hass(), state({})))).toEqual(["ha-state-icon"]);
  });

  it("does not take PyLoxone's standard icons for the user's choice", () => {
    expect(ownIcon(state({ icon: "mdi:hubspot" }), hass())).toBeUndefined();
    expect(ownIcon(state({ icon: "mdi:hubspot" }), hass("mdi:hubspot"))).toBe("mdi:hubspot");
    expect(ownIcon(state({ icon: "mdi:pump" }), hass())).toBe("mdi:pump");
  });

  it("ignores an empty attribute", () => {
    for (const loxone_icon of [undefined, null, "", 3]) expect(blockIcon(state({ loxone_icon }))).toBeUndefined();
  });

  it("only makes addresses of pictures", () => {
    expect(dataUrl(SVG)).toBe(`data:image/svg+xml;base64,${SVG.content}`);
    expect(dataUrl({ ...SVG, content_type: "text/html" })).toBeUndefined();
    expect(dataUrl({ ...SVG, content: 'x") , url("https://example.com' })).toBeUndefined();
    expect(dataUrl(undefined)).toBeUndefined();
  });

  it("asks once per icon, and again a minute after a failure", async () => {
    vi.useFakeTimers();
    const callWS = vi.fn().mockResolvedValue(SVG);
    await Promise.all([loadIcon(hass(undefined, callWS), "a.svg"), loadIcon(hass(undefined, callWS), "a.svg")]);
    expect(callWS).toHaveBeenCalledTimes(1);
    expect(callWS).toHaveBeenCalledWith({ type: "loxone/icon", icon: "a.svg" });

    const failing = vi.fn().mockRejectedValue({ code: "unknown_command" });
    const old = hass(undefined, failing);
    expect(await loadIcon(old, "b.svg")).toBeUndefined();
    expect(await loadIcon(old, "b.svg")).toBeUndefined();
    expect(failing).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    await loadIcon(old, "b.svg");
    expect(failing).toHaveBeenCalledTimes(2);
  });
});
