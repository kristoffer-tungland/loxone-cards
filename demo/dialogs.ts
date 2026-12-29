/** The dialogs of the page: a full card, and in the place of Home Assistant's own the details of an entity. */

import { LitElement, css, html, nothing } from "lit";

import { Dialog } from "../src/dialog/dialog";
import { FullCard, fullCardStyles } from "../src/full-card/dialog";
import { fullCardFor } from "../src/full-card/model";
import type { HomeAssistant, LovelaceCardConfig } from "../src/types";

/** The full card for a card's settings: its own, or for the control card that of its entity. */
export function fullConfig(hass: HomeAssistant, config: LovelaceCardConfig): LovelaceCardConfig | undefined {
  if (config.type !== "custom:loxone-control-card") return config;
  return config.entity ? fullCardFor(hass, String(config.entity)) : undefined;
}

export class DemoDialogs extends LitElement {
  static properties = { hass: { attribute: false } };

  hass?: HomeAssistant;
  private full = new FullCard(this);
  private shown?: string;
  private details = new Dialog(this, "details", () => {
    this.shown = undefined;
    this.requestUpdate();
  });

  openCard(config: LovelaceCardConfig, title: string): void {
    this.full.open(config, typeof config.entity === "string" ? config.entity : undefined, title);
  }

  openDetails(entityId: string): void {
    this.shown = entityId;
    this.details.open();
  }

  protected render() {
    return html`${this.full.template()}${this.renderDetails()}`;
  }

  private renderDetails() {
    const stateObj = this.shown ? this.hass?.states[this.shown] : undefined;
    if (!stateObj) return nothing;
    return this.details.template({
      title: String(stateObj.attributes.friendly_name ?? this.shown),
      body: html`<div class="lx-dialog-body info">
        <div class="big">${this.hass!.formatEntityState!(stateObj)}</div>
        <dl>
          <dt>entity</dt>
          <dd>${this.shown}</dd>
          ${Object.entries(stateObj.attributes)
            .filter(([key, value]) => value !== null && !["friendly_name", "icon", "device_type", "platform"].includes(key))
            .map(([key, value]) => html`<dt>${key}</dt><dd>${Array.isArray(value) ? value.join(", ") : String(value)}</dd>`)}
        </dl>
        <p>In Home Assistant this is its own dialog, with history and settings.</p>
      </div>`,
    });
  }

  static styles = [
    fullCardStyles,
    css`
      .info {
        padding: 0 24px 24px;
      }
      .big {
        margin: 4px 0 18px;
        font-size: 1.8rem;
        font-weight: 300;
      }
      dl {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: 6px 16px;
        margin: 0 0 18px;
        font-size: 0.9em;
      }
      dt,
      p {
        color: var(--secondary-text-color);
      }
      dd {
        margin: 0;
        text-align: right;
        overflow-wrap: anywhere;
      }
      p {
        margin: 0;
        font-size: 0.9em;
      }
    `,
  ];
}

customElements.define("demo-dialogs", DemoDialogs);
