import { css, html, nothing } from "lit";

import { BlockCard, type BlockCardConfig, type BlockSummary } from "../block/card";
import type { StringKey } from "../localize";
import type { HassEntityState } from "../types";
import { contactIds, windowsStatus, windowsView, type Contact, type Position, type WindowsConfig, type WindowsView } from "./model";

export const WI_CARD_TAG = "loxone-windows-card";
export const WI_EDITOR_TAG = "loxone-windows-card-editor";

export interface WindowsCardConfig extends BlockCardConfig, WindowsConfig {
  /** Full layout: the closed ones too (default). */
  show_closed?: boolean;
}

const TEXTS: Record<Position, StringKey> = {
  open: "wi_open",
  tilted: "wi_tilted",
  unlocked: "wi_unlocked",
  offline: "wi_offline",
  closed: "wi_closed",
  locked: "wi_locked",
};

const isQuiet = ({ position }: Contact): boolean => position === "closed" || position === "locked";

export class LoxoneWindowsCard extends BlockCard<WindowsCardConfig> {
  protected readonly domain = "";
  protected readonly missing = "wi_missing" as const;

  static getConfigElement(): HTMLElement {
    return document.createElement(WI_EDITOR_TAG);
  }

  static getStubConfig(): WindowsCardConfig {
    return { type: `custom:${WI_CARD_TAG}` };
  }

  setConfig(config: WindowsCardConfig): void {
    if (config?.entities !== undefined && !Array.isArray(config.entities)) throw new Error("'entities' must be a list of contacts");
    const { entity: _, ...rest } = config ?? {};
    super.setConfig(config && (rest as WindowsCardConfig));
  }

  /** The contacts have no entity in common. */
  protected get _stateObj(): HassEntityState | undefined {
    if (!this.hass || !contactIds(this.hass, this._config!).length) return undefined;
    return {
      entity_id: "",
      state: "on",
      attributes: { friendly_name: this._config!.monitor ?? this._t("wi_title") },
      last_changed: "",
      last_updated: "",
    };
  }

  protected related(): string[] {
    return contactIds(this.hass!, this._config!);
  }

  private _view(): WindowsView {
    return windowsView(this.hass!, this._config!);
  }

  protected summary(): BlockSummary {
    const view = this._view();
    const { open, tilted, unlocked, offline } = view.count;
    return {
      icon: open ? "mdi:window-open" : tilted ? "mdi:window-open-variant" : "mdi:window-closed",
      tone: offline ? "alarm" : open || tilted || unlocked ? "warn" : "on",
      status: windowsStatus(view).map(({ key, count }) => this._t(key, { count })).join(", "),
    };
  }

  /** As in the app: the list says it all. */
  protected picture() {
    return nothing;
  }

  protected content() {
    const { contacts } = this._view();
    const shown = this._config!.show_closed === false ? contacts.filter((contact) => !isQuiet(contact)) : contacts;
    return html`${shown.map((contact) => this._renderContact(contact))}`;
  }

  private _renderContact(contact: Contact) {
    const { entityId, name, place, door, position } = contact;
    const open = position === "open" || position === "tilted";
    const kind = door ? "door" : "window";
    const icon =
      position === "locked" && door ? "mdi:door-closed-lock"
      : position === "tilted" && !door ? "mdi:window-open-variant"
      : `mdi:${kind}-${open ? "open" : "closed"}`;
    const tone = position === "offline" ? "alarm" : open || position === "unlocked" ? "warn" : "on";
    return html`<button class="item" @click=${() => this._openEntity(entityId, name)}>
      <ha-icon class="icon ${tone}" .icon=${icon}></ha-icon>
      <span class="text">
        <span class="title">${name}</span>
        ${place && place !== name ? html`<span class="small">${place}</span>` : nothing}
      </span>
      <span class="value ${tone}">${this._t(TEXTS[position])}</span>
    </button>`;
  }

  static styles = [
    BlockCard.styles,
    css`
      .item {
        --lx-icon: 24px;
      }
      .value {
        font-weight: 600;
      }
      .value.on {
        color: var(--lx-green);
      }
      .value.warn {
        color: var(--lx-warning);
      }
      .value.alarm {
        color: var(--lx-critical);
      }
      /* Readable as text on a light theme. */
      :host([light-theme]) .value.on {
        color: color-mix(in srgb, var(--lx-green) 50%, #000);
      }
      :host([light-theme]) .value.warn {
        color: color-mix(in srgb, var(--lx-warning) 50%, #000);
      }
    `,
  ];
}
