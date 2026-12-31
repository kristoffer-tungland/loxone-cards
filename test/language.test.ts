import { describe, expect, it } from "vitest";

import { LoxoneBlindsOverviewCardEditor } from "../src/blinds-overview/editor";
import { LoxoneBlindsCardEditor } from "../src/blinds/editor";
import { LoxoneControlCardEditor } from "../src/control/editor";
import { LoxoneEnergyFlowCardEditor } from "../src/energy-flow/editor";
import { LoxoneLightControllerCardEditor } from "../src/light-controller/editor";
import { LoxoneLightOverviewCardEditor } from "../src/light-overview/editor";
import { LoxoneLoadManagerCardEditor } from "../src/load-manager/editor";
import { LoxoneGateCardEditor } from "../src/gate/editor";
import { LoxoneHvacCardEditor } from "../src/hvac/editor";
import { language, localize } from "../src/localize";
import { LoxoneMediaPlayerCardEditor } from "../src/media-player/editor";
import { LoxoneRoomControllerCardEditor } from "../src/room-controller/editor";
import { LoxoneScheduleCardEditor } from "../src/schedule/editor";

const hass = (lang: string) => ({ states: {}, entities: {}, devices: {}, areas: {}, services: {}, language: lang, locale: { language: lang } });

type Field = { name?: string; title?: string; schema?: Field[]; selector?: { select?: { options?: Array<{ value: string; label: string }> } } };

/** Every text of an editor's forms, by field or option. */
function texts(Editor: new () => unknown, config: Record<string, unknown>, lang: string): Map<string, string> {
  const editor = new Editor() as { hass: unknown; setConfig(config: unknown): void; render(): unknown };
  editor.hass = hass(lang);
  editor.setConfig(config);
  const found = new Map<string, string>();
  const form = (fields: Field[], label: (field: Field) => string) => {
    for (const field of fields) {
      if (field.schema) {
        if (field.title) found.set(`${field.name} (title)`, field.title);
        form(field.schema, label);
      } else if (field.name) found.set(field.name, label(field));
      for (const option of field.selector?.select?.options ?? []) found.set(`${field.name}: ${option.value}`, option.label);
    }
  };
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    const values = (value as { values?: unknown[] } | null)?.values;
    if (!Array.isArray(values)) return;
    const fields = values.find((v): v is Field[] => Array.isArray(v) && v.some((f) => f?.selector || f?.schema));
    const label = values.find((v) => typeof v === "function") as ((field: Field) => string) | undefined;
    if (fields && label) form(fields, label);
    else values.forEach(visit);
  };
  visit(editor.render());
  return found;
}

const EDITORS: Array<[string, new () => unknown, Record<string, unknown>]> = [
  ["load manager", LoxoneLoadManagerCardEditor, {}],
  ["gate", LoxoneGateCardEditor, { entity: "cover.a" }],
  ["room controller", LoxoneRoomControllerCardEditor, { entity: "climate.a" }],
  ["light controller", LoxoneLightControllerCardEditor, { entity: "light.a", layout: "full" }],
  ["light overview", LoxoneLightOverviewCardEditor, { entity: "light.a", layout: "full" }],
  ["control", LoxoneControlCardEditor, { entity: "switch.a" }],
  ["energy flow", LoxoneEnergyFlowCardEditor, {}],
  ["media player", LoxoneMediaPlayerCardEditor, { entity: "media_player.a", layout: "full" }],
  ["blinds", LoxoneBlindsCardEditor, { entity: "cover.a", layout: "tile" }],
  ["schedule", LoxoneScheduleCardEditor, { entity: "sensor.a", layout: "tile" }],
  ["hvac", LoxoneHvacCardEditor, { entity: "sensor.a", layout: "full" }],
  ["blinds overview", LoxoneBlindsOverviewCardEditor, { entity: "cover.a" }],
];

describe("language", () => {
  it("follows the Home Assistant user, with English for other languages", () => {
    expect(["nb", "no", "nn", "nb-NO", "en", "en-GB", "de"].map((lang) => language(hass(lang)))).toEqual(["nb", "nb", "nb", "nb", "en", "en", "en"]);
    expect(language(undefined)).toBe("en");
    expect(localize(hass("en"), "lc_moods")).toBe("Moods");
    expect(localize(hass("nb"), "lc_moods")).toBe("Stemninger");
  });

  it.each(EDITORS)("the %s editor has every text in both languages", (_, Editor, config) => {
    const en = texts(Editor, config, "en");
    const nb = texts(Editor, config, "nb");
    expect(en.size).toBeGreaterThan(2);
    expect([...nb.keys()]).toEqual([...en.keys()]);
    const symbols = /^[^a-z]*$/i; // "− / +"
    const untranslated = [...en].filter(([key, text]) => key === text || (text === nb.get(key) && !symbols.test(text)));
    expect(untranslated).toEqual([]);
  });
});
