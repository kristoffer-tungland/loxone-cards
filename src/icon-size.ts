/**
 * The two sizes of a card's own icon, for all cards: beside a name, and in the
 * round field of a full card. Icons inside buttons and badges are smaller and
 * belong to those.
 */

import { css } from "lit";

export const iconStyles = css`
  :host {
    --lx-icon: 30px;
    --lx-picture: 104px;
    --lx-picture-icon: 60px;
  }
  :host([in-dialog]) {
    --lx-picture: 136px;
    --lx-picture-icon: 78px;
  }
  .icon {
    flex: none;
    --mdc-icon-size: var(--lx-icon);
  }
  .picture.round {
    --lx-icon: var(--lx-picture-icon);
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--lx-picture);
    height: var(--lx-picture);
    margin: 8px auto 0;
    border-radius: 50%;
    background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
  }
  /* A narrow row: the icon over one line. */
  :host([row-size="xs"]) .row {
    --lx-icon: 24px;
  }
`;
