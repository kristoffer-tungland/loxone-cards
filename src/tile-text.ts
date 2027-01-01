/**
 * The name on a tile, for all cards. A tile with buttons has it beside the
 * icon, where it can take two lines. A tile without them has the whole width
 * for it, over the status (`.tile-text`).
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
