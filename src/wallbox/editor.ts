import { BlockCardEditor, type EditorField } from "../block/editor";

export class LoxoneWallboxCardEditor extends BlockCardEditor {
  protected readonly controls = "wb_editor_controls" as const;

  protected first(): EditorField[] {
    return [
      { name: "entity", label: "wb_editor_entity", selector: { entity: { filter: [{ integration: "loxone", domain: "switch" }] } } },
      { name: "power", label: "wb_editor_power", selector: { entity: { filter: [{ domain: "sensor", device_class: "power" }] } } },
    ];
  }
}
