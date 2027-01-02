import { BlockCardEditor, type EditorField } from "../block/editor";
import type { HomeAssistant } from "../types";
import type { WindowsCardConfig } from "./card";
import { monitors } from "./model";

export class LoxoneWindowsCardEditor extends BlockCardEditor<WindowsCardConfig> {
  /** The card has no entity of its own. */
  protected readonly hasEntity = false;
  protected readonly defaults = { show_closed: true };

  protected first(hass: HomeAssistant, config: WindowsCardConfig): EditorField[] {
    return [
      ...(monitors(hass).length > 1 && !config.entities?.length
        ? [{ name: "monitor", label: "wi_editor_monitor" as const, selector: { select: { mode: "dropdown", options: monitors(hass) } } }]
        : []),
      {
        name: "entities",
        label: "wi_editor_entities",
        selector: { entity: { multiple: true, filter: [{ domain: "binary_sensor", device_class: ["window", "door", "garage_door", "opening"] }] } },
      },
      ...(config.layout === "tile" || config.layout === "row"
        ? []
        : [{ name: "show_closed", label: "wi_editor_closed" as const, selector: { boolean: {} } }]),
    ];
  }
}
