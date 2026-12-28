/**
 * The light card's two pages for editing moods, as in the Loxone app: all moods
 * as tiles with their tools, and one mood with its name and the light. They are
 * rendered in the card itself, so its pager can page them.
 */

import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";

import { localize, type StringKey } from "../localize";
import type { HomeAssistant } from "../types";
import {
  MAX_NAME,
  applyChange,
  listPosition,
  loxoneMoods,
  moodCall,
  nameProblem,
  sameMoods,
  type Mood,
  type MoodChange,
} from "./mood-edit";
import { renderSwitch } from "./switch";

/** How long Loxone may take to report a change back. */
const CONFIRM_MS = 8000;
const NOTE_MS = 4000;

type Host = ReactiveControllerHost & HTMLElement & { hass?: HomeAssistant };

export class MoodEditor implements ReactiveController {
  /** The mood on the page for one mood; null for a new one. */
  mood: Mood | null = null;
  private name = "";
  /** Save the light as it is now in the mood, not only its name. */
  private withLight = false;
  private problem: StringKey | null = null;
  /** The mood that asks before it is deleted. */
  private asking: number | null = null;
  /** The mood being dragged, and where it would land. */
  private drag: { id: number; to: number } | null = null;
  /** The list after changes Loxone has not reported yet. */
  private expected: Mood[] | null = null;
  /** The name of a new mood Loxone has not reported yet. */
  private creating: string | null = null;
  private expectTimer?: number;
  private createTimer?: number;
  private noteTimer?: number;
  /** The mood just saved, for a short note. */
  saved: string | null = null;

  constructor(
    private readonly host: Host,
    private readonly entity: () => string | undefined,
    /** Leaves the page for one mood. */
    private readonly done: () => void,
  ) {
    host.addController(this);
  }

  hostDisconnected(): void {
    this.reset();
  }

  hostUpdate(): void {
    const moods = this.reported();
    if (!moods) return;
    if (this.expected && sameMoods(this.expected, moods)) this.settle();
    if (this.creating !== null && moods.some((mood) => mood.name === this.creating)) this.finish(this.creating);
  }

  private reported(): Mood[] | null {
    const id = this.entity();
    return this.host.hass && id ? loxoneMoods(this.host.hass, id) : null;
  }

  /** The moods with the changes under way, or null when Loxone's moods cannot be edited. */
  get moods(): Mood[] | null {
    const reported = this.reported();
    if (!reported || !this.expected) return reported;
    return this.expected.map((mood) => ({ ...mood, active: Boolean(reported.find(({ id }) => id === mood.id)?.active) }));
  }

  /** Another page. */
  start(mood: Mood | null = null): void {
    this.stopCreating();
    this.mood = mood;
    this.name = mood?.name ?? "";
    this.withLight = false;
    this.problem = null;
    this.asking = null;
    this.drag = null;
    this.saved = null;
    window.clearTimeout(this.noteTimer);
    this.host.requestUpdate();
  }

  /** Another light, or the card is gone. */
  reset(): void {
    this.settle();
    this.start();
  }

  /** The light was changed on the page for one mood: that is what to save. */
  touched(): void {
    this.withLight = true;
    this.host.requestUpdate();
  }

  private settle(): void {
    window.clearTimeout(this.expectTimer);
    this.expected = null;
  }

  private stopCreating(): void {
    window.clearTimeout(this.createTimer);
    this.creating = null;
  }

  private finish(saved?: string): void {
    this.start();
    if (saved) {
      this.saved = saved;
      this.noteTimer = window.setTimeout(() => {
        this.saved = null;
        this.host.requestUpdate();
      }, NOTE_MS);
    }
    this.done();
  }

  private t(key: StringKey, values?: Record<string, string>): string {
    return localize(this.host.hass, key, values);
  }

  private async send(change: MoodChange): Promise<boolean> {
    const { service, data } = moodCall(change);
    try {
      await this.host.hass?.callService?.("loxone", service, { entity_id: this.entity(), ...data });
      return true;
    } catch {
      // Home Assistant shows the message itself.
      return false;
    }
  }

  private unconfirmed(): void {
    this.problem = "le_unconfirmed";
    this.host.requestUpdate();
  }

  /** Shown at once, and taken back when Loxone does not follow. */
  private async change(change: MoodChange): Promise<void> {
    const moods = this.moods;
    if (!moods) return;
    this.asking = null;
    this.problem = null;
    const sent = change.kind === "move" ? { ...change, to: listPosition(this.host.hass!, this.entity()!, change.id, change.to) } : change;
    this.expected = applyChange(moods, change);
    window.clearTimeout(this.expectTimer);
    this.expectTimer = window.setTimeout(() => {
      this.settle();
      this.unconfirmed();
    }, CONFIRM_MS);
    this.host.requestUpdate();
    if (!(await this.send(sent))) {
      this.settle();
      this.host.requestUpdate();
    }
  }

  /** The check mark on the page for one mood. */
  private async save(): Promise<void> {
    if (this.creating !== null) return;
    const { mood } = this;
    const name = this.name.trim();
    const problem = nameProblem(this.host.hass!, this.entity()!, name, mood?.id);
    if (problem) {
      this.problem = ({ empty: "le_name_empty", slash: "le_name_slash", taken: "le_name_taken" } as const)[problem];
      this.host.requestUpdate();
      return;
    }
    this.problem = null;
    if (!mood) {
      // Done when Loxone lists the new mood.
      this.creating = name;
      this.createTimer = window.setTimeout(() => {
        this.stopCreating();
        this.unconfirmed();
      }, CONFIRM_MS);
      this.host.requestUpdate();
      if (!(await this.send({ kind: "create", name }))) {
        this.stopCreating();
        this.host.requestUpdate();
      }
      return;
    }
    const { withLight } = this;
    // The light first: saving it also sends the name PyLoxone knows, the old one.
    if (withLight && !(await this.send({ kind: "replace", id: mood.id }))) return;
    this.finish(withLight ? name : undefined);
    if (name !== mood.name) void this.change({ kind: "rename", id: mood.id, name });
  }

  // --- All moods ---------------------------------------------------------------------

  renderAll(edit: (mood: Mood | null) => void) {
    const moods = this.moods ?? [];
    const list = this.drag ? applyChange(moods, { kind: "move", ...this.drag }) : moods;
    return html`
      ${this.saved && !this.problem
        ? html`<div class="edit-hint" role="status">${this.t("le_saved", { mood: this.saved })}</div>`
        : this.hint(null)}
      <div class="mood-grid edit-grid">
        ${list.map((mood) => this.renderTile(list, mood, edit))}
        <button class="edit-tile new" @click=${() => edit(null)}>
          <ha-icon icon="mdi:plus"></ha-icon><span class="edit-name">${this.t("le_new")}</span>
        </button>
      </div>
    `;
  }

  private renderTile(list: Mood[], mood: Mood, edit: (mood: Mood) => void) {
    if (this.asking === mood.id) {
      return html`<div class="edit-tile">
        <span class="edit-name ask">${this.t("le_delete_ask", { mood: mood.name })}</span>
        <div class="edit-tools">
          <button class="edit-action danger" @click=${() => void this.change({ kind: "delete", id: mood.id })}>${this.t("le_delete")}</button>
          ${this.tool("mdi:close", this.t("le_cancel"), () => this.ask(null))}
        </div>
      </div>`;
    }
    const label = (key: StringKey) => `${this.t(key)}: ${mood.name}`;
    const { hidden } = mood;
    return html`<div class="edit-tile ${hidden ? "hidden" : ""} ${this.drag?.id === mood.id ? "dragged" : ""}" data-mood=${mood.id}>
      <button
        class="edit-handle"
        aria-label=${label("le_move")}
        title=${this.t("le_move")}
        @pointerdown=${(ev: PointerEvent) => this.dragStart(ev, list, mood)}
        @keydown=${(ev: KeyboardEvent) => this.moveByKey(ev, list, mood)}
      >
        <ha-icon icon="mdi:drag"></ha-icon>
      </button>
      <span class="edit-name">${mood.name}</span>
      <div class="edit-tools">
        ${hidden === null
          ? nothing
          : this.tool(hidden ? "mdi:eye-off-outline" : "mdi:eye-outline", label(hidden ? "le_show" : "le_hide"), () =>
              void this.change({ kind: "hide", id: mood.id, hidden: !hidden }),
            )}
        ${mood.fixed
          ? nothing
          : html`${this.tool("mdi:pencil-outline", label("le_edit_mood"), () => edit(mood))}
            ${this.tool("mdi:trash-can-outline", label("le_delete"), () => this.ask(mood.id))}`}
      </div>
    </div>`;
  }

  private ask(id: number | null): void {
    this.asking = id;
    this.problem = null;
    this.host.requestUpdate();
  }

  /**
   * Drag a tile by its handle; it changes place as it passes the others. The
   * tiles are drawn anew on the way, so the window follows the pointer.
   */
  private dragStart(ev: PointerEvent, list: Mood[], mood: Mood): void {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    const from = list.indexOf(mood);
    this.drag = { id: mood.id, to: from };
    this.host.requestUpdate();
    const move = (at: PointerEvent) => {
      if (at.pointerId !== ev.pointerId || !this.drag) return;
      const tiles = [...(this.host.shadowRoot?.querySelectorAll<HTMLElement>("[data-mood]") ?? [])];
      const over = tiles.findIndex((tile) => {
        const box = tile.getBoundingClientRect();
        return at.clientX >= box.left && at.clientX <= box.right && at.clientY >= box.top && at.clientY <= box.bottom;
      });
      if (over < 0 || over === this.drag.to) return;
      this.drag = { ...this.drag, to: over };
      this.host.requestUpdate();
    };
    const end = (at: PointerEvent) => {
      if (at.pointerId !== ev.pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      const { drag } = this;
      this.drag = null;
      this.host.requestUpdate();
      if (drag && at.type === "pointerup" && drag.to !== from) void this.change({ kind: "move", ...drag });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  private moveByKey(ev: KeyboardEvent, list: Mood[], mood: Mood): void {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[ev.key];
    if (!step) return;
    ev.preventDefault();
    const to = list.indexOf(mood) + step;
    if (to < 0 || to >= list.length) return;
    void this.change({ kind: "move", id: mood.id, to });
    // The same mood keeps the focus in its new place.
    void this.host.updateComplete.then(() =>
      this.host.shadowRoot?.querySelector<HTMLElement>(`[data-mood="${mood.id}"] .edit-handle`)?.focus(),
    );
  }

  // --- One mood ----------------------------------------------------------------------

  /** The check mark for the page's bar. */
  renderSave() {
    return html`<button class="back" aria-label=${this.t("le_save")} title=${this.t("le_save")} ?disabled=${this.creating !== null} @click=${() => void this.save()}>
      <ha-icon icon="mdi:check"></ha-icon>
    </button>`;
  }

  /** The name, and what is saved with it. The light circuits go below. */
  renderOne(on: boolean, select: (mood: Mood) => void) {
    const { mood } = this;
    const active = this.moods?.find(({ id }) => id === mood?.id)?.active;
    return html`
      <div class="edit-field">
        <input
          type="text"
          maxlength=${MAX_NAME}
          placeholder=${this.t("le_name")}
          aria-label=${this.t("le_name")}
          ?disabled=${this.creating !== null}
          .value=${this.name}
          @input=${(ev: Event) => {
            this.name = (ev.target as HTMLInputElement).value;
            this.problem = null;
            this.host.requestUpdate();
          }}
          @keydown=${(ev: KeyboardEvent) => {
            // The dashboard has shortcuts on single letters.
            ev.stopPropagation();
            if (ev.key === "Enter" && !ev.isComposing) void this.save();
          }}
        />
      </div>
      ${mood
        ? html`${this.hint(null)}
            <div class="edit-option">
              <span>${this.t("le_with_light")}</span>
              ${renderSwitch(this.withLight, true, this.t("le_with_light"), () => {
                this.withLight = !this.withLight;
                this.host.requestUpdate();
              })}
            </div>
            ${active
              ? nothing
              : html`<button class="edit-option preview" @click=${() => select(mood)}>
                  <span>${this.t("le_preview")}</span><ha-icon icon="mdi:lightbulb-on-outline"></ha-icon>
                </button>`}`
        : this.hint(this.creating !== null ? "le_saving" : on ? "le_new_hint" : "le_new_off")}
    `;
  }

  /** One line for what is wrong, or what the page does. On every page of a low card. */
  private hint(text: StringKey | null) {
    const key = this.problem ?? text;
    return key
      ? html`<div class="edit-hint ${this.problem ? "problem" : ""}" role=${this.problem ? "alert" : nothing}>${this.t(key)}</div>`
      : nothing;
  }

  private tool(icon: string, label: string, press: () => void) {
    return html`<button class="edit-tool" aria-label=${label} title=${label} @click=${press}>
      <ha-icon icon=${icon}></ha-icon>
    </button>`;
  }
}

export const moodEditorStyles = css`
  .edit-hint {
    font-size: 0.85em;
    color: var(--secondary-text-color);
    margin: 0 2px 10px;
  }
  .edit-hint.problem {
    color: var(--error-color, #db4437);
  }
  /* Room for three tools. */
  .mood-grid.edit-grid {
    grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
  }
  .edit-tile {
    all: unset;
    box-sizing: border-box;
    min-width: 0;
    height: 124px;
    padding: 4px 8px 10px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    border-radius: 14px;
    background: var(--lx-surface-2);
    color: var(--primary-text-color);
  }
  .edit-tile.new {
    justify-content: center;
    gap: 8px;
    padding: 10px;
    background: color-mix(in srgb, var(--primary-text-color) 16%, transparent);
    cursor: pointer;
    --mdc-icon-size: 28px;
  }
  .edit-tile.hidden .edit-name {
    color: var(--secondary-text-color);
    opacity: 0.7;
  }
  .edit-tile.dragged {
    background: color-mix(in srgb, var(--lx-light) 22%, transparent);
  }
  .edit-name {
    max-width: 100%;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .edit-name.ask {
    margin: auto 0;
    text-align: center;
    white-space: normal;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-height: 1.25;
  }
  .edit-tools {
    display: flex;
    justify-content: center;
    gap: 6px;
  }
  .edit-handle,
  .edit-tool,
  .edit-action {
    all: unset;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 36px;
    border-radius: 8px;
    cursor: pointer;
    --mdc-icon-size: 20px;
  }
  .edit-handle {
    width: 100%;
    color: var(--secondary-text-color);
    cursor: grab;
    touch-action: none;
  }
  .edit-tool {
    width: 36px;
    background: var(--lx-control-bg);
  }
  .edit-action {
    padding: 0 12px;
    background: var(--lx-control-bg);
    font-weight: 600;
  }
  .edit-action.danger {
    color: var(--error-color, #db4437);
  }
  .edit-field input {
    display: block;
    width: 100%;
    box-sizing: border-box;
    height: 48px;
    margin-bottom: 10px;
    padding: 0 14px;
    border: 1px solid var(--divider-color);
    border-radius: 10px;
    background: var(--lx-surface-2);
    color: var(--primary-text-color);
    font: inherit;
    font-weight: 600;
    /* Below 16 px a phone zooms in on the field. */
    font-size: 16px;
  }
  .edit-option {
    all: unset;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    min-height: 52px;
    margin-bottom: 6px;
    padding: 6px 8px 6px 14px;
    border-radius: 10px;
    background: var(--lx-surface-2);
    color: var(--primary-text-color);
    --mdc-icon-size: 22px;
  }
  .edit-option.preview {
    padding-right: 17px;
    cursor: pointer;
  }
  .edit-field input:focus-visible,
  .edit-handle:focus-visible,
  .edit-tool:focus-visible,
  .edit-action:focus-visible,
  .edit-option:focus-visible,
  .edit-tile:focus-visible {
    outline: 2px solid var(--primary-color);
  }
`;
