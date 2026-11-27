import type { HomeAssistant } from "./types";

const STRINGS = {
  en: {
    average_power: "Average power",
    current_power: "Current power",
    instant_power: "now",
    max_power: "Max power",
    available: "available",
    max: "max",
    status_locked: "Locked",
    status_reduced: "Reduced",
    status_active: "On",
    status_inactive: "Off",
    status_unknown: "–",
    locked_loads: "{count} locked",
    exceeded: "Max power exceeded",
    missing: "No Load Manager entities found. Select a Load Manager device (PyLoxone).",
    loads: "Loads",
    editor_device: "Load Manager",
    editor_title: "Title (optional)",
    editor_show_loads: "Show loads",
    editor_shorten_names: "Shorten load names (drop the common prefix)",
    card_name: "Loxone Load Manager",
    card_description: "Load Manager in the style of the Loxone app: power against the limit and the state of every load.",
  },
  nb: {
    average_power: "Snitteffekt",
    current_power: "Nåværende effekt",
    instant_power: "nå",
    max_power: "Maks effekt",
    available: "tilgjengelig",
    max: "maks",
    status_locked: "Sperret",
    status_reduced: "Redusert",
    status_active: "På",
    status_inactive: "Av",
    status_unknown: "–",
    locked_loads: "{count} sperret",
    exceeded: "Maks effekt overskredet",
    missing: "Fant ingen lastfordelingsentiteter. Velg en Load Manager-enhet (PyLoxone).",
    loads: "Laster",
    editor_device: "Lastfordeling",
    editor_title: "Tittel (valgfri)",
    editor_show_loads: "Vis laster",
    editor_shorten_names: "Forkort lastnavn (fjern felles prefiks)",
    card_name: "Loxone lastfordeling",
    card_description: "Lastfordeling i stil med Loxone-appen: effekt mot grensen og status for hver last.",
  },
} as const;

export type StringKey = keyof (typeof STRINGS)["en"];

export function language(hass?: Pick<HomeAssistant, "locale" | "language">): "en" | "nb" {
  const lang = (hass?.locale?.language || hass?.language || "en").toLowerCase();
  return lang === "nb" || lang === "no" || lang === "nn" || lang.startsWith("nb-") ? "nb" : "en";
}

export function localize(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  key: StringKey,
  vars: Record<string, string | number> = {},
): string {
  let text: string = STRINGS[language(hass)][key] ?? STRINGS.en[key];
  for (const [name, value] of Object.entries(vars)) {
    text = text.replace(`{${name}}`, String(value));
  }
  return text;
}

/** kW with two decimals in the user's number format, as the Loxone app shows it. */
export function formatKw(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  value: number | null,
): string {
  if (value === null) return "– kW";
  const lang = language(hass) === "nb" ? "nb-NO" : "en-US";
  return `${value.toLocaleString(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kW`;
}
