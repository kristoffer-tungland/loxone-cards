import { localize } from "./localize";
import { CARD_TAG, EDITOR_TAG, LoxoneLoadManagerCard } from "./load-manager/card";
import { LoxoneLoadManagerCardEditor } from "./load-manager/editor";

declare const __VERSION__: string;

declare global {
  interface Window {
    customCards?: Array<Record<string, unknown>>;
  }
}

const define = (tag: string, element: CustomElementConstructor) => {
  if (!customElements.get(tag)) customElements.define(tag, element);
};

define(CARD_TAG, LoxoneLoadManagerCard);
define(EDITOR_TAG, LoxoneLoadManagerCardEditor);

const hass = (document.querySelector("home-assistant") as unknown as { hass?: never } | null)?.hass;
window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === CARD_TAG)) {
  window.customCards.push({
    type: CARD_TAG,
    name: localize(hass, "card_name"),
    description: localize(hass, "card_description"),
    preview: true,
    documentationURL: "https://github.com/kristoffer-tungland/loxone-cards",
  });
}

console.info(
  `%c LOXONE-CARDS %c ${__VERSION__} `,
  "color: #fff; background: #69c350; font-weight: 700;",
  "color: #69c350; background: transparent;",
);
