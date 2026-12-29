/** The sliding switch shared by the cards. */

import { css, html } from "lit";

export function renderSwitch(on: boolean, available: boolean, label: string, toggle: () => void) {
  return html`<button
    class="switch ${on ? "on" : ""}"
    role="switch"
    aria-checked=${on ? "true" : "false"}
    aria-label=${label}
    ?disabled=${!available}
    @pointerdown=${(ev: Event) => ev.stopPropagation()}
    @click=${(ev: Event) => {
      ev.stopPropagation();
      toggle();
    }}
  >
    <span class="knob"></span>
  </button>`;
}

export const switchStyles = css`
  /* As in the Loxone app: a dark rounded square with a narrow pill inside;
     white on the left when off, coloured on the right when on. */
  .switch {
    all: unset;
    touch-action: manipulation;
    box-sizing: border-box;
    flex: none;
    position: relative;
    width: var(--lx-control);
    height: var(--lx-control);
    border-radius: 10px;
    background: var(--lx-control-bg);
    cursor: pointer;
  }
  .knob {
    position: absolute;
    top: 5px;
    bottom: 5px;
    left: 5px;
    width: 13px;
    box-sizing: border-box;
    padding: 2px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--primary-text-color) 40%, transparent);
    transition: transform 0.2s ease;
  }
  .knob::after {
    content: "";
    display: block;
    height: 100%;
    border-radius: 6px;
    background: #fff;
    transition: background 0.2s ease;
  }
  .switch.on .knob {
    transform: translateX(calc(var(--lx-control) - 23px));
  }
  .switch.on .knob::after {
    background: var(--lx-light);
  }
  .switch:focus-visible {
    outline: 2px solid var(--primary-color);
  }
  .switch:disabled {
    opacity: 0.4;
    cursor: default;
  }
`;
