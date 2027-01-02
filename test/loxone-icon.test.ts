import { html } from "lit";
import { describe, expect, it } from "vitest";

import { entityIcon, ownIcon } from "../src/loxone-icon";
import type { HassEntityState, HomeAssistant } from "../src/types";

const state = (attributes: Record<string, unknown>): HassEntityState => ({
  entity_id: "switch.pump",
  state: "on",
  attributes,
  last_changed: "",
  last_updated: "",
});
const hass = (icon?: string) =>
  ({ states: {}, entities: { "switch.pump": { entity_id: "switch.pump", icon } }, devices: {} }) as unknown as HomeAssistant;
/** The elements of a template, in order. */
const elements = (template: { strings: readonly string[]; values: unknown[] }): string[] => [
  ...template.strings.join("").matchAll(/<([a-z-]+)/g),
].map(([, tag]) => tag);

describe("the icon of an entity", () => {
  it("is the user's, then the card's drawing, then the usual one", () => {
    const drawing = html`<svg></svg>`;
    const chosen = state({ icon: "mdi:pump" });
    expect(elements(entityIcon(hass("mdi:pump"), chosen, "", drawing))).toEqual(["ha-state-icon"]);
    expect(elements(entityIcon(hass(), state({}), "", drawing))).toEqual(["svg"]);
    expect(elements(entityIcon(hass(), state({})))).toEqual(["ha-state-icon"]);
  });

  it("does not ask for the block's icon, which PyLoxone does not hand out yet", () => {
    expect(elements(entityIcon(hass(), state({ loxone_icon: "IconsFilled/house.svg" })))).toEqual(["ha-state-icon"]);
  });

  it("does not take PyLoxone's standard icons for the user's choice", () => {
    expect(ownIcon(state({ icon: "mdi:hubspot" }), hass())).toBeUndefined();
    expect(ownIcon(state({ icon: "mdi:hubspot" }), hass("mdi:hubspot"))).toBe("mdi:hubspot");
    expect(ownIcon(state({ icon: "mdi:pump" }), hass())).toBe("mdi:pump");
  });
});
