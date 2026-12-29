import { localize } from "../localize";
import type { HomeAssistant } from "../types";

/** What a tap opens; only the small layouts have the choice. */
export const opensSchema = (hass: HomeAssistant | undefined, small: boolean) =>
  small
    ? [
        {
          name: "opens",
          selector: {
            select: {
              mode: "dropdown",
              options: [
                { value: "full", label: localize(hass, "editor_opens_full") },
                { value: "more-info", label: localize(hass, "editor_opens_more_info") },
              ],
            },
          },
        },
      ]
    : [];

/** The form fills in the default; it does not belong in the YAML. */
export function dropOpens(config: { opens?: unknown }): void {
  if (config.opens !== "more-info") delete config.opens;
}
