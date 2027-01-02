import { describe, expect, it } from "vitest";

import { LoxoneAlarmClockCardEditor } from "../src/alarm-clock/editor";
import { LoxoneAlarmCardEditor } from "../src/alarm/editor";
import { LoxoneSmokeAlarmCardEditor } from "../src/smoke-alarm/editor";
import { LoxoneVentilationCardEditor } from "../src/ventilation/editor";
import { LoxoneWallboxCardEditor } from "../src/wallbox/editor";
import { LoxoneWindowsCardEditor } from "../src/windows/editor";
import { LoxoneBlindsOverviewCardEditor } from "../src/blinds-overview/editor";
import { LoxoneBlindsCardEditor } from "../src/blinds/editor";
import { LoxoneControlCardEditor } from "../src/control/editor";
import { LoxoneEnergyFlowCardEditor } from "../src/energy-flow/editor";
import { LoxoneLightControllerCardEditor } from "../src/light-controller/editor";
import { LoxoneLightOverviewCardEditor } from "../src/light-overview/editor";
import { LoxoneLoadManagerCardEditor } from "../src/load-manager/editor";
import { LoxoneGateCardEditor } from "../src/gate/editor";
import { LoxoneHvacCardEditor } from "../src/hvac/editor";
import { decimalSign, formatMinutes, formatNumber, formatTime, formatWeekday, language, localize } from "../src/localize";
import { LoxoneMediaPlayerCardEditor } from "../src/media-player/editor";
import { LoxoneRoomControllerCardEditor } from "../src/room-controller/editor";
import { LoxoneScheduleCardEditor } from "../src/schedule/editor";
import { cs } from "../src/translations/cs";
import { da } from "../src/translations/da";
import { de } from "../src/translations/de";
import { en, type StringKey } from "../src/translations/en";
import { nb } from "../src/translations/nb";
import { sv } from "../src/translations/sv";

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
  ["alarm-clock", LoxoneAlarmClockCardEditor, { entity: "sensor.a", layout: "full" }],
  ["alarm", LoxoneAlarmCardEditor, { entity: "alarm_control_panel.a", layout: "full" }],
  ["smoke-alarm", LoxoneSmokeAlarmCardEditor, { entity: "binary_sensor.a", layout: "full" }],
  ["ventilation", LoxoneVentilationCardEditor, { entity: "fan.a", layout: "full" }],
  ["wallbox", LoxoneWallboxCardEditor, { entity: "switch.a", layout: "full" }],
  ["windows", LoxoneWindowsCardEditor, { layout: "full" }],
];

/** Texts that are rightly the same as in English. */
const SAME = /^([^a-z]*|Album|Artist|Auto|Eco|Export( \{price\})?|Genre|Ideal|In|Import \{price\}|Layout|Live|Loxone Wallbox|Loxone ventilation|Max|Min|Name|OK|Orange|Name \(optional\)|Pause|Period|Playlist|Podcast|Position|Solar|Start|Start timer|Stop|Trend|Ventilation|Violet|max|\{hours\} h|\{trend\} °C\/h)$/;
const TRANSLATIONS = { nb, de, cs, sv, da };
const LANGUAGES = Object.keys(TRANSLATIONS) as Array<keyof typeof TRANSLATIONS>;

describe("language", () => {
  it("follows the Home Assistant user, with English for other languages", () => {
    const languages = { nb: "nb", no: "nb", nn: "nb", "nb-NO": "nb", en: "en", "en-GB": "en", de: "de", "de-CH": "de", cs: "cs", sv: "sv", "sv-FI": "sv", da: "da", fr: "en", constructor: "en" };
    expect(Object.fromEntries(Object.keys(languages).map((lang) => [lang, language(hass(lang))]))).toEqual(languages);
    expect(language(undefined)).toBe("en");
    expect(["en", "nb", "de", "cs", "sv", "da", "fr"].map((lang) => localize(hass(lang), "lc_moods"))).toEqual(["Moods", "Stemninger", "Stimmungen", "Nálady", "Stämningar", "Stemninger", "Moods"]);
  });

  it("writes numbers, times and durations as the language does", () => {
    const at = new Date(2026, 0, 2, 6, 5); // a Friday
    const text = (lang: string) => [formatNumber(hass(lang), 21.5), decimalSign(hass(lang)), formatMinutes(hass(lang), 80), formatWeekday(hass(lang), 4), formatTime(hass(lang), at)];
    expect(text("en")).toEqual(["21.5", ".", "1 h 20 min", "Friday", "06:05"]);
    expect(text("nb")).toEqual(["21,5", ",", "1 t 20 min", "fredag", "06:05"]);
    expect(text("de")).toEqual(["21,5", ",", "1 Std 20 Min", "Freitag", "06:05"]);
    expect(text("cs")).toEqual(["21,5", ",", "1 h 20 min", "pátek", "06:05"]);
    expect(text("sv")).toEqual(["21,5", ",", "1 h 20 min", "fredag", "06:05"]);
    expect(text("da")).toEqual(["21,5", ",", "1 t 20 min", "fredag", "06.05"]);
  });

  it.each(LANGUAGES)("has every text in %s, in the same order and with the same values", (lang) => {
    const translation = TRANSLATIONS[lang];
    const values = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    expect(Object.keys(translation)).toEqual(Object.keys(en));
    for (const [key, text] of Object.entries(en) as Array<[StringKey, string]>) {
      expect(values(translation[key]), key).toEqual(values(text));
      if (translation[key] === text) expect(text, key).toMatch(SAME);
    }
  });

  it.each(EDITORS)("the %s editor has every text in all languages", (_, Editor, config) => {
    const english = texts(Editor, config, "en");
    expect(english.size).toBeGreaterThan(2);
    expect([...english].filter(([key, text]) => key === text)).toEqual([]);
    for (const lang of LANGUAGES) {
      const translated = texts(Editor, config, lang);
      expect([...translated.keys()]).toEqual([...english.keys()]);
      expect([...english].filter(([key, text]) => text === translated.get(key) && !SAME.test(text))).toEqual([]);
    }
  });
});
