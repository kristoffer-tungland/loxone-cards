/**
 * The small window of the Loxone app: filled as far as the blind is closed,
 * with an arrow while it moves and an A while the sun automation is on.
 */

import { css, html, svg } from "lit";

import type { HassEntityState, HomeAssistant } from "../types";
import type { BlindView } from "./model";

/** The opening inside the frame, in a 24 x 24 icon. */
const X = 6.6;
const Y = 5.1;
const W = 10.8;
const H = 13.8;

const rect = (x: number, y: number, width: number, height: number) =>
  svg`<rect class="fill" x=${x} y=${y} width=${Math.max(0, width)} height=${Math.max(0, height)} rx="0.6"></rect>`;

function filling({ kind, position }: Pick<BlindView, "kind" | "position">) {
  const share = (position ?? 0) / 100;
  if (kind === "window") return rect(X, Y, W * (1 - share), H);
  if (share <= 0) return "";
  if (kind === "curtain") {
    const width = (W / 2) * share;
    return [rect(X, Y, width, H), rect(X + W - width, Y, width, H)];
  }
  if (kind === "awning") return rect(X, Y, W, (H / 2) * share);
  if (kind === "blind") {
    // Slats.
    const count = Math.max(1, Math.round(5 * share));
    return Array.from({ length: count }, (_, n) => rect(X, Y + n * (H / 5), W, H / 5 - 1.1));
  }
  return rect(X, Y, W, H * share);
}

export type BlindBadge = "opening" | "closing" | "auto" | null;

export const blindBadge = (view: BlindView): BlindBadge => view.moving ?? (view.sun?.on ? "auto" : null);

export function renderBlindIcon(view: Pick<BlindView, "kind" | "position">, badge: BlindBadge, own?: HassEntityState, hass?: HomeAssistant) {
  // An icon that the user chose is kept.
  if (own?.attributes.icon) {
    return html`<ha-state-icon class="icon ${badge ? "on" : ""}" .hass=${hass} .stateObj=${own}></ha-state-icon>`;
  }
  // Several icons share a shadow root; those with the same id have the same mask.
  const mask = badge ? "badge-cut" : "no-cut";
  return html`<span class="icon"
    ><svg class="blind-icon" viewBox="0 0 24 24" aria-hidden="true">
      <mask id=${mask}>
        <rect width="24" height="24" fill="#fff"></rect>
        ${badge ? svg`<rect x="13.2" y="0" width="10.8" height="13" rx="2" fill="#000"></rect>` : ""}
      </mask>
      <g mask=${`url(#${mask})`}>
        <rect class="frame-line" x="4.25" y="2.75" width="15.5" height="18.5" rx="1.8"></rect>
        ${filling(view)}
      </g>
      ${badge === "opening" ? svg`<path class="badge" d="M19 11.5V2.5M15.6 5.9L19 2.5l3.4 3.4"></path>` : ""}
      ${badge === "closing" ? svg`<path class="badge" d="M19 2.5v9M15.6 8.1L19 11.5l3.4-3.4"></path>` : ""}
      ${badge === "auto" ? svg`<path class="badge" d="M15.2 11.3L18.9 1.8l3.7 9.5M16.4 8.3h5"></path>` : ""}
    </svg></span
  >`;
}

export const blindIconStyles = css`
  /* The A of the sun automation on a button. */
  .letter {
    font-size: 20px;
    font-weight: 400;
    line-height: 1;
  }
  .blind-icon {
    display: block;
    width: var(--lx-icon, 30px);
    height: var(--lx-icon, 30px);
    color: var(--primary-text-color);
  }
  .blind-icon .frame-line,
  .blind-icon .badge {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
  }
  .blind-icon .fill {
    fill: currentColor;
  }
  .blind-icon .badge {
    stroke: var(--lx-green);
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
`;
