/** The library of the full media player: shelves, pages, search and sources. */

import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { repeat } from "lit/directives/repeat.js";

import { noTapZoom } from "../no-tap-zoom";
import { isAvailable, selectSpec, type ServiceCall } from "../control/model";
import { dialogButton, dialogPageChanged, type DialogPage } from "../dialog/dialog";
import { closeMoodMenu, moodStyles, openMoodMenu, renderMoodMenu } from "../light-controller/moods";
import { localize, type StringKey } from "../localize";
import type { HassEntityState, HomeAssistant } from "../types";
import {
  asList,
  browse,
  canSearch,
  itemKey,
  kindKey,
  mediaIcon,
  needsSigning,
  playCall,
  search,
  shelves,
  type MediaItem,
} from "./browse";

export const MP_LIBRARY_TAG = "loxone-media-library";

/** A list of items, on its way, there, or failed. */
type Page = { items: MediaItem[] } | "loading" | "error";

const SEARCH_MS = 500;
/** On a shelf; its title opens the rest. */
const SHELF_ITEMS = 20;
/** On a page, before "More". */
const PAGE_ITEMS = 60;

export class LoxoneMediaLibrary extends LitElement {
  static properties = {
    hass: { attribute: false },
    stateObj: { attribute: false },
    name: {},
    _path: { state: true },
    _query: { state: true },
    _found: { state: true },
    _limit: { state: true },
  };

  hass?: HomeAssistant;
  stateObj?: HassEntityState;
  name = "";
  /** The opened items, outermost first; empty on the first page. */
  private _path: MediaItem[] = [];
  /** The text searched for; null when not searching. */
  private _query: string | null = null;
  private _found: Page | null = null;
  private _limit = PAGE_ITEMS;
  private _pages = new Map<string, Page>();
  /** Signed addresses of pictures; "" while asked for, or refused. */
  private _signed = new Map<string, string>();
  private _broken = new Set<string>();
  /** A source chosen here may bring another library, once the player has it. */
  private _sourcePicked = false;
  /** The page last rendered, as `_pageKey()`. */
  private _shownPage = "";
  private _searchTimer?: number;
  private _visible?: IntersectionObserver;

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this._searchTimer);
    this._visible?.disconnect();
    this._visible = undefined;
  }

  connectedCallback(): void {
    super.connectedCallback();
    // A signed address lives for minutes; after a while away, ask again.
    this._signed.clear();
    this.requestUpdate();
  }

  protected shouldUpdate(changed: PropertyValues): boolean {
    // `hass` changes with every entity of the house; the player has its own property.
    return changed.size > 1 || !changed.has("hass") || !changed.get("hass");
  }

  protected willUpdate(changed: PropertyValues): void {
    const old = changed.get("stateObj") as HassEntityState | undefined;
    if (!old || !this.stateObj) return;
    if (old.entity_id !== this.stateObj.entity_id) {
      this._closeSearch();
      this._path = [];
      this._pages.clear();
    } else if (this._sourcePicked && old.attributes.source !== this.stateObj.attributes.source) {
      this._sourcePicked = false;
      this._pages.clear();
      this._go([]);
    } else if (!isAvailable(old) && isAvailable(this.stateObj)) {
      this._pages.clear();
    }
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has("_path") || (changed.has("_query") && (this._query === null) !== (changed.get("_query") === null))) {
      this.shadowRoot?.querySelector(".content")?.scrollTo({ top: 0 });
    }
    // Not with every letter of a search: the dialog takes the focus.
    const shown = this._pageKey();
    if (shown !== this._shownPage) {
      this._shownPage = shown;
      if (this.hasAttribute("no-title")) dialogPageChanged(this);
    }
    // A shelf is filled when it comes into view: a library may have many, and slow ones.
    this._visible ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const item = (entry.target as HTMLElement & { item?: MediaItem }).item;
          if (entry.isIntersecting && item) this._page(item);
        }
      },
      { rootMargin: "100px" },
    );
    this._visible.disconnect();
    for (const shelf of this.shadowRoot?.querySelectorAll(".shelf.waiting") ?? []) this._visible.observe(shelf);
  }

  // --- Data --------------------------------------------------------------------

  /** The content of an item (null = the library), asked for the first time it is needed. */
  private _page(item: MediaItem | null): Page {
    const key = itemKey(item);
    const known = this._pages.get(key);
    if (known) return known;
    const { hass, stateObj, _pages: pages } = this;
    if (!hass?.callWS || !stateObj) return "loading";
    pages.set(key, "loading");
    const entityId = stateObj.entity_id;
    const set = (page: Page) => {
      // Another player, or asked again meanwhile.
      if (this.stateObj?.entity_id !== entityId || pages.get(key) !== "loading") return;
      pages.set(key, page);
      this.requestUpdate();
    };
    browse(hass, entityId, item).then(
      (items) => set({ items }),
      () => set("error"),
    );
    return "loading";
  }

  private _retry(item: MediaItem | null): void {
    this._pages.delete(itemKey(item));
    this.requestUpdate();
  }

  private _search(query: string): void {
    this._query = query;
    this._limit = PAGE_ITEMS;
    window.clearTimeout(this._searchTimer);
    if (!query.trim()) {
      this._found = null;
      return;
    }
    this._found = "loading";
    this._searchTimer = window.setTimeout(async () => {
      let found: Page;
      try {
        found = { items: await search(this.hass!, this.stateObj!.entity_id, query.trim()) };
      } catch {
        found = "error";
      }
      // An answer to an older text comes too late.
      if (this._query === query) this._found = found;
    }, SEARCH_MS);
  }

  private _closeSearch(): void {
    window.clearTimeout(this._searchTimer);
    this._query = null;
    this._found = null;
  }

  private async _openSearch(): Promise<void> {
    this._query ??= "";
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLInputElement>("input")?.focus();
  }

  private _picture(item: MediaItem): string | null {
    const { thumbnail } = item;
    if (!thumbnail || this._broken.has(thumbnail)) return null;
    if (!needsSigning(thumbnail)) return thumbnail.startsWith("/") ? this._url(thumbnail) : thumbnail;
    const signed = this._signed.get(thumbnail);
    if (signed !== undefined) return signed ? this._url(signed) : null;
    this._signed.set(thumbnail, "");
    this.hass!.callWS!<{ path: string }>({ type: "auth/sign_path", path: thumbnail, expires: 3600 }).then(
      ({ path }) => {
        this._signed.set(thumbnail, path);
        this.requestUpdate();
      },
      () => undefined,
    );
    return null;
  }

  private _url(path: string): string {
    return this.hass!.hassUrl?.(path) ?? path;
  }

  // --- Actions -----------------------------------------------------------------

  private _t(key: StringKey): string {
    return localize(this.hass, key);
  }

  private _call(call: ServiceCall | null): void {
    if (call) void this.hass?.callService?.(call.domain, call.service, call.data);
  }

  private _go(path: MediaItem[]): void {
    this._closeSearch();
    this._limit = PAGE_ITEMS;
    this._path = path;
  }

  private _open(item: MediaItem): void {
    // From the search the way back is the first page.
    if (item.can_expand) this._go(this._query === null ? [...this._path, item] : [item]);
    else this._call(playCall(this.stateObj!, item));
  }

  /** The search is one page, whatever its text. */
  private _pageKey(): string {
    return this._query !== null ? "search" : this._path.map(itemKey).join("\n\n");
  }

  /** In the dialog around the card. */
  dialogPage(): DialogPage | undefined {
    const back = () => this._back();
    if (this._query !== null) return { title: this._t("mp_search"), back };
    const page = this._path[this._path.length - 1];
    if (!page || !this.stateObj) return undefined;
    const play = playCall(this.stateObj, page);
    return {
      title: page.title,
      back,
      actions: play ? dialogButton("mdi:play", this._t("mp_play"), () => this._call(play)) : undefined,
    };
  }

  private _back(): void {
    if (this._query !== null) this._closeSearch();
    else this._go(this._path.slice(0, -1));
  }

  private _moreInfo(): void {
    this.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId: this.stateObj!.entity_id }, bubbles: true, composed: true }),
    );
  }

  // --- Render ------------------------------------------------------------------

  protected render() {
    if (!this.hass || !this.stateObj) return nothing;
    const page = this._path[this._path.length - 1] ?? null;
    const searching = this._query !== null;
    const inside = searching || page !== null;
    const sources = selectSpec(this.stateObj, "source");
    const play = page && !searching ? playCall(this.stateObj, page) : null;
    return html`
      ${this._renderSidebar(sources)}
      <div class="main">
        <div class="title-bar">
          ${inside ? this._round("mdi:chevron-left", "lc_back", () => this._back()) : html`<span></span>`}
          <button class="title" @click=${this._moreInfo}>${page && !searching ? page.title : this.name}</button>
          ${play ? this._round("mdi:play", "mp_play", () => this._call(play), "accent") : html`<span></span>`}
        </div>
        ${this._renderTools(sources, inside)}
        <div class="content">${searching ? this._renderFound() : page ? this._renderPage(page) : this._renderHome()}</div>
      </div>
      ${sources
        ? renderMoodMenu(this._t("mp_source"), sources.options, sources.selected, (source) => {
            closeMoodMenu(this.shadowRoot);
            this._source(sources, source);
          })
        : nothing}
    `;
  }

  private _source(sources: NonNullable<ReturnType<typeof selectSpec>>, source: string): void {
    if (source === sources.selected) return;
    this._call(sources.set(source));
    this._sourcePicked = true;
  }

  /** Search, source and settings, as in the app on a phone; wide cards have the sidebar. */
  private _renderTools(sources: ReturnType<typeof selectSpec>, inside: boolean) {
    if (this._query !== null) {
      return html`<div class="tools searching">
        <label class="search">
          <ha-icon icon="mdi:magnify"></ha-icon>
          <input
            type="search"
            enterkeyhint="search"
            aria-label=${this._t("mp_search")}
            placeholder=${this._t("mp_search")}
            .value=${this._query}
            @input=${(ev: Event) => this._search((ev.target as HTMLInputElement).value)}
            @keydown=${(ev: KeyboardEvent) => {
              // Home Assistant has shortcuts on plain letters.
              ev.stopPropagation();
              if (ev.key === "Escape") this._closeSearch();
            }}
          />
        </label>
      </div>`;
    }
    if (inside) return nothing;
    return html`<div class="tools">
      ${canSearch(this.stateObj!) ? this._round("mdi:magnify", "mp_search", () => void this._openSearch()) : nothing}
      ${sources
        ? html`<button
            class="source"
            aria-haspopup="listbox"
            aria-label=${this._t("mp_source")}
            @click=${(ev: Event) => openMoodMenu(ev.currentTarget as HTMLElement, this.shadowRoot)}
          >
            <ha-icon class="accent" icon="mdi:music-circle"></ha-icon>
            <span class="line">${sources.selected ?? this._t("mp_source")}</span>
            <ha-icon icon="mdi:unfold-more-horizontal"></ha-icon>
          </button>`
        : html`<span class="space"></span>`}
      ${this._round("mdi:cog", "mp_settings", () => this._moreInfo())}
    </div>`;
  }

  private _renderSidebar(sources: ReturnType<typeof selectSpec>) {
    const root = this._page(null);
    const categories = typeof root === "string" ? [] : shelves(root.items).shelves;
    const home = !this._path.length && this._query === null;
    const entry = (icon: string, text: string, on: boolean, press: () => void) =>
      html`<button class="entry ${on ? "on" : ""}" aria-current=${on ? "true" : "false"} @click=${press}>
        <ha-icon .icon=${icon}></ha-icon><span class="line">${text}</span>
      </button>`;
    return html`<nav class="sidebar">
      ${entry("mdi:home", this._t("mp_home"), home, () => this._go([]))}
      ${canSearch(this.stateObj!)
        ? entry("mdi:magnify", this._t("mp_search"), this._query !== null, () => void this._openSearch())
        : nothing}
      ${categories.map((item) =>
        entry(mediaIcon(item), item.title, this._query === null && itemKey(this._path[0] ?? null) === itemKey(item), () =>
          this._go([item]),
        ),
      )}
      ${sources
        ? html`<hr />
            ${sources.options.map((source) =>
              entry("mdi:music-circle", source, source === sources.selected, () => this._source(sources, source)),
            )}`
        : nothing}
      <hr />
      ${entry("mdi:cog", this._t("mp_settings"), false, () => this._moreInfo())}
    </nav>`;
  }

  private _renderHome() {
    const root = this._page(null);
    if (typeof root === "string") return this._renderState(root, null);
    if (!root.items.length) return this._note("mp_empty");
    const { shelves: rows, loose } = shelves(root.items);
    return html`
      ${loose.length ? this._renderItems(loose) : nothing}
      ${repeat(rows, itemKey, (item) => this._renderShelf(item))}
    `;
  }

  private _renderShelf(item: MediaItem) {
    const page = this._pages.get(itemKey(item));
    // Nothing inside, or it cannot be read: the title alone still leads there.
    const items = page && typeof page !== "string" ? page.items : [];
    const waiting = !page || page === "loading";
    return html`<section class="shelf ${page ? "" : "waiting"}" .item=${item}>
      <button class="heading" @click=${() => this._go([item])}>
        <span class="line">${item.title}</span><ha-icon icon="mdi:chevron-right"></ha-icon>
      </button>
      ${waiting
        ? html`<div class="strip" aria-hidden="true">${[1, 2, 3, 4, 5].map(() => html`<div class="item"><div class="art"></div></div>`)}</div>`
        : items.length
          ? html`<div class="strip">${items.slice(0, SHELF_ITEMS).map((child) => this._renderItem(child))}</div>`
          : nothing}
    </section>`;
  }

  private _renderPage(item: MediaItem) {
    const page = this._page(item);
    if (typeof page === "string") return this._renderState(page, item);
    return page.items.length ? this._renderItems(page.items) : this._note("mp_empty");
  }

  private _renderFound() {
    const found = this._found;
    if (!found) return nothing;
    if (found === "loading") return this._note("mp_loading");
    if (found === "error") return this._note("mp_error");
    return found.items.length ? this._renderItems(found.items) : this._note("mp_nothing_found");
  }

  private _renderItems(items: MediaItem[]) {
    const list = asList(items);
    return html`
      <div class=${list ? "list" : "wall"}>
        ${items.slice(0, this._limit).map((item) => (list ? this._renderLine(item) : this._renderItem(item)))}
      </div>
      ${items.length > this._limit
        ? html`<button class="more" @click=${() => (this._limit += PAGE_ITEMS)}>${this._t("lc_more")}</button>`
        : nothing}
    `;
  }

  private _renderState(state: "loading" | "error", item: MediaItem | null) {
    return state === "loading"
      ? this._note("mp_loading")
      : html`${this._note("mp_error")}
          <button class="more" @click=${() => this._retry(item)}>${this._t("mp_retry")}</button>`;
  }

  private _note(key: StringKey) {
    return html`<div class="note" role="status">${this._t(key)}</div>`;
  }

  private _art(item: MediaItem) {
    const picture = this._picture(item);
    return picture
      ? html`<img
          alt=""
          loading="lazy"
          src=${picture}
          @error=${() => {
            this._broken.add(item.thumbnail!);
            this.requestUpdate();
          }}
        />`
      : html`<ha-icon .icon=${mediaIcon(item)}></ha-icon>`;
  }

  /** A cover opens what is inside it; its round button plays it at once. */
  private _renderItem(item: MediaItem) {
    const kind = kindKey(item);
    const play = playCall(this.stateObj!, item);
    return html`<div class="item">
      <button class="open" title=${item.title} ?disabled=${!item.can_expand && !play} @click=${() => this._open(item)}>
        <span class="art">${this._art(item)}</span>
        <span class="line">${item.title}</span>
        ${kind ? html`<span class="line kind">${this._t(kind)}</span>` : nothing}
      </button>
      ${play
        ? html`<button class="play" aria-label="${this._t("mp_play")} ${item.title}" @click=${() => this._call(play)}>
            <ha-icon icon="mdi:play"></ha-icon>
          </button>`
        : nothing}
    </div>`;
  }

  private _renderLine(item: MediaItem) {
    const play = playCall(this.stateObj!, item);
    return html`<div class="entry-line">
      <button class="open" ?disabled=${!item.can_expand && !play} @click=${() => this._open(item)}>
        <span class="art">${this._art(item)}</span>
        <span class="line">${item.title}</span>
        ${item.can_expand ? html`<ha-icon icon="mdi:chevron-right"></ha-icon>` : nothing}
      </button>
      ${item.can_expand && play
        ? this._round("mdi:play", "mp_play", () => this._call(play))
        : nothing}
    </div>`;
  }

  private _round(icon: string, label: StringKey, press: () => void, cls = "") {
    return html`<button class="round ${cls}" aria-label=${this._t(label)} title=${this._t(label)} @click=${press}>
      <ha-icon .icon=${icon}></ha-icon>
    </button>`;
  }

  static styles = [
    moodStyles,
    css`
      :host {
        display: flex;
        min-height: 0;
        container-type: inline-size;
        --lx-surface: var(--secondary-background-color, rgba(127, 127, 127, 0.18));
      }
      button {
        all: unset;
        touch-action: manipulation;
        box-sizing: border-box;
        cursor: pointer;
        min-width: 0;
      }
      button:disabled {
        cursor: default;
      }
      button:focus-visible,
      .search:focus-within {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .line {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
      }
      .accent {
        color: var(--lx-green-text, var(--lx-green));
      }
      .main {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }

      .title-bar {
        flex: none;
        display: grid;
        grid-template-columns: 40px minmax(0, 1fr) 40px;
        align-items: center;
        gap: 8px;
        padding: 8px 12px 0;
        min-height: 40px;
      }
      /* The dialog around the card has the name and the buttons. */
      :host([no-title]) .title-bar {
        display: none;
      }
      .title {
        justify-self: center;
        max-width: 100%;
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .round {
        flex: none;
        width: 40px;
        height: 40px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--lx-control-bg);
        --mdc-icon-size: 22px;
      }
      .tools {
        flex: none;
        display: flex;
        gap: 8px;
        padding: 4px 12px 0;
      }
      .source,
      .search {
        flex: 1;
        min-width: 0;
        height: 40px;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 12px;
        border-radius: 20px;
        background: var(--lx-control-bg);
        --mdc-icon-size: 22px;
      }
      .source .line {
        flex: 1;
      }
      .source ha-icon:last-child {
        --mdc-icon-size: 18px;
      }
      .space {
        flex: 1;
      }
      input {
        all: unset;
        touch-action: manipulation;
        flex: 1;
        min-width: 0;
        height: 100%;
        /* Smaller text makes iOS zoom in. */
        font-size: 16px;
      }

      /* A library is as long as it is: this is the one place that scrolls. */
      .content {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        scrollbar-width: none;
        padding: 8px 0 12px;
      }
      .content::-webkit-scrollbar,
      .strip::-webkit-scrollbar {
        display: none;
      }
      .shelf {
        padding-top: 6px;
      }
      .heading {
        display: flex;
        align-items: center;
        gap: 4px;
        max-width: 100%;
        padding: 6px 12px;
        font-weight: 700;
        --mdc-icon-size: 20px;
      }
      .heading ha-icon {
        color: var(--secondary-text-color);
      }
      .strip {
        display: flex;
        gap: 10px;
        overflow-x: auto;
        scrollbar-width: none;
        padding: 0 12px;
        scroll-padding: 0 12px;
        scroll-snap-type: x proximity;
      }
      .strip .item {
        flex: none;
        width: 116px;
        scroll-snap-align: start;
      }
      .wall {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
        gap: 12px 10px;
        padding: 0 12px;
      }
      .item {
        position: relative;
        min-width: 0;
        /* The cover is a square: its play button finds the corner by the width. */
        container-type: inline-size;
      }
      .item .open {
        display: flex;
        flex-direction: column;
        width: 100%;
        font-size: 0.9em;
        font-weight: 600;
      }
      .item .art {
        width: 100%;
        aspect-ratio: 1;
        margin-bottom: 4px;
        --mdc-icon-size: 40px;
      }
      .art {
        flex: none;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        border-radius: 8px;
        background: var(--lx-control-bg);
        color: var(--secondary-text-color);
      }
      .art img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .kind {
        font-size: 0.9em;
        font-weight: 400;
        color: var(--secondary-text-color);
      }
      .item .play {
        position: absolute;
        left: 6px;
        top: calc(100cqw - 42px);
        width: 36px;
        height: 36px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #fff;
        background: rgba(20, 20, 20, 0.8);
        --mdc-icon-size: 24px;
      }
      .item .play:active {
        background: var(--lx-green);
      }

      .list {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 0 12px;
      }
      .entry-line {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .entry-line .open {
        flex: 1;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 4px;
        border-radius: 10px;
      }
      .entry-line .open:hover {
        background: var(--lx-control-bg);
      }
      .entry-line .line {
        flex: 1;
      }
      .entry-line .art {
        width: 40px;
        height: 40px;
      }
      .note {
        padding: 24px 12px;
        text-align: center;
        color: var(--secondary-text-color);
      }
      .more {
        display: block;
        width: fit-content;
        margin: 12px auto 0;
        padding: 8px 20px;
        border-radius: 20px;
        background: var(--lx-control-bg);
      }

      /* Wide, as the app on a computer: the tools move into a sidebar. */
      .sidebar {
        display: none;
        flex: none;
        box-sizing: border-box;
        width: 200px;
        overflow-y: auto;
        scrollbar-width: none;
        padding: 12px 8px;
        background: var(--lx-control-bg);
      }
      .entry {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        height: 38px;
        padding: 0 10px;
        border-radius: 8px;
        color: var(--secondary-text-color);
        --mdc-icon-size: 20px;
      }
      .entry:hover {
        color: var(--primary-text-color);
      }
      .entry.on {
        color: var(--lx-green-text, var(--lx-green));
      }
      hr {
        border: 0;
        border-top: 1px solid var(--divider-color);
        margin: 8px 10px;
      }
      @container (min-width: 700px) {
        .sidebar {
          display: block;
        }
        .tools:not(.searching) {
          display: none;
        }
        .wall {
          grid-template-columns: repeat(auto-fill, minmax(116px, 1fr));
        }
      }
      @container (max-width: 300px) {
        .strip .item {
          width: 92px;
        }
      }
    `,
    noTapZoom,
  ];
}
