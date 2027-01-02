import { BlockCardEditor, type EditorField } from "../block/editor";

export class LoxoneSmokeAlarmCardEditor extends BlockCardEditor {

  protected first(): EditorField[] {
    return [{ name: "entity", label: "sm_editor_entity", selector: { entity: { filter: [{ integration: "loxone", domain: "binary_sensor", device_class: "smoke" }] } } }];
  }
}
