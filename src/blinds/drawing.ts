/** The window beside the buttons, with the blind as far down and its slats as tilted as they are. */

import { css, svg, type SVGTemplateResult } from "lit";

import type { BlindView } from "./model";

/** The glass, inside the frame. */
const X = 7;
const Y = 7;
const W = 106;
const H = 116;
const SLAT = 9;

function shade(view: BlindView): SVGTemplateResult {
  const share = (view.position ?? 0) / 100;
  if (view.kind === "window") {
    // The sash slides aside as the window opens.
    return svg`<g class="part" style=${`transform: translateX(${-share * (W - 14)}px)`}>
      <rect class="sash" x=${X + 2} y=${Y + 2} width=${W - 4} height=${H - 4} rx="2"></rect>
      <path class="line" d=${`M${X + W - 10} ${Y + H / 2 - 9}v18`}></path>
    </g>`;
  }
  if (view.kind === "curtain") {
    const half = W / 2;
    // Never quite gone: an open curtain hangs at the sides.
    const width = 0.14 + 0.86 * share;
    const side = (mirror: boolean) => svg`<g transform=${mirror ? `translate(${2 * X + W} 0) scale(-1 1)` : "translate(0 0)"}>
      <g class="part" style=${`transform-origin: ${X}px 0; transform: scaleX(${width})`}>
        <rect class="cloth" x=${X} y=${Y} width=${half} height=${H}></rect>
        ${[1, 2, 3, 4].map((n) => svg`<path class="fold" d=${`M${X + (half * n) / 5} ${Y}v${H}`}></path>`)}
      </g>
    </g>`;
    return svg`${side(false)}${side(true)}`;
  }
  if (view.kind === "awning") {
    // Out over the window, its front edge lower the further it is out.
    return svg`<g class="part" style=${`transform-origin: 0 ${Y}px; transform: scaleY(${0.08 + 0.92 * share})`}>
      ${[0, 1, 2, 3, 4, 5].map(
        (n) => svg`<rect class=${n % 2 ? "stripe" : "cloth"} x=${X + (W * n) / 6} y=${Y} width=${W / 6 + 0.3} height="58"></rect>`,
      )}
    </g>`;
  }
  if (view.kind === "shutter") {
    // A roller blind: one plain sheet.
    return svg`<g class="part" style=${`transform: translateY(${(share - 1) * (H + 3)}px)`}>
      <rect class="cloth" x=${X} y=${Y} width=${W} height=${H - 2}></rect>
      <rect class="hem" x=${X} y=${Y + H - 5} width=${W} height="5" rx="1"></rect>
    </g>`;
  }
  // All the slats on one sheet, which slides down behind the top of the frame.
  const slats = Math.ceil(H / SLAT);
  // Level slats are seen from the edge; closed ones overlap.
  const tilt = 0.2 + 0.72 * ((view.slats ?? 100) / 100);
  const top = Y + H - slats * SLAT;
  return svg`<g class="part" style=${`transform: translateY(${(share - 1) * (H + 3)}px)`}>
    ${[0.2, 0.8].map((at) => svg`<path class="cord" d=${`M${X + W * at} ${Y - 5}v${H}`}></path>`)}
    ${Array.from({ length: slats }, (_, n) => {
      const middle = top + SLAT * (n + 0.5);
      return svg`<rect class="slat part" x=${X} y=${middle - SLAT / 2} width=${W} height=${SLAT} rx="1"
        style=${`transform-origin: 0 ${middle}px; transform: scaleY(${tilt})`}></rect>`;
    })}
    <rect class="rail" x=${X} y=${Y + H - 3} width=${W} height="4" rx="1"></rect>
  </g>`;
}

export function renderDrawing(view: BlindView, id = "glass") {
  return svg`<svg class="drawing" viewBox="0 0 120 130" aria-hidden="true">
    <defs>
      <clipPath id=${id}><rect x=${X} y=${Y} width=${W} height=${H} rx="3"></rect></clipPath>
    </defs>
    <rect class="glass" x=${X} y=${Y} width=${W} height=${H} rx="3"></rect>
    ${view.kind === "window" ? "" : svg`<path class="mullion" d=${`M60 ${Y}v${H}`}></path>`}
    <g clip-path=${`url(#${id})`}>${view.position === null ? "" : shade(view)}</g>
    <rect class="frame" x="4.5" y="4.5" width="111" height="121" rx="5"></rect>
  </svg>`;
}

export const drawingStyles = css`
  .drawing {
    display: block;
    width: 100%;
    height: 100%;
    --bl-shade: color-mix(in srgb, var(--primary-text-color) 62%, var(--card-background-color, #1c1c1c));
  }
  .drawing .part {
    transition: transform 0.6s ease;
  }
  .glass {
    fill: color-mix(in srgb, #7fbfe8 34%, var(--card-background-color, #1c1c1c));
  }
  .mullion,
  .frame {
    fill: none;
    stroke: color-mix(in srgb, var(--primary-text-color) 30%, var(--card-background-color, #1c1c1c));
    stroke-width: 5;
  }
  .mullion {
    stroke-width: 3;
  }
  .slat,
  .cloth {
    fill: var(--bl-shade);
  }
  .stripe {
    fill: color-mix(in srgb, var(--bl-shade) 55%, var(--card-background-color, #1c1c1c));
  }
  .hem {
    fill: color-mix(in srgb, var(--primary-text-color) 85%, var(--card-background-color, #1c1c1c));
  }
  .rail {
    fill: var(--bl-shade);
  }
  .cord,
  .fold,
  .line {
    fill: none;
    stroke: var(--bl-shade);
    stroke-width: 1;
  }
  .fold {
    stroke: color-mix(in srgb, var(--bl-shade) 60%, var(--card-background-color, #1c1c1c));
    stroke-width: 2;
  }
  .sash {
    fill: color-mix(in srgb, #7fbfe8 45%, transparent);
    stroke: var(--bl-shade);
    stroke-width: 4;
  }
  .line {
    stroke-width: 3;
    stroke-linecap: round;
  }
  @media (prefers-reduced-motion: reduce) {
    .drawing .part {
      transition: none;
    }
  }
`;
