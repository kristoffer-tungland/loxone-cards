import { BlockCardEditor, type EditorField } from "../block/editor";

export class LoxoneVentilationCardEditor extends BlockCardEditor {
  protected readonly controls = "ve_editor_controls" as const;

  protected first(): EditorField[] {
    return [{ name: "entity", label: "ve_editor_entity", selector: { entity: { filter: [{ integration: "loxone", domain: "fan" }] } } }];
  }
}
