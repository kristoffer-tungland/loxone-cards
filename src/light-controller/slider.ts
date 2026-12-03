/** The dimmer slider shared by the light cards. */

import { css, html } from "lit";

import { brightnessPct } from "./model";

export interface SliderOptions {
  value: number;
  /** Default 0..100 in steps of 1. */
  min?: number;
  max?: number;
  step?: number;
  on: boolean;
  available: boolean;
  label: string;
  /** While dragging. */
  drag: (value: number) => void;
  /** On release, for any value. */
  commit?: (value: number) => void;
  /** On release, for a light: the service and data to call. */
  release?: (service: "turn_on" | "turn_off", data: Record<string, unknown>) => void;
}

export function renderSlider(options: SliderOptions) {
  const { value, on, available, label, drag, commit, release, min = 0, max = 100, step = 1 } = options;
  const fill = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
  return html`<div
    class="slider ${on ? "on" : ""}"
    @click=${(ev: Event) => ev.stopPropagation()}
    @pointerdown=${(ev: Event) => ev.stopPropagation()}
  >
    <div class="slider-fill" style=${`--value: ${fill}`}></div>
    <div class="slider-grip" style=${`--value: ${fill}`}></div>
    <input
      type="range"
      min=${min}
      max=${max}
      step=${step}
      .value=${String(value)}
      aria-label=${label}
      ?disabled=${!available}
      @input=${(ev: Event) => drag(Number((ev.target as HTMLInputElement).value))}
      @change=${(ev: Event) => {
        const pct = Number((ev.target as HTMLInputElement).value);
        if (commit) commit(pct);
        else if (pct <= 0) release?.("turn_off", {});
        else release?.("turn_on", { brightness_pct: brightnessPct(pct) });
      }}
    />
  </div>`;
}

export const sliderStyles = css`
  /* Dimmer slider in the shape of Home Assistant's own: rounded, a faint
     track, a solid fill and a white grip line just inside its end. */
  .slider {
    position: relative;
    flex: 1;
    min-width: 0;
    /* A touch lower than the switch button: the bright fill looks bigger. */
    height: calc(var(--lx-control) - 4px);
    border-radius: 8px;
    background: color-mix(in srgb, var(--lx-light) 20%, transparent);
    overflow: hidden;
    --grip-space: 20px;
  }
  .slider:not(.on) {
    background: color-mix(in srgb, var(--primary-text-color) 12%, transparent);
  }
  .slider-fill {
    position: absolute;
    inset: 0 auto 0 0;
    /* The fill always holds the grip, as in the built-in slider. */
    width: calc(var(--grip-space) + (100% - var(--grip-space)) * var(--value) / 100);
    background: var(--lx-light);
    border-radius: inherit;
    transition: width 0.15s ease;
  }
  /* Off: an empty track, as the built-in slider shows it. */
  .slider:not(.on) .slider-fill,
  .slider:not(.on) .slider-grip {
    display: none;
  }
  .slider-grip {
    position: absolute;
    top: 25%;
    height: 50%;
    width: 4px;
    border-radius: 2px;
    background: #fff;
    left: calc(var(--grip-space) + (100% - var(--grip-space)) * var(--value) / 100 - 12px);
    transition: left 0.15s ease;
    pointer-events: none;
  }
  .slider input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
`;
