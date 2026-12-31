/**
 * The note written for a control in Loxone Config, for any full card.
 * Without a note, or without the action (PyLoxone 0.16.0), nothing is shown.
 */

import { css, html, nothing, type ReactiveController } from "lit";

import type { DialogHost } from "../dialog/dialog";
import { localize } from "../localize";

export class ControlNotes implements ReactiveController {
  private entity?: string;
  private text = "";

  constructor(
    private readonly host: DialogHost,
    /** The control of the card; undefined when no note is to be shown, as in the small layouts. */
    private readonly wanted: () => string | undefined,
  ) {
    host.addController(this);
  }

  /** Fetched once for each time the card is opened, or gets another control. */
  hostUpdated(): void {
    const { hass } = this.host;
    const id = this.wanted();
    const entity =
      id && hass?.entities[id]?.platform === "loxone" && hass.services?.loxone?.get_control_notes ? id : undefined;
    if (entity === this.entity) return;
    this.entity = entity;
    if (this.text) this.show("");
    if (entity) void this.load(entity);
  }

  hostDisconnected(): void {
    this.entity = undefined;
    this.text = "";
  }

  hostConnected(): void {
    this.host.requestUpdate();
  }

  private show(text: string): void {
    this.text = text;
    this.host.requestUpdate();
  }

  private async load(device: string): Promise<void> {
    try {
      const result = await this.host.hass!.callService!("loxone", "get_control_notes", { device }, undefined, false, true);
      const notes = (result as { response?: { notes?: unknown } } | undefined)?.response?.notes;
      if (device === this.entity && typeof notes === "string" && notes.trim()) this.show(notes.trim());
    } catch {
      // The note is an extra: without an answer there is none.
    }
  }

  template() {
    if (!this.text) return nothing;
    return html`<div class="control-note" role="note" aria-label=${localize(this.host.hass, "nt_note")}>
      <ha-icon icon="mdi:note-text-outline"></ha-icon><span>${this.text}</span>
    </div>`;
  }
}

export const notesStyles = css`
  .control-note {
    display: flex;
    gap: 8px;
    box-sizing: border-box;
    margin: 8px 0;
    padding: 8px 12px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
    color: var(--secondary-text-color);
    font-size: 0.9em;
    line-height: 1.4;
    text-align: start;
    --mdc-icon-size: 18px;
  }
  .control-note ha-icon {
    flex: none;
  }
  .control-note span {
    min-width: 0;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
`;
