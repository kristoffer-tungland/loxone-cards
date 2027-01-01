import { describe, expect, it, vi } from "vitest";

import { ControlNotes } from "../src/notes/notes";
import { nothing } from "lit";

const setup = (answer: unknown, services: Record<string, unknown> = { get_control_notes: {} }, platform = "loxone") => {
  const callService = vi.fn(async () => answer);
  const host = {
    hass: { states: {}, entities: { "cover.gate": { entity_id: "cover.gate", platform } }, devices: {}, services: { loxone: services }, callService },
    addController: () => undefined,
    requestUpdate: () => undefined,
  };
  let entity: string | undefined = "cover.gate";
  const notes = new ControlNotes(host as never, () => entity);
  return { notes, callService, choose: (id: string | undefined) => (entity = id) };
};
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("the note of a control", () => {
  it("is fetched once, and gone with the control", async () => {
    const { notes, callService, choose } = setup({ response: { notes: " Key in the garage \n" } });
    notes.hostUpdated();
    notes.hostUpdated();
    await settle();
    expect(callService).toHaveBeenCalledTimes(1);
    expect((notes.template() as { values: unknown[] }).values).toContain("Key in the garage");
    choose(undefined);
    notes.hostUpdated();
    expect(notes.template()).toBe(nothing);
  });

  it("is left out when there is none", async () => {
    const { notes } = setup({ response: { notes: "" } });
    notes.hostUpdated();
    await settle();
    expect(notes.template()).toBe(nothing);
  });

  it("is not asked for without the action, or for another integration", () => {
    for (const { notes, callService } of [setup({}, {}), setup({}, undefined, "group")]) {
      notes.hostUpdated();
      expect(callService).not.toHaveBeenCalled();
    }
  });
});
