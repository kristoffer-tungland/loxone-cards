import { cs } from "./translations/cs";
import { da } from "./translations/da";
import { de } from "./translations/de";
import { en, type StringKey, type Translation } from "./translations/en";
import { nb } from "./translations/nb";
import { sv } from "./translations/sv";
import type { HomeAssistant } from "./types";

export type { StringKey } from "./translations/en";

interface Language {
  texts: Translation;
  /** The locale for numbers, and for dates and times. */
  numbers: string;
  dates: string;
  /** Short for hours and minutes: "1 h 20 min". */
  hour: string;
  minute: string;
}

const LANGUAGES = {
  en: { texts: en, numbers: "en-US", dates: "en-GB", hour: "h", minute: "min" },
  nb: { texts: nb, numbers: "nb-NO", dates: "nb-NO", hour: "t", minute: "min" },
  de: { texts: de, numbers: "de-DE", dates: "de-DE", hour: "Std", minute: "Min" },
  cs: { texts: cs, numbers: "cs-CZ", dates: "cs-CZ", hour: "h", minute: "min" },
  sv: { texts: sv, numbers: "sv-SE", dates: "sv-SE", hour: "h", minute: "min" },
  da: { texts: da, numbers: "da-DK", dates: "da-DK", hour: "t", minute: "min" },
} satisfies Record<string, Language>;

export type LanguageCode = keyof typeof LANGUAGES;

/** The language of the Home Assistant user, or English when the cards do not have it. */
export function language(hass?: Pick<HomeAssistant, "locale" | "language">): LanguageCode {
  const code = (hass?.locale?.language || hass?.language || "en").toLowerCase().split("-")[0];
  if (code === "no" || code === "nn") return "nb";
  return Object.hasOwn(LANGUAGES, code) ? (code as LanguageCode) : "en";
}

const of = (hass?: Pick<HomeAssistant, "locale" | "language">): Language => LANGUAGES[language(hass)];

export function localize(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  key: StringKey,
  vars: Record<string, string | number> = {},
): string {
  let text: string = of(hass).texts[key];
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
  const lang = of(hass).numbers;
  return `${value.toLocaleString(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kW`;
}

/** A number in the user's language, with a fixed number of decimals. */
export function formatNumber(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  value: number,
  decimals = 1,
): string {
  const lang = of(hass).numbers;
  return value.toLocaleString(lang, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** "," or "." between the whole and the decimals. */
export function decimalSign(hass: Pick<HomeAssistant, "locale" | "language"> | undefined): string {
  return formatNumber(hass, 0.5).charAt(1);
}

/** The short unit for hours, as in "°C/h". */
export function hourUnit(hass: Pick<HomeAssistant, "locale" | "language"> | undefined): string {
  return of(hass).hour;
}

/** "45 min" or "1 h 20 min" ("1 t 20 min" in Norwegian). */
export function formatMinutes(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  minutes: number,
): string {
  const { hour, minute } = of(hass);
  if (minutes < 60) return `${minutes} ${minute}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} ${hour} ${m} ${minute}` : `${h} ${hour}`;
}

/** "fr. 20:53" style: short weekday and time in the user's language. */
export function formatWeekdayTime(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  date: Date,
): string {
  const lang = of(hass).dates;
  const day = date.toLocaleDateString(lang, { weekday: "short" });
  return `${day} ${formatTime(hass, date)}`;
}

/** The name of a weekday, 0 for Monday. */
export function formatWeekday(hass: Pick<HomeAssistant, "locale" | "language"> | undefined, day: number, style: "long" | "short" = "long"): string {
  // 1 January 2024 was a Monday.
  return new Date(2024, 0, 1 + day).toLocaleDateString(of(hass).dates, { weekday: style }).replace(/\.$/, "");
}

export function formatTime(hass: Pick<HomeAssistant, "locale" | "language"> | undefined, date: Date): string {
  const lang = of(hass).dates;
  return date.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
}

/** When something ends: "22:00" today, "Tue 06:00" within a week, else with the date. */
export function formatUntil(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  end: Date,
  now = new Date(),
): string {
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((midnight(end) - midnight(now)) / 86_400_000);
  if (days === 0) return formatTime(hass, end);
  if (days > 0 && days < 7) return formatWeekdayTime(hass, end);
  const lang = of(hass).dates;
  return `${end.toLocaleDateString(lang, { day: "numeric", month: "short" })} ${formatTime(hass, end)}`;
}

/** A day in a list: "Today", "Yesterday", "Friday 25 December", or with the year when it is another. */
export function formatDay(
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  date: Date,
  now = new Date(),
): string {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return localize(hass, "al_today");
  if (date.toDateString() === yesterday.toDateString()) return localize(hass, "al_yesterday");
  const day = date.toLocaleDateString(of(hass).dates, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return day.charAt(0).toUpperCase() + day.slice(1);
}
