/**
 * A media player's library, as Home Assistant's `media_player/browse_media`
 * and `media_player/search_media` give it. No Lit, no DOM.
 */

import type { ServiceCall } from "../control/model";
import type { HassEntityState, HomeAssistant } from "../types";
import type { StringKey } from "../localize";

/** `BrowseMedia` of Home Assistant; the children only on the item asked for. */
export interface MediaItem {
  title: string;
  media_class: string;
  media_content_type: string;
  media_content_id: string;
  children_media_class?: string | null;
  can_play: boolean;
  can_expand: boolean;
  thumbnail?: string | null;
  children?: MediaItem[];
}

const PLAY_MEDIA = 512;
const BROWSE_MEDIA = 131072;
const SEARCH_MEDIA = 4194304;

const supports = (stateObj: HassEntityState, feature: number): boolean =>
  (Number(stateObj.attributes.supported_features ?? 0) & feature) !== 0;

export const canBrowse = (stateObj: HassEntityState): boolean => supports(stateObj, BROWSE_MEDIA);
export const canSearch = (stateObj: HassEntityState): boolean =>
  canBrowse(stateObj) && supports(stateObj, SEARCH_MEDIA);

/** One item of the library, for keys and comparisons. */
export const itemKey = (item: MediaItem | null): string =>
  item ? `${item.media_content_type}\n${item.media_content_id}` : "";

/** The children of an item; of the library itself without one. */
export async function browse(hass: HomeAssistant, entityId: string, item: MediaItem | null): Promise<MediaItem[]> {
  const result = await hass.callWS!<MediaItem>({
    type: "media_player/browse_media",
    entity_id: entityId,
    // Both or neither; the library's own root may have an empty id.
    ...(item ? { media_content_type: item.media_content_type, media_content_id: item.media_content_id } : {}),
  });
  return usable(result.children);
}

export async function search(hass: HomeAssistant, entityId: string, query: string): Promise<MediaItem[]> {
  const result = await hass.callWS!<{ result?: MediaItem[] }>({
    type: "media_player/search_media",
    entity_id: entityId,
    search_query: query,
  });
  return usable(result.result);
}

/** What can be neither played nor opened is of no use here. */
const usable = (items: MediaItem[] | undefined): MediaItem[] =>
  (items ?? []).filter((item) => item.can_play || item.can_expand);

export function playCall(stateObj: HassEntityState, item: MediaItem): ServiceCall | null {
  if (!item.can_play || !supports(stateObj, PLAY_MEDIA)) return null;
  return {
    domain: "media_player",
    service: "play_media",
    data: {
      entity_id: stateObj.entity_id,
      media_content_type: item.media_content_type,
      media_content_id: item.media_content_id,
    },
  };
}

/** The library's first page: a shelf for each category, and what is not one. */
export function shelves(items: MediaItem[]): { shelves: MediaItem[]; loose: MediaItem[] } {
  // An album or a playlist at the top is an item, not a category.
  const isShelf = (item: MediaItem) => item.can_expand && !item.can_play;
  return { shelves: items.filter(isShelf), loose: items.filter((item) => !isShelf(item)) };
}

/** Songs without covers read better as a list than as a wall of equal squares. */
export function asList(items: MediaItem[]): boolean {
  return items.length > 0 && items.filter((item) => item.thumbnail).length < items.length / 2 && items.some((item) => !item.can_expand);
}

const ICONS: Record<string, string> = {
  album: "mdi:album",
  app: "mdi:application",
  artist: "mdi:account-music",
  channel: "mdi:radio",
  composer: "mdi:account-music",
  directory: "mdi:folder-music",
  episode: "mdi:television-classic",
  game: "mdi:gamepad-variant",
  genre: "mdi:music-note",
  image: "mdi:image",
  movie: "mdi:movie",
  music: "mdi:music-note",
  playlist: "mdi:playlist-music",
  podcast: "mdi:podcast",
  season: "mdi:television-classic",
  track: "mdi:music-note",
  tv_show: "mdi:television-classic",
  url: "mdi:web",
  video: "mdi:video",
};

/** A category is known by what is in it. */
export function mediaIcon(item: MediaItem): string {
  const inside = item.media_class === "directory" ? item.children_media_class : null;
  return ICONS[inside ?? ""] ?? ICONS[item.media_class] ?? "mdi:music-note";
}

const KINDS: Record<string, StringKey> = {
  album: "mp_kind_album",
  artist: "mp_kind_artist",
  channel: "mp_kind_channel",
  genre: "mp_kind_genre",
  playlist: "mp_kind_playlist",
  podcast: "mp_kind_podcast",
  track: "mp_kind_track",
};

/** "Album", "Playlist" … under the title; null for what needs no word. */
export const kindKey = (item: MediaItem): StringKey | null => KINDS[item.media_class] ?? null;

/**
 * Home Assistant's own pictures need a signed address, as an `<img>` cannot
 * log in. Those with a token have one already.
 */
export const needsSigning = (thumbnail: string): boolean =>
  thumbnail.startsWith("/api/") && !/[?&](token|authSig)=/.test(thumbnail);
