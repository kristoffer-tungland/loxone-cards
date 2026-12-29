/** Stand-ins for the few Home Assistant elements the cards use. */

import { LitElement, css, html, nothing, svg } from "lit";
import icons from "virtual:icons";

import type { HassEntityState } from "../src/types";

class HaCard extends LitElement {
  static properties = { header: {} };
  header?: string;

  protected render() {
    return html`${this.header ? html`<h1>${this.header}</h1>` : nothing}<slot></slot>`;
  }

  static styles = css`
    :host {
      display: block;
      position: relative;
      background: var(--ha-card-background, var(--card-background-color));
      color: var(--primary-text-color);
      border: var(--ha-card-border-width, 1px) solid var(--divider-color);
      border-radius: var(--ha-card-border-radius, 12px);
    }
    h1 {
      margin: 0;
      padding: 12px 16px;
      font-size: 1.3em;
      font-weight: 400;
    }
  `;
}

/** Every other Material Design icon, fetched when one is asked for. */
let allIcons: Promise<Record<string, string>> | undefined;

async function iconPath(name: string): Promise<string | undefined> {
  if (icons[name]) return icons[name];
  allIcons ??= import("@mdi/js") as unknown as Promise<Record<string, string>>;
  return (await allIcons)[exportName(name)];
}

const exportName = (name: string): string =>
  `mdi${name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("")}`;

class HaIcon extends LitElement {
  static properties = { icon: {}, _path: { state: true } };
  icon?: string;
  private _path?: string;

  protected willUpdate(changed: Map<string, unknown>): void {
    if (!changed.has("icon")) return;
    const name = this.icon?.replace(/^mdi:/, "") ?? "";
    this._path = icons[name];
    if (this._path || !this.icon?.startsWith("mdi:")) return;
    void iconPath(name).then((path) => {
      if (this.icon === `mdi:${name}`) this._path = path;
    });
  }

  protected render() {
    return html`<svg viewBox="0 0 24 24" aria-hidden="true">
      ${this._path ? svg`<path d=${this._path}></path>` : nothing}
    </svg>`;
  }

  static styles = css`
    :host {
      display: inline-flex;
      flex: none;
      width: var(--mdc-icon-size, 24px);
      height: var(--mdc-icon-size, 24px);
    }
    svg {
      width: 100%;
      height: 100%;
      fill: currentColor;
    }
  `;
}

/** The icon Home Assistant would choose for the state. */
export function stateIcon(stateObj: HassEntityState | undefined): string {
  if (!stateObj) return "mdi:bookmark-outline";
  const { attributes: a, state, entity_id } = stateObj;
  if (typeof a.icon === "string") return a.icon;
  switch (entity_id.split(".")[0]) {
    case "light":
      return "mdi:lightbulb";
    case "cover":
      if (a.device_class === "garage") return state === "closed" ? "mdi:garage" : "mdi:garage-open";
      if (a.device_class === "gate") return state === "closed" ? "mdi:gate" : "mdi:gate-open";
      if (a.device_class === "awning") return "mdi:awning-outline";
      if (a.device_class === "curtain") return state === "closed" ? "mdi:curtains-closed" : "mdi:curtains";
      if (a.device_class === "window") return state === "closed" ? "mdi:window-closed-variant" : "mdi:window-open-variant";
      if (a.device_class === "shutter") return state === "closed" ? "mdi:window-shutter" : "mdi:window-shutter-open";
      return state === "closed" ? "mdi:blinds-horizontal-closed" : "mdi:blinds-horizontal";
    case "lock":
      return state === "locked" ? "mdi:lock" : "mdi:lock-open";
    case "climate":
      return "mdi:thermostat";
    case "fan":
      return "mdi:fan";
    case "select":
      return "mdi:format-list-bulleted";
    case "scene":
      return "mdi:palette";
    case "button":
      return "mdi:gesture-tap-button";
    case "media_player":
      return "mdi:speaker";
    case "switch":
      return state === "on" ? "mdi:toggle-switch-variant" : "mdi:toggle-switch-variant-off";
    case "number":
      return "mdi:ray-vertex";
    case "binary_sensor":
      return a.device_class === "moisture" ? (state === "on" ? "mdi:water" : "mdi:water-off") : "mdi:checkbox-blank-circle-outline";
    default:
      return a.device_class === "power" ? "mdi:flash" : "mdi:eye";
  }
}

class HaStateIcon extends LitElement {
  static properties = { hass: { attribute: false }, stateObj: { attribute: false }, icon: {} };
  stateObj?: HassEntityState;
  icon?: string;

  protected render() {
    return html`<ha-icon .icon=${this.icon ?? stateIcon(this.stateObj)}></ha-icon>`;
  }

  static styles = css`
    :host {
      display: inline-flex;
      flex: none;
    }
  `;
}

customElements.define("ha-card", HaCard);
customElements.define("ha-icon", HaIcon);
customElements.define("ha-state-icon", HaStateIcon);
