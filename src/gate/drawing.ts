/** The garage or gate beside the buttons, as far open as it is. */

import { css, svg, type SVGTemplateResult } from "lit";

import type { GateKind } from "./model";

/** The opening, inside the frame. */
const X = 12;
const Y = 14;
const W = 136;
const H = 99;

function leaf(kind: GateKind, share: number): SVGTemplateResult {
  if (kind === "garage") {
    // Sections that roll up; the last edge stays in sight.
    const part = H / 4;
    return svg`<g class="part" style=${`transform: translateY(${-share * (H - 7)}px)`}>
      ${[0, 1, 2, 3].map((n) => svg`<rect class="panel" x=${X} y=${Y + n * part} width=${W} height=${part - 1.5}></rect>`)}
      ${[0, 1, 2, 3].map((n) => svg`<rect class="pane" x=${X + 8 + n * 32} y=${Y + part + 6} width="24" height="10" rx="1"></rect>`)}
      <path class="handle" d=${`M${X + W / 2 - 9} ${Y + H - 11}h18`}></path>
    </g>`;
  }
  if (kind === "gate") {
    // A slatted gate that slides aside.
    const count = 11;
    const step = W / count;
    return svg`<g class="part" style=${`transform: translateX(${-share * (W - 9)}px)`}>
      ${Array.from({ length: count }, (_, n) => svg`<rect class="panel" x=${X + n * step + 2} y=${Y + 26} width=${step - 4} height=${H - 32}></rect>`)}
      <rect class="panel" x=${X} y=${Y + 32} width=${W} height="6"></rect>
      <rect class="panel" x=${X} y=${Y + H - 18} width=${W} height="6"></rect>
    </g>`;
  }
  // Two halves that fold to the sides.
  const half = W / 2;
  const side = (mirror: boolean) => svg`<g transform=${mirror ? `translate(${2 * X + W} 0) scale(-1 1)` : "translate(0 0)"}>
    <g class="part" style=${`transform-origin: ${X}px 0; transform: scaleX(${1 - 0.86 * share})`}>
      ${[0, 1].map((n) => svg`<rect class="panel" x=${X + (n * half) / 2} y=${Y} width=${half / 2 - 1.5} height=${H}></rect>`)}
      ${[0, 1].map((n) => svg`<rect class="pane" x=${X + (n * half) / 2 + 7} y=${Y + 12} width=${half / 2 - 15} height="26" rx="1"></rect>`)}
    </g>
  </g>`;
  return svg`${side(false)}${side(true)}`;
}

/** `share` is the open share, 0–1; null leaves the opening empty. */
export function renderGate(kind: GateKind, share: number | null) {
  return svg`<svg class="gate-drawing" viewBox="0 0 160 120" aria-hidden="true">
    <defs>
      <clipPath id="opening"><rect x=${X} y=${Y} width=${W} height=${H}></rect></clipPath>
    </defs>
    ${kind === "gate" ? "" : svg`<rect class="inside" x=${X} y=${Y} width=${W} height=${H}></rect>`}
    <g clip-path="url(#opening)">${share === null ? "" : leaf(kind, share)}</g>
    ${kind === "gate"
      ? svg`<path class="frame" d="M8 113V32M152 113V32"></path>`
      : svg`<path class="frame" d="M8.5 113V10.5h143V113"></path>`}
    <path class="ground" d="M2 113.5h156"></path>
  </svg>`;
}

export const gateDrawingStyles = css`
  .gate-drawing {
    display: block;
    width: 100%;
    height: 100%;
    --gt-panel: color-mix(in srgb, var(--primary-text-color) 62%, var(--card-background-color, #1c1c1c));
  }
  .gate-drawing .part {
    transition: transform 0.6s ease;
  }
  .gate-drawing .inside {
    fill: color-mix(in srgb, var(--primary-text-color) 9%, var(--card-background-color, #1c1c1c));
  }
  .gate-drawing .panel {
    fill: var(--gt-panel);
  }
  .gate-drawing .pane {
    fill: color-mix(in srgb, #7fbfe8 55%, var(--card-background-color, #1c1c1c));
  }
  .gate-drawing .handle,
  .gate-drawing .frame,
  .gate-drawing .ground {
    fill: none;
    stroke: color-mix(in srgb, var(--primary-text-color) 30%, var(--card-background-color, #1c1c1c));
    stroke-width: 7;
  }
  .gate-drawing .handle {
    stroke-width: 3;
    stroke-linecap: round;
  }
  .gate-drawing .ground {
    stroke-width: 2;
    stroke-linecap: round;
  }
  @media (prefers-reduced-motion: reduce) {
    .gate-drawing .part {
      transition: none;
    }
  }
`;
