/**
 * The name on a tile, for all cards. A tile with buttons has it beside the
 * icon, where it can take two lines. A tile without them has the whole width
 * for it, over the status (`.tile-text`). A tile made narrower than 6 columns
 * has `narrowTileStyles`, for the host's `tile-size` (see `row-size.ts`).
 */

import { css } from "lit";

export const tileTextStyles = css`
  .tile .head .small,
  .tile .head .name,
  .tile .tile-text .small,
  .tile .tile-text .main.alone {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    white-space: normal;
    overflow: hidden;
    overflow-wrap: anywhere;
    line-height: 1.25;
  }
  .tile .head .small,
  .tile .head .name {
    text-align: right;
    /* Two lines are as high as the icon. */
    line-height: 1.1;
  }
  .tile .tile-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    margin-top: auto;
  }
  .tile .tile-text .small {
    font-size: 0.95em;
  }
`;

/** Goes after the card's own styles. Everything left out is a tap away, in the full card. */
export const narrowTileStyles = css`
  /* Beside the icon there is no room for a name: with buttons it takes the icon's place. */
  :host([tile-size]) .tile {
    padding: 8px 10px;
  }
  :host([tile-size]) .tile .head {
    flex-direction: column;
    align-items: flex-start;
    justify-content: flex-start;
    gap: 2px;
    min-height: 0;
  }
  :host([tile-size]) .tile .head > * {
    max-width: 100%;
  }
  :host([tile-size]) .tile .head .small,
  :host([tile-size]) .tile .head .name {
    text-align: start;
  }
  :host([tile-size="s"]) .tile:has(.controls, .all-buttons, .bottom) .head > .icon {
    display: none;
  }
  :host([tile-size]) .tile .moods,
  :host([tile-size]) .tile .slider:not(:only-child),
  :host([tile-size]) .tile .controls > .square:nth-child(n + 3),
  :host([tile-size]) .tile .all-buttons > :nth-child(n + 3) {
    display: none;
  }
  :host([tile-size="xs"]) .tile .controls,
  :host([tile-size="xs"]) .tile .all-buttons,
  :host([tile-size="xs"]) .tile .bottom {
    display: none;
  }
  /* The status may take two lines where no buttons are in the way. */
  :host([tile-size="xs"]) .tile .main,
  :host([tile-size="xs"]) .tile .status {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    white-space: normal;
    overflow: hidden;
    overflow-wrap: anywhere;
    font-size: 0.9em;
    line-height: 1.2;
  }
`;
