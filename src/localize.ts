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
    lx_room_history: "Room history",
    lx_temperature_statistics: "Temperature statistics",
    lx_activity_log: "Activity log",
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
    lx_hvac_mode: "Operating mode",
    lx_hvac_auto: "Auto",
    lx_hvac_heat: "Heat",
    lx_hvac_cool: "Cool",
    lx_hvac_heat_cool: "Heat/cool",
    lx_log_mode_changed: "Mode changed",
    lx_log_setpoint_changed: "Setpoint changed",
    lx_log_heating_on: "Heating activated",
    lx_log_heating_off: "Heating deactivated",
    lx_log_hvac: "Operating mode: {mode}",
    lx_log_new_mode: "New mode: {mode}",
    lx_log_new_setpoint: "New setpoint: {temp}",
    lx_log_footer: "The last {count} activities in the last {span}, from the Home Assistant history.",
    lx_log_empty: "No activity in the last {span}.",
    lx_log_open_ha: "Open the logbook in Home Assistant",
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
    editor_show_graph: "Show history graph",
    editor_show_insights: "Show insights",
    editor_compact: "Compact",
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
    lx_room_history: "Romhistorikk",
    lx_temperature_statistics: "Temperaturstatistikk",
    lx_activity_log: "Aktivitetslogg",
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
    lx_hvac_mode: "Driftsmodus",
    lx_hvac_auto: "Auto",
    lx_hvac_heat: "Varme",
    lx_hvac_cool: "Kjøling",
    lx_hvac_heat_cool: "Varme/kjøling",
    lx_log_mode_changed: "Modus endret",
    lx_log_setpoint_changed: "Settpunkt endret",
    lx_log_heating_on: "Oppvarming aktivert",
    lx_log_heating_off: "Oppvarming deaktivert",
    lx_log_hvac: "Driftsmodus: {mode}",
    lx_log_new_mode: "Ny modus: {mode}",
    lx_log_new_setpoint: "Nytt settpunkt: {temp}",
    lx_log_footer: "De siste {count} aktivitetene siste {span}, fra historikken i Home Assistant.",
    lx_log_empty: "Ingen aktivitet siste {span}.",
    lx_log_open_ha: "Åpne loggboken i Home Assistant",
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
    editor_show_graph: "Vis historikkgraf",
    editor_show_insights: "Vis innsikt",
    editor_compact: "Kompakt",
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

/** "27. november 2026" / "27 November 2026". */
export function formatDate(hass: Pick<HomeAssistant, "locale" | "language"> | undefined, date: Date): string {
  const lang = language(hass) === "nb" ? "nb-NO" : "en-GB";
  return date.toLocaleDateString(lang, { day: "numeric", month: "long", year: "numeric" });
}

export function formatTimeSeconds(hass: Pick<HomeAssistant, "locale" | "language"> | undefined, date: Date): string {
  const lang = language(hass) === "nb" ? "nb-NO" : "en-GB";
  return date.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
