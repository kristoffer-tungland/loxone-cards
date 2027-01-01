/** The mood button and its menu, shared by the light cards. */

import { css, html, nothing, svg } from "lit";

import { closedByButton, showFrom } from "../popover";

/**
 * Three overlapping circles, the Loxone symbol for the mood list: one on top
 * at full strength, the two below fading out (left faintest), as in the app.
 */
export const MOODS_ICON = svg`<svg viewBox="0 0 24 24" aria-hidden="true">
  <circle cx="7.5" cy="15" r="6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.25"></circle>
  <circle cx="16.5" cy="15" r="6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.55"></circle>
  <circle cx="12" cy="8.5" r="6" fill="none" stroke="currentColor" stroke-width="1.6"></circle>
</svg>`;

/** Show a mood menu under its button, kept on screen; a second press closes it. */
export function openMoodMenu(button: HTMLElement, root: ParentNode | null): void {
  const popover = root?.querySelector<HTMLElement>(".mood-popover");
  if (!popover?.showPopover || closedByButton(button, popover)) return;
  const rect = button.getBoundingClientRect();
  popover.style.left = `${Math.round(rect.left)}px`;
  popover.style.top = `${Math.round(rect.bottom + 4)}px`;
  showFrom(button, popover);
  // Open upwards and keep it on screen.
  const menu = popover.getBoundingClientRect();
  if (menu.bottom > window.innerHeight - 8) {
    popover.style.top = `${Math.max(8, Math.round(rect.top - menu.height - 4))}px`;
  }
  if (menu.right > window.innerWidth - 8) {
    popover.style.left = `${Math.max(8, Math.round(window.innerWidth - menu.width - 8))}px`;
  }
}

export function closeMoodMenu(root: ParentNode | null): void {
  root?.querySelector<HTMLElement>(".mood-popover")?.hidePopover?.();
}

export function renderMoodButton(label: string, disabled: boolean, open: (ev: Event) => void, compact = false, icon: unknown = MOODS_ICON) {
  return html`<button
    class="moods ${compact ? "compact" : ""}"
    aria-haspopup="listbox"
    aria-label=${label}
    ?disabled=${disabled}
    @pointerdown=${(ev: Event) => ev.stopPropagation()}
    @click=${open}
  >
    ${icon}${compact ? nothing : html`<ha-icon icon="mdi:chevron-down"></ha-icon>`}
  </button>`;
}

export function renderMoodMenu(
  label: string,
  moods: string[],
  selected: string | string[] | null,
  pick: (mood: string) => void,
  format = (mood: string) => mood,
) {
  const chosen = (mood: string) => (Array.isArray(selected) ? selected.includes(mood) : mood === selected);
  return html`<div
    class="mood-popover"
    popover="auto"
    role="listbox"
    aria-label=${label}
    @click=${(ev: Event) => ev.stopPropagation()}
    @pointerdown=${(ev: Event) => ev.stopPropagation()}
  >
    ${moods.map(
      (mood) => html`<button
        class="mood ${chosen(mood) ? "selected" : ""}"
        role="option"
        aria-selected=${chosen(mood) ? "true" : "false"}
        @click=${() => pick(mood)}
      >
        ${format(mood)}
      </button>`,
    )}
  </div>`;
}

export const moodStyles = css`
  /* The mood list button: three circles and a chevron. */
  .moods {
    all: unset;
    touch-action: manipulation;
    box-sizing: border-box;
    flex: none;
    height: 40px;
    padding: 0 6px 0 10px;
    border-radius: 8px;
    background: var(--lx-control-bg);
    display: flex;
    align-items: center;
    gap: 2px;
    cursor: pointer;
    color: var(--primary-text-color);
    --mdc-icon-size: 18px;
  }
  .moods.compact {
    width: var(--lx-control);
    height: var(--lx-control);
    padding: 0;
    justify-content: center;
  }
  .moods svg {
    width: 22px;
    height: 22px;
  }
  .moods:focus-visible,
  .mood:focus-visible {
    outline: 2px solid var(--primary-color);
  }
  .moods:disabled {
    opacity: 0.4;
    cursor: default;
  }
  /* Mood menu: a popover in the top layer, so the grid cannot clip it. */
  .mood-popover {
    position: fixed;
    inset: auto;
    margin: 0;
    min-width: 180px;
    max-height: 60vh;
    overflow-y: auto;
    padding: 4px;
    border-radius: 10px;
    border: 1px solid var(--divider-color);
    background: var(--card-background-color, #fff);
    color: var(--primary-text-color);
    box-shadow: var(--ha-card-box-shadow, 0 4px 16px rgba(0, 0, 0, 0.3));
  }
  .mood-popover:popover-open {
    display: flex;
    flex-direction: column;
  }
  .mood {
    all: unset;
    touch-action: manipulation;
    padding: 10px 12px;
    border-radius: 6px;
    cursor: pointer;
  }
  .mood:hover,
  .mood.selected {
    background: var(--lx-surface);
  }
  .mood.selected {
    font-weight: 700;
  }
`;
