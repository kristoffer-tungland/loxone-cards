/** The app's symbol for presence: a person standing in a ring. */

import { css, html } from "lit";

import type { HassEntityState, HomeAssistant } from "../types";

/** What older versions of PyLoxone set on every presence sensor. */
const PYLOXONE_ICON = "mdi:motion-sensor";

export function renderPresenceIcon(active: boolean, own?: HassEntityState, hass?: HomeAssistant) {
  const icon = own?.attributes.icon;
  // An icon that the user chose is kept.
  if (icon && icon !== PYLOXONE_ICON) {
    return html`<ha-state-icon class="icon ${active ? "on" : ""}" .hass=${hass} .stateObj=${own}></ha-state-icon>`;
  }
  return html`<span class="icon ${active ? "on" : ""}"
    ><svg class="presence-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="4.2" r="2.7"></circle>
      <path d="M10.6 18l-.8-5.4H8.4v-1.9a3.6 3.6 0 0 1 7.2 0v1.9h-1.4l-.8 5.4z"></path>
      <path d="M6.6 14.2C3.7 14.9 1.5 16 1.5 17.7c0 2.7 4.7 4.5 10.5 4.5s10.5-1.8 10.5-4.5c0-1.7-2.2-2.8-5.1-3.5"></path>
    </svg></span
  >`;
}

export const presenceIconStyles = css`
  .presence-icon {
    display: block;
    width: var(--lx-icon, 30px);
    height: var(--lx-icon, 30px);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
`;
