/** Keeps Jinja templates rendered by Home Assistant for one card. */

import type { HomeAssistant } from "../types";

interface Entry {
  result?: string;
  unsubscribe?: Promise<(() => void) | undefined>;
}

export class Templates {
  private entries = new Map<string, Entry>();
  private entity?: string;

  constructor(private readonly changed: () => void) {}

  /** Subscribe to exactly these templates; they can use `entity`. */
  update(hass: HomeAssistant, templates: string[], entity?: string): void {
    if (!hass.connection) return;
    if (entity !== this.entity) this.clear();
    this.entity = entity;
    for (const [template, entry] of this.entries) {
      if (!templates.includes(template)) this.drop(template, entry);
    }
    for (const template of templates) {
      if (this.entries.has(template)) continue;
      const entry: Entry = {};
      this.entries.set(template, entry);
      entry.unsubscribe = hass.connection
        .subscribeMessage<{ result?: unknown }>(
          (message) => {
            if (this.entries.get(template) !== entry || message.result === undefined) return;
            entry.result = String(message.result);
            this.changed();
          },
          { type: "render_template", template, variables: { entity: entity ?? null } },
        )
        .catch((error: unknown) => {
          console.warn("loxone-control-card: template failed", template, error);
          return undefined;
        });
    }
  }

  /** The rendered text; empty until Home Assistant has answered. */
  get(template: string): string {
    return this.entries.get(template)?.result ?? "";
  }

  clear(): void {
    for (const [template, entry] of this.entries) this.drop(template, entry);
  }

  private drop(template: string, entry: Entry): void {
    this.entries.delete(template);
    void entry.unsubscribe?.then((unsubscribe) => unsubscribe?.());
  }
}
