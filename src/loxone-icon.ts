/**
 * An entity's icon: the one set in Home Assistant, else the one its block was
 * given in Loxone Config, else what the card or Home Assistant would show.
 *
 * PyLoxone names the block's icon in the attribute `loxone_icon` and hands out
 * the file at `/api/loxone/icon/<path>`, to users who are logged in.
 */

import { LitElement, css, html, type PropertyValues, type TemplateResult } from "lit";

import type { HassEntityState, HomeAssistant } from "./types";

export const LOXONE_ICON_TAG = "loxone-cards-icon";

/** What PyLoxone sets by itself on some entities; not a choice of the user. */
const PYLOXONE_ICONS = new Set([
  "mdi:brightness-4",
  "mdi:brightness-6",
  "mdi:calendar-clock",
  "mdi:eyedropper-variant",
  "mdi:fan",
  "mdi:gesture-tap-button",
  "mdi:hubspot",
  "mdi:information-outline",
  "mdi:lightbulb",
  "mdi:lightbulb-group",
  "mdi:motion-sensor",
  "mdi:power-plug-off",
]);

/** The icon that the user chose for the entity in Home Assistant. */
export function ownIcon(stateObj: HassEntityState | undefined, hass?: HomeAssistant): string | undefined {
  const icon = stateObj?.attributes.icon;
  if (typeof icon !== "string" || !icon) return undefined;
  return PYLOXONE_ICONS.has(icon) && hass?.entities?.[stateObj!.entity_id]?.icon !== icon ? undefined : icon;
}

/** The path of the block's own icon on the Miniserver. */
export function blockIcon(stateObj: HassEntityState | undefined): string | undefined {
  const icon = stateObj?.attributes.loxone_icon;
  return typeof icon === "string" && icon ? icon : undefined;
}

/** A file as an address for CSS or an image; nothing that could do more than show a picture. */
export async function dataUrl(response: Response): Promise<string | undefined> {
  const type = response.headers.get("content-type")?.split(";")[0].trim();
  if (!response.ok || !type || !/^image\/(svg\+xml|png|jpeg)$/.test(type)) return undefined;
  const bytes = new Uint8Array(await response.arrayBuffer());
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return `data:${type};base64,${btoa(text)}`;
}

/** How long a file that could not be had is left alone. */
const RETRY_MS = 60_000;

const files = new Map<string, Promise<string | undefined>>();

/** The file, asked for once per icon; undefined when there is none to be had. */
export function loadIcon(hass: HomeAssistant, icon: string): Promise<string | undefined> {
  let file = files.get(icon);
  if (!file) {
    const path = icon.split("/").map(encodeURIComponent).join("/");
    file = (hass.fetchWithAuth?.(`/api/loxone/icon/${path}`).then(dataUrl) ?? Promise.resolve(undefined))
      // An older PyLoxone, or no connection to the Miniserver.
      .catch(() => undefined);
    files.set(icon, file);
    void file.then((url) => {
      if (!url) setTimeout(() => files.delete(icon), RETRY_MS);
    });
  }
  return file;
}

/** Shows the block's icon in the text colour, and its slot until there is one. */
export class LoxoneCardsIcon extends LitElement {
  static properties = {
    hass: { attribute: false },
    icon: {},
    _url: { state: true },
  };

  hass?: HomeAssistant;
  icon?: string;
  private _url?: string;
  /** What `_url` belongs to. */
  private _asked?: string;

  protected willUpdate(_changed: PropertyValues): void {
    if (!this.hass) return;
    // Asked for again when a failed request is long enough ago.
    if (this.icon === this._asked && (!this.icon || this._url || files.has(this.icon))) return;
    const icon = (this._asked = this.icon);
    this._url = undefined;
    if (!icon) return;
    void loadIcon(this.hass, icon).then((url) => {
      if (this._asked === icon) this._url = url;
    });
  }

  protected render() {
    if (!this._url) return html`<slot></slot>`;
    // A photo has no outline to colour.
    if (this._url.startsWith("data:image/jpeg")) return html`<img alt="" src=${this._url} />`;
    return html`<span style=${`--file: url("${this._url}")`}></span>`;
  }

  static styles = css`
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    span,
    img {
      display: block;
      width: var(--mdc-icon-size, 24px);
      height: var(--mdc-icon-size, 24px);
    }
    img {
      object-fit: contain;
    }
    /* Loxone draws in black; as a mask the picture takes the card's colour. */
    span {
      background: currentColor;
      -webkit-mask: var(--file) center / contain no-repeat;
      mask: var(--file) center / contain no-repeat;
    }
  `;
}

/**
 * The icon of an entity. `drawing` is what the card shows for a block without
 * an icon of its own, instead of Home Assistant's icon.
 */
export function entityIcon(
  hass: HomeAssistant | undefined,
  stateObj: HassEntityState | undefined,
  cls = "",
  drawing?: TemplateResult,
): TemplateResult {
  const standard = (name: string) => html`<ha-state-icon class=${name} .hass=${hass} .stateObj=${stateObj}></ha-state-icon>`;
  if (ownIcon(stateObj, hass)) return standard(cls);
  const icon = blockIcon(stateObj);
  if (!icon) return drawing ?? standard(cls);
  return html`<loxone-cards-icon class=${cls} .hass=${hass} .icon=${icon}>${drawing ?? standard("")}</loxone-cards-icon>`;
}
