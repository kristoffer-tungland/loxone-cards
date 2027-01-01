import { html } from "lit";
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
const hass = (icon?: string, callService: unknown = vi.fn(), actions: Record<string, unknown> = { get_icon: {} }) =>
  ({
    states: {},
    entities: { "switch.pump": { entity_id: "switch.pump", icon } },
    devices: {},
    services: { loxone: actions },
    callService,
  }) as unknown as HomeAssistant;
const file = (content_type = "image/svg+xml", content: unknown = btoa("<svg></svg>")) => ({ content_type, content });
const URL = `data:image/svg+xml;base64,${btoa("<svg></svg>")}`;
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

  it("is the card's drawing for a block without an icon of its own", () => {
    expect(elements(entityIcon(hass(), state({}), "", html`<svg></svg>`))).toEqual(["svg"]);
  });

  it("does not take PyLoxone's standard icons for the user's choice", () => {
    expect(ownIcon(state({ icon: "mdi:hubspot" }), hass())).toBeUndefined();
    expect(ownIcon(state({ icon: "mdi:hubspot" }), hass("mdi:hubspot"))).toBe("mdi:hubspot");
    expect(ownIcon(state({ icon: "mdi:pump" }), hass())).toBe("mdi:pump");
  });

  it("ignores an empty attribute", () => {
    for (const loxone_icon of [undefined, null, "", 3]) expect(blockIcon(state({ loxone_icon }), hass())).toBeUndefined();
  });

  it("is the usual one with a PyLoxone that cannot return the file", () => {
    const block = state({ loxone_icon: "IconsFilled/house.svg" });
    expect(elements(entityIcon(hass(undefined, vi.fn(), {}), block))).toEqual(["ha-state-icon"]);
  });

  it("only makes addresses of pictures", () => {
    expect(dataUrl(file())).toBe(URL);
    expect(dataUrl(file("image/png", "iVBORw=="))).toBe("data:image/png;base64,iVBORw==");
    for (const answer of [undefined, null, {}, file("text/html"), file("image/svg+xml", ""), file("image/svg+xml", 'x") , url(y'), file("image/png", 3)])
      expect(dataUrl(answer)).toBeUndefined();
  });

  it("asks once per icon, and again a minute after a failure", async () => {
    vi.useFakeTimers();
    const callService = vi.fn().mockResolvedValue({ response: file() });
    const urls = await Promise.all(["switch.pump", "switch.fan"].map((id) => loadIcon(hass(undefined, callService), id, "Icons/a.svg")));
    expect(urls).toEqual([URL, URL]);
    expect(callService).toHaveBeenCalledTimes(1);
    expect(callService).toHaveBeenCalledWith("loxone", "get_icon", { device: "switch.pump" }, undefined, false, true);

    const failing = vi.fn().mockRejectedValue(new Error("not connected"));
    const offline = hass(undefined, failing);
    expect(await loadIcon(offline, "switch.pump", "b.svg")).toBeUndefined();
    expect(await loadIcon(offline, "switch.pump", "b.svg")).toBeUndefined();
    expect(failing).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    await loadIcon(offline, "switch.pump", "b.svg");
    expect(failing).toHaveBeenCalledTimes(2);
  });
});
