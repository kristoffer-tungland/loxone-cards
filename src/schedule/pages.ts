/**
 * The pages behind "Periods" of the schedule card beside its calendar: the
 * room controller's form and list for the periods of a schedule block.
 */

import { css, html, nothing } from "lit";

import type { StringKey } from "../localize";
import { noTapZoom } from "../no-tap-zoom";
import type { Entry, Period, Schedule } from "../room-controller/schedule";
import type { EntryDraft, EntryEdit } from "../room-controller/schedule-edit";
import { LoxoneRoomScheduleForm } from "../room-controller/schedule-form";
import { LoxoneRoomScheduleList } from "../room-controller/schedule-list";
import { clock, periodColor } from "../room-controller/schedule-view";
import { newPeriod, outputText, type FormatValue } from "./calendar";

export const BLOCK_FORM_TAG = "loxone-schedule-form";
export const BLOCK_LIST_TAG = "loxone-schedule-list";

export class LoxoneScheduleForm extends LoxoneRoomScheduleForm {
  static properties = { ...LoxoneRoomScheduleForm.properties, schedule: { attribute: false }, unit: { attribute: false } };

  schedule?: Schedule;
  unit = "";
  protected _texts: Record<"wait" | "newMode", StringKey> = { wait: "sc_needs", newMode: "sc_new_mode" };

  protected get _schedule(): Schedule | undefined {
    return this.schedule;
  }

  /** A digital block is on during its periods, so there is nothing to choose. */
  protected _renderPeriod({ value }: EntryDraft): unknown {
    if (value === undefined) return nothing;
    return html`<div class="box">
      <label class="line">
        <span>${this._t("sc_value")}</span>
        <span class="number"
          ><input
            type="number"
            step="any"
            required
            .value=${String(value)}
            @change=${(ev: Event) => {
              const field = ev.target as HTMLInputElement;
              if (Number.isFinite(field.valueAsNumber)) this._change({ value: field.valueAsNumber });
              else field.value = String(value);
            }}
          />${this.unit}</span
        >
      </label>
    </div>`;
  }

  static styles = [
    ...LoxoneRoomScheduleForm.styles,
    css`
      .number {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      input[type="number"] {
        width: 110px;
        text-align: end;
      }
    `,
    noTapZoom,
  ];
}

/** The room controller's list, with "Active" or the value. */
export class LoxoneScheduleList extends LoxoneRoomScheduleList {
  static properties = { ...LoxoneRoomScheduleList.properties, format: { attribute: false }, value: { attribute: false }, on: { attribute: false } };

  format: FormatValue = String;
  value?: number;
  /** The name of the output in Loxone while it is on. */
  on?: string;

  protected _new(): EntryEdit {
    return newPeriod(this.schedule!, this.value);
  }

  protected _renderText(entry: Entry): unknown {
    return html`<span class="text">
        <span class="output" style=${`color: ${periodColor(entry)}`}>${outputText(this.hass, entry, this.format, this.on)}</span>
        <span class="times">${clock(entry.from)}–${clock(entry.to)}${entry.presence ? ` · ${this._t("sc_needs")}` : ""}</span>
      </span>
      ${entry.presence ? html`<ha-icon class="lock" icon="mdi:lock"></ha-icon>` : nothing}`;
  }

  /** A digital block is off there. */
  protected _renderRest(entries: Entry[]): unknown {
    return this.schedule!.fallback.value === undefined ? nothing : super._renderRest(entries);
  }

  protected _restText({ value }: Period): string {
    return this.format(value!);
  }
}

for (const [tag, element] of [
  [BLOCK_FORM_TAG, LoxoneScheduleForm],
  [BLOCK_LIST_TAG, LoxoneScheduleList],
] as const) {
  if (!customElements.get(tag)) customElements.define(tag, element);
}
