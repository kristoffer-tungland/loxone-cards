import { BlockCardEditor, type EditorField } from "../block/editor";

export class LoxoneAlarmCardEditor extends BlockCardEditor {
  protected readonly controls = "am_editor_controls" as const;

  protected first(): EditorField[] {
    return [{ name: "entity", label: "am_editor_entity", selector: { entity: { filter: [{ domain: "alarm_control_panel" }] } } }];
  }
}
