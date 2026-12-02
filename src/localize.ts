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
    exceeded_short: "Over the limit",
    missing: "No Load Manager entities found. Select a Load Manager device (PyLoxone).",
    loads: "Loads",
    editor_device: "Load Manager",
    editor_title: "Title (optional)",
    editor_show_loads: "Show loads",
    editor_shorten_names: "Shorten load names (drop the common prefix)",
    card_name: "Loxone Load Manager",
    card_description: "Load Manager in the style of the Loxone app: power against the limit and the state of every load.",
    rc_card_name: "Loxone Room Controller",
    rc_card_description: "Intelligent room controller in the style of the Loxone app, with trend, time to target and heating history.",
    rc_target: "Target",
    rc_heating: "Heating",
    rc_cooling: "Cooling",
    rc_idle: "Holding",
    rc_off: "Off",
    rc_schedule: "Schedule",
    rc_window: "Window open",
    rc_load_shedding: "Locked by load management",
    rc_override: "Overridden",
    rc_eta: "Reaches {target} in ~{time}",
    rc_eta_hold: "At target",
    rc_trend: "{trend} °C/h",
    rc_heating_share: "Heated {share} of the last {span}",
    rc_power_now: "{power} now",
    rc_energy_today: "{energy} today",
    rc_humidity_dry: "Dry air",
    rc_humidity_humid: "Humid",
    rc_humidity_ok: "Humidity OK",
    rc_humidity_short: "RH",
    lx_status_heating: "Heating",
    lx_status_cooling: "Cooling",
    lx_status_idle: "Holding",
    lx_status_off: "Off",
    lx_label_min: "Min",
    lx_label_max: "Max",
    lx_label_target: "Target",
    lx_since: "{mode} since {time}",
    lx_room_conditions: "Room conditions",
    lx_humidity: "Humidity",
    lx_co2: "CO₂",
    lx_comfort: "Comfort temperature",
    lx_heating_power: "Heating power",
    lx_energy_today: "Energy today",
    lx_heating_share: "Heated, last {span}",
    lx_time_to_target: "Time to target",
    lx_trend: "Trend",
    lx_modes: "Mode",
    lx_fixed: "Fixed setpoint",
    lc_card_name: "Loxone Light Controller",
    lc_card_description: "Lighting controller in the style of the Loxone app: moods, switch and dimmer.",
    lc_on: "On",
    lc_off: "Off",
    lc_moods: "Moods",
    lc_brightness: "Brightness",
    lc_missing: "Select a Loxone light controller or light.",
    editor_light: "Light controller or light",
    editor_controls: "Controls",
    editor_controls_toggle: "Switch",
    editor_controls_slider: "Dimmer slider",
    editor_controls_both: "Switch and dimmer slider",
    editor_show_moods: "Show the mood button",
    editor_layout_tile: "Tile",
    editor_layout_row: "Row",
    lc_master: "Master brightness",
    lc_more: "More",
    lc_back: "Back",
    lc_mood_title: "Mood {mood}",
    lc_circuits: "Light circuits",
    lc_circuits_mood: "Mood “{mood}”",
    editor_layout_full: "Full",
    lc_color: "Colour",
    lc_white: "White",
    lx_hvac_mode: "Operating mode",
    lx_hvac_auto: "Auto",
    lx_hvac_heat: "Heat",
    lx_hvac_cool: "Cool",
    lx_hvac_heat_cool: "Heat/cool",
    rc_comfort_delta: "{delta} from comfort",
    rc_missing: "Select a Loxone room controller (climate entity).",
    reason_presence: "Presence",
    reason_comfort: "Comfort override",
    reason_eco: "Eco override",
    reason_ecoplus: "Eco+ override",
    reason_heatup: "Pre-heating",
    reason_cooldown: "Pre-cooling",
    reason_source: "Overridden by source",
    reason_manual: "Manual",
    reason_pause: "Pause timer",
    editor_entity: "Room controller",
    editor_name: "Name (optional)",
    editor_heating_power: "Heating power sensor (optional)",
    editor_heating_energy: "Heating energy sensor (optional)",
    editor_show_insights: "Show insights",
    editor_layout: "Layout",
    editor_hours: "Hours of history",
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
    exceeded_short: "Over grensen",
    missing: "Fant ingen lastfordelingsentiteter. Velg en Load Manager-enhet (PyLoxone).",
    loads: "Laster",
    editor_device: "Lastfordeling",
    editor_title: "Tittel (valgfri)",
    editor_show_loads: "Vis laster",
    editor_shorten_names: "Forkort lastnavn (fjern felles prefiks)",
    card_name: "Loxone lastfordeling",
    card_description: "Lastfordeling i stil med Loxone-appen: effekt mot grensen og status for hver last.",
    rc_card_name: "Loxone romkontroller",
    rc_card_description: "Intelligent romkontroller i stil med Loxone-appen, med trend, tid til måltemperatur og varmehistorikk.",
    rc_target: "Mål",
    rc_heating: "Varmer",
    rc_cooling: "Kjøler",
    rc_idle: "Holder",
    rc_off: "Av",
    rc_schedule: "Tidsplan",
    rc_window: "Vindu åpent",
    rc_load_shedding: "Sperret av lastfordeling",
    rc_override: "Overstyrt",
    rc_eta: "Når {target} om ca. {time}",
    rc_eta_hold: "På måltemperatur",
    rc_trend: "{trend} °C/t",
    rc_heating_share: "Varmet {share} av siste {span}",
    rc_power_now: "{power} nå",
    rc_energy_today: "{energy} i dag",
    rc_humidity_dry: "Tørr luft",
    rc_humidity_humid: "Fuktig",
    rc_humidity_ok: "Fuktighet OK",
    rc_humidity_short: "RF",
    lx_status_heating: "Oppvarming",
    lx_status_cooling: "Kjøling",
    lx_status_idle: "Holder",
    lx_status_off: "Av",
    lx_label_min: "Min",
    lx_label_max: "Maks",
    lx_label_target: "Mål",
    lx_since: "{mode} siden {time}",
    lx_room_conditions: "Romforhold",
    lx_humidity: "Fuktighet",
    lx_co2: "CO₂",
    lx_comfort: "Komforttemperatur",
    lx_heating_power: "Varmeeffekt",
    lx_energy_today: "Energi i dag",
    lx_heating_share: "Varmet, siste {span}",
    lx_time_to_target: "Tid til mål",
    lx_trend: "Trend",
    lx_modes: "Modus",
    lx_fixed: "Fast settpunkt",
    lc_card_name: "Loxone lyskontroller",
    lc_card_description: "Lyskontroller i stil med Loxone-appen: stemninger, bryter og dimmer.",
    lc_on: "På",
    lc_off: "Av",
    lc_moods: "Stemninger",
    lc_brightness: "Lysstyrke",
    lc_missing: "Velg en Loxone-lyskontroller eller et lys.",
    editor_light: "Lyskontroller eller lys",
    editor_controls: "Betjening",
    editor_controls_toggle: "Bryter",
    editor_controls_slider: "Dimmer",
    editor_controls_both: "Bryter og dimmer",
    editor_show_moods: "Vis stemningsknappen",
    editor_layout_tile: "Flis",
    editor_layout_row: "Rad",
    lc_master: "Master-lysstyrke",
    lc_more: "Mer",
    lc_back: "Tilbake",
    lc_mood_title: "Stemning {mood}",
    lc_circuits: "Lyskurser",
    lc_circuits_mood: "Stemning «{mood}»",
    editor_layout_full: "Fullt",
    lc_color: "Farge",
    lc_white: "Hvitt",
    lx_hvac_mode: "Driftsmodus",
    lx_hvac_auto: "Auto",
    lx_hvac_heat: "Varme",
    lx_hvac_cool: "Kjøling",
    lx_hvac_heat_cool: "Varme/kjøling",
    rc_comfort_delta: "{delta} fra komfort",
    rc_missing: "Velg en Loxone-romkontroller (climate-entitet).",
    reason_presence: "Tilstedeværelse",
    reason_comfort: "Komfort-overstyring",
    reason_eco: "Eco-overstyring",
    reason_ecoplus: "Eco+-overstyring",
    reason_heatup: "Forvarming",
    reason_cooldown: "Forkjøling",
    reason_source: "Overstyrt av kilde",
    reason_manual: "Manuell",
    reason_pause: "Pausetimer",
    editor_entity: "Romkontroller",
    editor_name: "Navn (valgfritt)",
    editor_heating_power: "Sensor for varmeeffekt (valgfri)",
    editor_heating_energy: "Sensor for varmeenergi (valgfri)",
    editor_show_insights: "Vis innsikt",
    editor_layout: "Oppsett",
    editor_hours: "Timer historikk",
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

/** A number in the user's language, with a fixed number of decimals. */
export function formatNumber(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  value: number,
  decimals = 1,
): string {
  const lang = language(hass) === "nb" ? "nb-NO" : "en-US";
  return value.toLocaleString(lang, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** "45 min" or "1 h 20 min" ("1 t 20 min" in Norwegian). */
export function formatMinutes(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  minutes: number,
): string {
  const hour = language(hass) === "nb" ? "t" : "h";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} ${hour} ${m} min` : `${h} ${hour}`;
}

/** "fr. 20:53" style: short weekday and time in the user's language. */
export function formatWeekdayTime(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  date: Date,
): string {
  const lang = language(hass) === "nb" ? "nb-NO" : "en-GB";
  const day = date.toLocaleDateString(lang, { weekday: "short" });
  return `${day} ${formatTime(hass, date)}`;
}

export function formatTime(hass: Pick<HomeAssistant, "locale" | "language"> | undefined, date: Date): string {
  const lang = language(hass) === "nb" ? "nb-NO" : "en-GB";
  return date.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
}
