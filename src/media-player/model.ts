/**
 * View model for a media player: what plays, the buttons it takes, and the
 * volume, which may belong to another entity (an amplifier behind a streamer).
 *
 * Kept free of Lit and the DOM so it can be unit tested.
 */

import { domainOf, isAvailable, valueSpec, type ServiceCall, type ValueSpec } from "../control/model";
import { namePart } from "../name";
import type { HassEntityState, HomeAssistant } from "../types";

/** Home Assistant's `MediaPlayerEntityFeature`, the ones used here. */
export const FEATURE = {
  pause: 1,
  volumeSet: 4,
  volumeMute: 8,
  previous: 16,
  next: 32,
  turnOn: 128,
  volumeStep: 1024,
  stop: 4096,
  play: 16384,
} as const;

/** What can hold a volume. */
export const VOLUME_DOMAINS = ["media_player", "number", "input_number"];

/** Percent per tap; an entity with a coarser step of its own keeps that. */
const VOLUME_STEP = 5;

const supports = (stateObj: HassEntityState, feature: number): boolean =>
  (Number(stateObj.attributes.supported_features ?? 0) & feature) !== 0;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

const call = (service: string, entityId: string, data: Record<string, unknown> = {}): ServiceCall => ({
  domain: "media_player",
  service,
  data: { entity_id: entityId, ...data },
});

const isPlaying = (stateObj: HassEntityState): boolean => ["playing", "buffering"].includes(stateObj.state);

/** Whether the player has something on, playing or paused. */
const isOn = (stateObj: HassEntityState): boolean =>
  isAvailable(stateObj) && !["off", "standby", "idle"].includes(stateObj.state);

export interface MediaView {
  playing: boolean;
  /** The title, or "" when nothing is known to play. */
  title: string;
  /** Artist, series or the like, when it says more than the title. */
  subtitle: string;
  picture: string | null;
}

export function mediaView(stateObj: HassEntityState): MediaView {
  const a = stateObj.attributes;
  const playing = isPlaying(stateObj);
  if (!isOn(stateObj)) return { playing, title: "", subtitle: "", picture: null };
  const candidates = [
    a.media_title,
    a.media_artist,
    a.media_series_title,
    a.media_channel,
    a.media_playlist,
    a.source,
    a.app_name,
  ]
    .map(text)
    .filter(Boolean);
  const title = candidates[0] ?? "";
  return {
    playing,
    title,
    // A source or an app beside a title is noise.
    subtitle:
      [a.media_artist, a.media_series_title, a.media_channel].map(text).find((item) => item && item !== title) ?? "",
    picture: text(a.entity_picture_local) || text(a.entity_picture) || null,
  };
}

/** How much of the track has played, 0..1; null for a stream without a length. */
export function mediaProgress(stateObj: HassEntityState, now: number): number | null {
  const { media_duration, media_position, media_position_updated_at } = stateObj.attributes;
  const duration = Number(media_duration);
  if (!isOn(stateObj) || !(duration > 0) || typeof media_position !== "number") return null;
  const updated = Date.parse(String(media_position_updated_at ?? ""));
  // The position is only reported now and then; it runs on while playing.
  const since = stateObj.state === "playing" && Number.isFinite(updated) ? Math.max(0, now - updated) / 1000 : 0;
  return Math.min(1, Math.max(0, (media_position + since) / duration));
}

/** The middle button. */
export type PlayKind = "play" | "pause" | "stop" | "power";

export function playButton(stateObj: HassEntityState): { kind: PlayKind; call: ServiceCall | null } {
  const id = stateObj.entity_id;
  if (!isAvailable(stateObj)) return { kind: "play", call: null };
  if (isPlaying(stateObj)) {
    if (supports(stateObj, FEATURE.pause)) return { kind: "pause", call: call("media_pause", id) };
    if (supports(stateObj, FEATURE.stop)) return { kind: "stop", call: call("media_stop", id) };
    return { kind: "pause", call: null };
  }
  if (stateObj.state === "off" && supports(stateObj, FEATURE.turnOn)) return { kind: "power", call: call("turn_on", id) };
  return { kind: "play", call: supports(stateObj, FEATURE.play) ? call("media_play", id) : null };
}

/** The previous or next track, or null when the player cannot now. */
export function skipCall(stateObj: HassEntityState, direction: "previous" | "next"): ServiceCall | null {
  if (!isOn(stateObj) || !supports(stateObj, FEATURE[direction])) return null;
  return call(`media_${direction}_track`, stateObj.entity_id);
}

export interface VolumeView {
  entityId: string;
  value: number | null;
  muted: boolean;
  /** Sets a value; null when the entity can only go up and down, or not now. */
  spec: ValueSpec | null;
  down: ServiceCall | null;
  up: ServiceCall | null;
  /** Turns the sound off, or back on. */
  mute: ServiceCall | null;
}

/** The volume of a player, or of a number that stands for one. Null when it has none. */
export function volumeView(stateObj: HassEntityState | undefined): VolumeView | null {
  if (!stateObj) return null;
  const id = stateObj.entity_id;
  const player = domainOf(id) === "media_player";
  if (!player && !VOLUME_DOMAINS.includes(domainOf(id))) return null;
  const canStep = player && supports(stateObj, FEATURE.volumeStep);
  if (player && !canStep && !supports(stateObj, FEATURE.volumeSet)) return null;

  const usable = isAvailable(stateObj) && !(player && stateObj.state === "off");
  const own = valueSpec(stateObj);
  const level = stateObj.attributes.volume_level;
  const value = !usable ? null : own ? own.value : typeof level === "number" ? Math.round(level * 100) : null;
  const muted = usable && player && stateObj.attributes.is_volume_muted === true;
  return {
    entityId: id,
    value,
    muted,
    // Without a known volume a new one would be a jump, perhaps a loud one.
    spec: own && value !== null ? own : null,
    down: usable && canStep ? call("volume_down", id) : null,
    up: usable && canStep ? call("volume_up", id) : null,
    mute:
      usable && player && supports(stateObj, FEATURE.volumeMute)
        ? call("volume_mute", id, { is_volume_muted: !muted })
        : null,
  };
}

/** The volume after one − or +. */
export function stepVolume(spec: ValueSpec, from: number, direction: 1 | -1): number {
  const step = spec.max - spec.min >= 100 ? Math.max(spec.step, VOLUME_STEP) : spec.step;
  return Number(Math.min(spec.max, Math.max(spec.min, from + direction * step)).toFixed(6));
}

/** The room, as Loxone labels its players, else the player's own name. */
export function playerName(hass: HomeAssistant, stateObj: HassEntityState): string {
  return (
    namePart(hass, stateObj.entity_id, { type: "area" }) ||
    String(stateObj.attributes.friendly_name ?? stateObj.entity_id)
  );
}
