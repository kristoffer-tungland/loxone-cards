import { describe, expect, it } from "vitest";

import {
  asList,
  browse,
  canSearch,
  mediaIcon,
  needsSigning,
  playCall,
  search,
  shelves,
  type MediaItem,
} from "../src/media-player/browse";
import type { HassEntityState, HomeAssistant } from "../src/types";

const item = (title: string, more: Partial<MediaItem> = {}): MediaItem => ({
  title,
  media_class: "directory",
  media_content_type: "library",
  media_content_id: title,
  can_play: false,
  can_expand: true,
  thumbnail: null,
  ...more,
});
const player = (supported_features: number) =>
  ({ entity_id: "media_player.a", state: "idle", attributes: { supported_features } }) as unknown as HassEntityState;

/** A `hass` that keeps the messages and gives one answer. */
const answering = (answer: unknown) => {
  const sent: Array<Record<string, unknown>> = [];
  const hass = { callWS: async (message: Record<string, unknown>) => (sent.push(message), answer) };
  return { hass: hass as unknown as HomeAssistant, sent };
};

describe("asking Home Assistant", () => {
  it("sends type and id together, or neither for the first page", async () => {
    const { hass, sent } = answering({ children: [item("A"), item("Dead", { can_expand: false })] });
    expect((await browse(hass, "media_player.a", null)).map(({ title }) => title)).toEqual(["A"]);
    await browse(hass, "media_player.a", item("A"));
    expect(sent).toEqual([
      { type: "media_player/browse_media", entity_id: "media_player.a" },
      { type: "media_player/browse_media", entity_id: "media_player.a", media_content_type: "library", media_content_id: "A" },
    ]);
  });
  it("searches", async () => {
    const { hass, sent } = answering({ result: [item("Hit")] });
    expect(await search(hass, "media_player.a", "hit")).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: "media_player/search_media", search_query: "hit" });
    expect(canSearch(player(131072))).toBe(false);
    expect(canSearch(player(131072 | 4194304))).toBe(true);
  });
  it("plays only what can be played, on a player that takes media", () => {
    const song = item("Song", { can_play: true });
    expect(playCall(player(512), song)?.data).toEqual({
      entity_id: "media_player.a",
      media_content_type: "library",
      media_content_id: "Song",
    });
    expect(playCall(player(0), song)).toBeNull();
    expect(playCall(player(512), item("Folder"))).toBeNull();
  });
});

describe("showing it", () => {
  it("makes shelves of categories, not of playlists", () => {
    const list = item("Playlist", { can_play: true });
    expect(shelves([item("Albums"), list])).toEqual({ shelves: [item("Albums")], loose: [list] });
  });
  it("lists songs, and shows covers as covers", () => {
    const song = item("Song", { can_play: true, can_expand: false });
    expect(asList([song, song])).toBe(true);
    expect(asList([{ ...song, thumbnail: "/a" }])).toBe(false);
    expect(asList([item("Genre")])).toBe(false);
  });
  it("knows a category by its content", () => {
    expect(mediaIcon(item("Albums", { children_media_class: "album" }))).toBe("mdi:album");
    expect(mediaIcon(item("Folder"))).toBe("mdi:folder-music");
  });
  it("signs only Home Assistant's own pictures without a token", () => {
    expect(needsSigning("/api/media_player_proxy/a/browse_media/album/1")).toBe(true);
    expect(needsSigning("/api/media_player_proxy/a/browse_media/album/1?token=x")).toBe(false);
    expect(needsSigning("https://i.scdn.co/image/1")).toBe(false);
  });
});
