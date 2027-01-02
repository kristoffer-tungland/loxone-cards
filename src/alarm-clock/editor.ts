import { BlockCardEditor, type EditorField } from "../block/editor";

export class LoxoneAlarmClockCardEditor extends BlockCardEditor {
  protected readonly controls = "ak_editor_controls" as const;

  protected first(): EditorField[] {
    return [{ name: "entity", label: "ak_editor_entity", selector: { entity: { filter: [{ integration: "loxone", domain: "sensor", device_class: "timestamp" }] } } }];
  }
}
