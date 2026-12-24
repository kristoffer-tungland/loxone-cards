import { describe, expect, it } from "vitest";

import {
  FEATURE,
  mediaProgress,
  mediaView,
  playButton,
  playerName,
  skipCall,
  stepVolume,
  volumeView,
} from "../src/media-player/model";
import type { HassEntityState, HomeAssistant } from "../src/types";

const entity = (entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntityState => ({
  entity_id,
  state,
  attributes,
  last_changed: "2026-12-03T12:00:00Z",
  last_updated: "2026-12-03T12:00:00Z",
});
const ALL = Object.values(FEATURE).reduce((sum, feature) => sum | feature, 0);
const player = (state: string, attributes: Record<string, unknown> = {}) =>
  entity("media_player.a", state, { supported_features: ALL, ...attributes });

describe("what plays", () => {
  it("shows the title, the artist and the local cover", () => {
    const view = mediaView(
      player("playing", { media_title: "Song", media_artist: "Band", entity_picture: "/b", entity_picture_local: "/a" }),
    );
    expect(view).toEqual({ playing: true, title: "Song", subtitle: "Band", picture: "/a" });
  });
  it("falls back to the station or the source, without saying it twice", () => {
    expect(mediaView(player("playing", { media_channel: "Radio" }))).toMatchObject({ title: "Radio", subtitle: "" });
    expect(mediaView(player("playing", { source: "TV" }))).toMatchObject({ title: "TV", subtitle: "" });
  });
  it("shows nothing of what played before it was turned off", () => {
    expect(mediaView(player("off", { media_title: "Song", entity_picture: "/a" }))).toMatchObject({ title: "", picture: null });
  });
});

describe("progress", () => {
  const at = Date.parse("2026-12-03T12:00:00Z");
  const track = { media_duration: 200, media_position: 50, media_position_updated_at: "2026-12-03T12:00:00Z" };
  it("runs on while playing and stands still when paused", () => {
    expect(mediaProgress(player("playing", track), at + 50_000)).toBe(0.5);
    expect(mediaProgress(player("paused", track), at + 50_000)).toBe(0.25);
  });
  it("stops at the end, and is unknown for a stream", () => {
    expect(mediaProgress(player("playing", track), at + 900_000)).toBe(1);
    expect(mediaProgress(player("playing", { media_position: 5 }), at)).toBeNull();
    expect(mediaProgress(player("playing", { ...track, media_duration: 0 }), at)).toBeNull();
  });
});

describe("playback buttons", () => {
  const service = (stateObj: HassEntityState) => [playButton(stateObj).kind, playButton(stateObj).call?.service];
  it("does what the state calls for", () => {
    expect(service(player("playing"))).toEqual(["pause", "media_pause"]);
    expect(service(player("paused"))).toEqual(["play", "media_play"]);
    expect(service(player("off"))).toEqual(["power", "turn_on"]);
    expect(service(player("unavailable"))).toEqual(["play", undefined]);
  });
  it("stops a radio that cannot pause", () => {
    expect(service(player("playing", { supported_features: FEATURE.stop }))).toEqual(["stop", "media_stop"]);
  });
  it("skips only when the player can", () => {
    expect(skipCall(player("playing"), "next")?.service).toBe("media_next_track");
    expect(skipCall(player("playing"), "previous")?.service).toBe("media_previous_track");
    expect(skipCall(player("playing", { supported_features: 0 }), "next")).toBeNull();
    expect(skipCall(player("off"), "next")).toBeNull();
  });
});

describe("volume", () => {
  it("sets the player's own volume", () => {
    const volume = volumeView(player("playing", { volume_level: 0.46 }))!;
    expect(volume.value).toBe(46);
    expect(volume.spec!.set(stepVolume(volume.spec!, 46, 1))).toEqual({
      domain: "media_player",
      service: "volume_set",
      data: { entity_id: "media_player.a", volume_level: 0.51 },
    });
  });
  it("uses a number as the volume, with its own range and step", () => {
    const volume = volumeView(entity("number.amp", "-30", { min: -80, max: 0, step: 0.5 }))!;
    expect(stepVolume(volume.spec!, -30, 1)).toBe(-29.5);
    expect(stepVolume(volume.spec!, 0, 1)).toBe(0);
    expect(volume.spec!.set(-29.5)).toEqual({
      domain: "number",
      service: "set_value",
      data: { entity_id: "number.amp", value: -29.5 },
    });
  });
  it("steps up and down when the volume cannot be set", () => {
    const volume = volumeView(player("playing", { supported_features: FEATURE.volumeStep }))!;
    expect(volume.spec).toBeNull();
    expect(volume.up?.service).toBe("volume_up");
    expect(volume.down?.service).toBe("volume_down");
  });
  it("never jumps from an unknown volume", () => {
    expect(volumeView(player("playing", { supported_features: FEATURE.volumeSet }))!.spec).toBeNull();
    expect(volumeView(player("off", { volume_level: 0.4 }))).toMatchObject({ value: null, spec: null, up: null });
    expect(volumeView(entity("number.amp", "unavailable"))).toMatchObject({ value: null, spec: null, up: null });
  });
  it("is absent on a player without one", () => {
    expect(volumeView(player("playing", { supported_features: FEATURE.play }))).toBeNull();
    expect(volumeView(undefined)).toBeNull();
  });
  it("turns the sound off and back on", () => {
    expect(volumeView(player("playing", { is_volume_muted: true, volume_level: 0.3 }))!.mute?.data).toEqual({
      entity_id: "media_player.a",
      is_volume_muted: false,
    });
    expect(volumeView(player("playing", { volume_level: 0.3 }))!.mute?.data.is_volume_muted).toBe(true);
    expect(volumeView(player("off"))!.mute).toBeNull();
  });
});

it("is named after its room", () => {
  const stateObj = player("idle", { friendly_name: "Speaker" });
  const hass = {
    states: {},
    devices: {},
    entities: { "media_player.a": { entity_id: "media_player.a", area_id: "living" } },
    areas: { living: { area_id: "living", name: "Living room" } },
  } as unknown as HomeAssistant;
  expect(playerName(hass, stateObj)).toBe("Living room");
  expect(playerName({ ...hass, entities: {} }, stateObj)).toBe("Speaker");
});
