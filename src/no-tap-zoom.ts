/**
 * Safari on iOS zooms in on a double tap, so also on quick taps on − and +.
 * With `manipulation` it only scrolls and pinches. It counts for the gaps and
 * disabled buttons too, and gives way to any other `touch-action`. A rule with
 * `all: unset` has to set it again.
 */

import { css } from "lit";

export const noTapZoom = css`
  :host,
  :where(*) {
    touch-action: manipulation;
  }
`;
