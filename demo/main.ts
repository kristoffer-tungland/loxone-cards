/** The demo page: every card live, its options, and the YAML. */

import "./elements";
import "../src/index";

import { dump, load } from "js-yaml";
import { html, nothing, render } from "lit";

import type { ButtonConfig } from "../src/control/card";
import type { HomeAssistant, LovelaceCardConfig } from "../src/types";
import { defaultControls, supportedControls } from "../src/control/model";
import { COLORS, CONTROL_ENTITIES, HOUSE, PLAYGROUNDS, type Field, type Playground } from "./examples";
import { fullConfig, type DemoDialogs } from "./dialogs";
import { House } from "./house";

declare const __VERSION__: string;

type Config = LovelaceCardConfig;
type CardElement = HTMLElement & {
  hass?: HomeAssistant;
  layout?: string;
  setConfig(config: Config): void;
  getGridOptions?(): { columns?: number | "full"; rows?: number | "auto"; min_columns?: number; min_rows?: number };
};

/** What "Add a button" starts with: something that works at once. */
const NEW_BUTTONS: ButtonConfig[] = [
  { entity: "switch.coffee_machine", color: "orange" },
  { entity: "scene.movie_night", color: "indigo" },
  { entity: "switch.party_mode", color: "pink" },
  { entity: "light.kitchen", color: "amber" },
];

const REPO = "https://github.com/kristoffer-tungland/pyloxone-cards";
const house = new House();
const root = document.documentElement;
house.dark = root.dataset.theme === "dark";

// --- Cards -----------------------------------------------------------------------

const mounted = new Set<CardElement>();
house.onChange(() => {
  const { hass } = house;
  for (const card of mounted) card.hass = hass;
});

function createCard(config: Config): CardElement {
  const tag = String(config.type ?? "").replace(/^custom:/, "");
  if (!customElements.get(tag)) throw new Error(`There is no card "${config.type}" here`);
  const card = document.createElement(tag) as CardElement;
  card.setConfig(structuredClone(config));
  card.layout = "grid";
  card.hass = house.hass;
  return card;
}

/** A card in its cells of the sections grid. */
function cell(card: CardElement, columns?: number, rows?: number): HTMLElement {
  const options = card.getGridOptions?.() ?? {};
  const wide = columns ?? (typeof options.columns === "number" ? options.columns : 12);
  const element = document.createElement("div");
  element.className = "cell";
  element.style.gridColumn = `span ${wide}`;
  const high = rows ?? options.rows;
  if (typeof high === "number") {
    element.style.height = `calc(${high} * (var(--row-height) + var(--row-gap)) - var(--row-gap))`;
  }
  element.append(card);
  return element;
}

// --- A playground ------------------------------------------------------------------

class Play {
  private config: Config;
  private example = 0;
  private columns = 12;
  /** Rows of a card that follows its content; undefined = automatic. */
  private rows?: number;
  private yaml = "";
  private error = "";
  private card?: CardElement;

  constructor(
    private readonly spec: Playground,
    private readonly host: HTMLElement,
  ) {
    this.config = structuredClone(spec.examples[0].config);
    this.writeYaml();
    this.mount();
    this.render();
  }

  private mount(resetColumns = true): void {
    try {
      const card = createCard(this.config);
      const options = card.getGridOptions?.() ?? {};
      const min = options.min_columns ?? 1;
      if (resetColumns) this.rows = undefined;
      if (resetColumns) this.columns = typeof options.columns === "number" ? options.columns : 12;
      this.columns = Math.max(this.columns, min);
      if (this.card) mounted.delete(this.card);
      this.card = card;
      mounted.add(card);
      this.error = "";
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    }
    queueMicrotask(() => this.place());
  }

  private place(): void {
    const grid = this.host.querySelector(".stage .grid");
    if (grid && this.card) grid.replaceChildren(cell(this.card, this.columns, this.rows));
  }

  private writeYaml(): void {
    this.yaml = dump(this.config, { lineWidth: -1, noRefs: true });
  }

  private choose(index: number): void {
    this.example = index;
    this.config = structuredClone(this.spec.examples[index].config);
    this.writeYaml();
    this.mount();
    this.render();
  }

  private change(field: Field, value: unknown): void {
    const config: Config = { ...this.config };
    const empty = value === "" || value === undefined;
    if (JSON.stringify(value) === JSON.stringify(this.config[field.key])) return;
    if (empty || (field.default !== undefined && value === field.default)) delete config[field.key];
    else config[field.key] = value;
    if (field.key === "entity") {
      // The old entity's choices say nothing about the new one.
      for (const key of ["state_content", "dropdown_attribute", "active_states"]) delete config[key];
      if (this.spec.id === "control") delete config.controls;
      for (const key of ["heating_power", "heating_energy"]) delete config[key];
    }
    if (field.key === "dropdown_entity") {
      delete config.dropdown_attribute;
      delete config.dropdown_icon;
    }
    this.example = -1;
    this.config = config;
    this.writeYaml();
    this.mount(field.key === "layout");
    this.render();
  }

  private edit(text: string): void {
    this.yaml = text;
    this.example = -1;
    try {
      const config = load(text);
      if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("The YAML must be a list of settings");
      const before = this.config.layout;
      this.config = config as Config;
      this.mount(before !== this.config.layout);
    } catch (error) {
      this.error = error instanceof Error ? error.message.split("\n")[0] : String(error);
    }
    this.render();
  }

  private renderField(field: Field) {
    if (field.when && !field.when(this.config)) return nothing;
    const value = this.config[field.key] ?? field.default;
    const id = `${this.spec.id}-${field.key}`;
    switch (field.type) {
      case "boolean":
        return html`<label class="check">
          <input type="checkbox" .checked=${Boolean(value)} @change=${(ev: Event) => this.change(field, (ev.target as HTMLInputElement).checked)} />
          ${field.label}
        </label>`;
      case "checks": {
        // Only what the entity can do; without the setting, what the card chooses.
        const stateObj = house.states[String(this.config.entity)];
        const supported: string[] = stateObj ? supportedControls(stateObj) : [];
        const options = field.options!.filter(([key]) => supported.includes(key));
        if (!stateObj || !options.length) return nothing;
        const list: string[] = Array.isArray(value) ? value.map(String) : defaultControls(stateObj);
        return html`<fieldset>
          <legend>${field.label}</legend>
          <div class="checks">
            ${options.map(
              ([key, label]) => html`<label class="check">
                <input
                  type="checkbox"
                  .checked=${list.includes(key)}
                  @change=${(ev: Event) =>
                    this.change(field, (ev.target as HTMLInputElement).checked ? [...list, key] : list.filter((item) => item !== key))}
                />
                ${label}
              </label>`,
            )}
          </div>
        </fieldset>`;
      }
      case "buttons":
        return this.renderButtons(field, Array.isArray(value) ? (value as ButtonConfig[]) : []);
      case "select": {
        const text = String(value ?? "");
        const known = field.options!.some(([key]) => key === text);
        return html`<div class="field">
          <label for=${id}>${field.label}</label>
          <select id=${id} @change=${(ev: Event) => this.change(field, (ev.target as HTMLSelectElement).value)}>
            ${known ? nothing : html`<option value=${text} selected>${text || "–"}</option>`}
            ${field.options!.map(([key, label]) => html`<option value=${key} .selected=${key === text}>${label}</option>`)}
          </select>
        </div>`;
      }
      default:
        return html`<div class="field">
          <label for=${id}>${field.label}</label>
          <input
            id=${id}
            type="text"
            autocomplete="off"
            spellcheck="false"
            placeholder=${field.placeholder ?? ""}
            .value=${typeof value === "string" ? value : ""}
            @change=${(ev: Event) => this.change(field, (ev.target as HTMLInputElement).value)}
            @input=${(ev: Event) => {
              // An icon's name means nothing until it is whole.
              if (field.key !== "icon") this.change(field, (ev.target as HTMLInputElement).value);
            }}
          />
        </div>`;
    }
  }

  /** The card's own buttons: a list to add to, change, sort and remove from. */
  private renderButtons(field: Field, buttons: ButtonConfig[]) {
    const save = (list: ButtonConfig[]) => this.change(field, list.length ? list : undefined);
    const set = (index: number, change: Partial<ButtonConfig>) => {
      const next = buttons.map((button) => ({ ...button }));
      const button: Record<string, unknown> = { ...next[index], ...change };
      for (const key of Object.keys(button)) if (button[key] === "" || button[key] === undefined) delete button[key];
      next[index] = button as ButtonConfig;
      save(next);
    };
    const entities = CONTROL_ENTITIES.filter(([id]) => !id || /^(switch|light|scene|button|fan|cover|lock|media_player)\./.test(id));
    const select = (label: string, value: string, options: Array<[string, string]>, pick: (value: string) => void) => html`<label class="field">
      ${label}
      <select @change=${(ev: Event) => pick((ev.target as HTMLSelectElement).value)}>
        ${options.some(([key]) => key === value) ? nothing : html`<option value=${value} selected>${value}</option>`}
        ${options.map(([key, text]) => html`<option value=${key} .selected=${key === value}>${text}</option>`)}
      </select>
    </label>`;
    const text = (label: string, value: string, placeholder: string, event: "input" | "change", pick: (value: string) => void) => html`<label class="field">
      ${label}
      <input
        type="text"
        autocomplete="off"
        spellcheck="false"
        placeholder=${placeholder}
        .value=${value}
        @input=${(ev: Event) => event === "input" && pick((ev.target as HTMLInputElement).value)}
        @change=${(ev: Event) => pick((ev.target as HTMLInputElement).value)}
      />
    </label>`;
    return html`<fieldset>
      <legend>${field.label}</legend>
      ${buttons.map((button, index) => {
        const action = button.tap_action?.action ?? "";
        return html`<div class="button-row">
          <div class="button-head">
            <b>${button.name || String(house.states[button.entity ?? ""]?.attributes.friendly_name ?? `Button ${index + 1}`)}</b>
            <button
              class="tool"
              aria-label="Move up"
              ?disabled=${index === 0}
              @click=${() => {
                const next = [...buttons];
                [next[index - 1], next[index]] = [next[index], next[index - 1]];
                save(next);
              }}
            ><ha-icon icon="mdi:arrow-up"></ha-icon></button>
            <button class="tool" aria-label="Remove" @click=${() => save(buttons.filter((_button, other) => other !== index))}>
              <ha-icon icon="mdi:delete-outline"></ha-icon>
            </button>
          </div>
          <div class="button-fields">
            ${select("Entity", button.entity ?? "", entities, (entity) => set(index, { entity }))}
            ${select(
              "When pressed",
              action,
              [
                ["", "Press or switch the entity"],
                ["more-info", "Open the details"],
                ["navigate", "Go to a page"],
                ...(action === "perform-action" ? ([["perform-action", "Perform an action (see YAML)"]] as Array<[string, string]>) : []),
              ],
              (value) =>
                set(index, {
                  tap_action:
                    value === "navigate" ? { action: "navigate", navigation_path: "/lovelace/0" } : value === "perform-action" ? button.tap_action : value ? { action: value } : undefined,
                }),
            )}
            ${text("Name", button.name ?? "", "Shown without an icon", "input", (name) => set(index, { name }))}
            ${text("Icon", button.icon ?? "", "mdi:…", "change", (icon) => set(index, { icon }))}
            ${select("Color", button.color ?? "", COLORS, (color) => set(index, { color }))}
          </div>
          ${!button.entity && !action ? html`<p class="hint">Choose an entity or an action, or the button does nothing.</p>` : nothing}
        </div>`;
      })}
      <button class="chip" @click=${() => save([...buttons, NEW_BUTTONS[buttons.length % NEW_BUTTONS.length]])}>Add a button</button>
    </fieldset>`;
  }

  /** As a tap on the small card does in Home Assistant. */
  private openDialog(): void {
    const config = fullConfig(house.hass, this.config);
    if (!config) return;
    const { name, title } = this.config;
    const own = [name, title].find((text) => typeof text === "string" && text);
    dialogs.openCard(config, String(own ?? house.states[String(config.entity)]?.attributes.friendly_name ?? this.spec.title));
  }

  private render(): void {
    const { spec } = this;
    const options = this.card?.getGridOptions?.() ?? {};
    const min = options.min_columns ?? 1;
    render(
      html`
        <h2>${spec.title}</h2>
        <p>${spec.text}</p>
        <div class="chips" role="group" aria-label="Examples">
          ${spec.examples.map(
            (example, index) =>
              html`<button class="chip" aria-pressed=${index === this.example ? "true" : "false"} @click=${() => this.choose(index)}>
                ${example.label}
              </button>`,
          )}
        </div>
        <div class="play">
          <div class="stage">
            <div class="stage-inner">
              <div class="grid"></div>
              ${spec.situations
                ? html`<div class="chips" role="group" aria-label="Situation in the house" style="margin: 0; justify-content: center">
                    ${spec.situations.map(
                      (situation) =>
                        html`<button class="chip" @click=${() => situation.run(house, this.config)}>${situation.label}</button>`,
                    )}
                  </div>`
                : nothing}
              ${fullConfig(house.hass, this.config)
                ? html`<button class="chip dialog-chip" aria-haspopup="dialog" @click=${() => this.openDialog()}>
                    <ha-icon icon="mdi:open-in-app"></ha-icon>Full card in a dialog
                  </button>`
                : nothing}
              <div class="stage-tools">
                <label>
                  Width
                  <input
                    type="range"
                    min=${min}
                    max="12"
                    .value=${String(this.columns)}
                    aria-label="Width in columns"
                    @input=${(ev: Event) => {
                      this.columns = Number((ev.target as HTMLInputElement).value);
                      const element = this.host.querySelector<HTMLElement>(".stage .cell");
                      if (element) element.style.gridColumn = `span ${this.columns}`;
                      this.render();
                    }}
                  />
                  <output>${this.columns} columns</output>
                </label>
                ${options.rows === "auto"
                  ? html`<label>
                      Height
                      <input
                        type="range"
                        min=${options.min_rows ?? 1}
                        max="13"
                        .value=${String(this.rows ?? 13)}
                        aria-label="Height in rows"
                        @input=${(ev: Event) => {
                          const rows = Number((ev.target as HTMLInputElement).value);
                          this.rows = rows < 13 ? rows : undefined;
                          this.place();
                          this.render();
                        }}
                      />
                      <output>${this.rows ? `${this.rows} rows` : "Automatic"}</output>
                    </label>`
                  : nothing}
              </div>
            </div>
          </div>
          <div class="panel">
            <div class="form">${spec.fields.map((field) => this.renderField(field))}</div>
            <div class="yaml">
              <div class="yaml-head">
                <label for=${`${spec.id}-yaml`}>YAML, edit it here</label>
                <button
                  class="tool"
                  @click=${async (ev: Event) => {
                    const button = ev.currentTarget as HTMLElement;
                    try {
                      await navigator.clipboard.writeText(this.yaml);
                      button.textContent = "Copied";
                    } catch {
                      this.host.querySelector("textarea")?.select();
                      button.textContent = "Press Ctrl+C";
                    }
                    window.setTimeout(() => (button.textContent = "Copy"), 1600);
                  }}
                >Copy</button>
              </div>
              <textarea
                id=${`${spec.id}-yaml`}
                spellcheck="false"
                autocapitalize="off"
                .value=${this.yaml}
                @input=${(ev: Event) => this.edit((ev.target as HTMLTextAreaElement).value)}
              ></textarea>
              ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
            </div>
          </div>
        </div>
      `,
      this.host,
    );
  }
}

// --- The page ----------------------------------------------------------------------

function setTheme(theme: "dark" | "light"): void {
  root.dataset.theme = theme;
  try {
    localStorage.setItem("theme", theme);
  } catch {
    // Private window: the choice lasts as long as the page.
  }
  house.setDark(theme === "dark");
}

render(
  html`
    <div class="top">
      <div class="wrap">
        <a class="logo" href="#top">PyLoxone Cards <small>${__VERSION__}</small></a>
        <nav aria-label="Cards">
          ${PLAYGROUNDS.map((item) => html`<a href=${`#${item.id}`}>${item.title}</a>`)}
          <a href="#install">Install</a>
        </nav>
        <button class="tool" aria-label="Switch between light and dark" @click=${() => setTheme(root.dataset.theme === "dark" ? "light" : "dark")}>
          <ha-icon icon="mdi:theme-light-dark"></ha-icon>
        </button>
        <a class="tool" href=${REPO}><ha-icon icon="mdi:github"></ha-icon><span>GitHub</span></a>
      </div>
    </div>
    <main class="wrap" id="top">
      <header>
        <h1>Home Assistant cards that work like Loxone</h1>
        <p class="lead">
          This is a simulated house, running in your browser. Switch, dim and drag: the cards are the real ones, only the house
          is made up.
        </p>
        <div class="chips all-cards" role="group" aria-label="All cards">
          ${PLAYGROUNDS.map((item) => html`<a class="chip" href=${`#${item.id}`}>${item.title}</a>`)}
        </div>
      </header>
      <div class="house"></div>
      <div class="house-bar">
        <span>Tap a small card: its full card opens in a dialog that works as Home Assistant's own. Every service call shows at the bottom of the screen.</span>
        <button class="chip" @click=${() => house.reset()}>Reset the house</button>
      </div>
      ${PLAYGROUNDS.map((item) => html`<section id=${item.id}></section>`)}
      <section id="install">
        <h2>Install</h2>
        <p>In Home Assistant, with HACS:</p>
        <ol class="steps">
          <li>Open HACS, choose <b>Custom repositories</b> in the menu and add <code>${REPO}</code> with the type <b>Dashboard</b>.</li>
          <li>Install <b>PyLoxone Cards</b> and reload the browser.</li>
          <li>Add a card from the card picker, or paste YAML from this page and change the entities to your own.</li>
        </ol>
        <p>
          The Loxone entities come from <a href="https://github.com/JoDehli/PyLoxone">PyLoxone</a>. Control and Light Overview
          work with any entity. The <a href=${`${REPO}#readme`}>README</a> has every option.
        </p>
      </section>
    </main>
    <footer>
      <div class="wrap">
        <p>
          A community project under the MIT license. It is not made, endorsed or supported by Loxone Electronics GmbH. “Loxone”
          is a trademark of Loxone Electronics GmbH.
        </p>
        <p>Templates on this page understand <code>states()</code>, <code>state_attr()</code> and a one-line <code>if</code>; Home Assistant understands all of Jinja.</p>
      </div>
    </footer>
    <div class="log" role="status" aria-live="polite" popover="manual"></div>
    <demo-dialogs></demo-dialogs>
  `,
  document.querySelector<HTMLElement>("#app")!,
);

const dialogs = document.querySelector<DemoDialogs>("demo-dialogs")!;
dialogs.hass = house.hass;
house.onChange(() => (dialogs.hass = house.hass));

const houseElement = document.querySelector(".house")!;
for (const configs of HOUSE) {
  const grid = document.createElement("div");
  grid.className = "grid";
  for (const config of configs) {
    const card = createCard(config);
    mounted.add(card);
    grid.append(cell(card));
  }
  houseElement.append(grid);
}
for (const item of PLAYGROUNDS) new Play(item, document.getElementById(item.id)!);
// The sections have their height now: go to the one in the address.
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" });

// --- What Home Assistant does around the cards ---------------------------------------

const log = document.querySelector<HTMLElement>(".log")!;

function note(title: string, detail: string): void {
  const line = document.createElement("div");
  const strong = document.createElement("b");
  strong.textContent = title;
  line.append(strong, ` ${detail}`);
  log.append(line);
  while (log.childElementCount > 3) log.firstElementChild!.remove();
  // Shown anew it is above a dialog that was opened meanwhile.
  if (log.matches(":popover-open")) log.hidePopover();
  log.showPopover();
  window.setTimeout(() => line.remove(), 4500);
}

house.onCall(({ domain, service, data }) => {
  // Fetched by the cards themselves; nothing was pressed.
  if (service === "get_control_notes" || service === "get_energy_flow" || service === "get_icon") return;
  const { entity_id, ...rest } = data;
  const details = Object.entries(rest).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.map((v) => (v && typeof v === "object" ? JSON.stringify(v) : v)).join(", ") : value}`);
  note(`${domain}.${service}`, [([] as unknown[]).concat(entity_id ?? []).join(", "), ...details].filter(Boolean).join(" · "));
});

function moreInfo(entityId: string | undefined): void {
  if (entityId && house.states[entityId]) dialogs.openDetails(entityId);
}

window.addEventListener("hass-more-info", (ev) => moreInfo((ev as CustomEvent<{ entityId: string }>).detail.entityId));

interface Action {
  action: string;
  perform_action?: string;
  service?: string;
  data?: Record<string, unknown>;
  target?: Record<string, unknown>;
  navigation_path?: string;
  url_path?: string;
  entity?: string;
  confirmation?: boolean | { text?: string };
}

window.addEventListener("hass-action", (ev) => {
  const { config, action } = (ev as CustomEvent<{ config: Record<string, unknown>; action: "tap" | "hold" }>).detail;
  const todo = config[`${action}_action`] as Action | undefined;
  const entity = config.entity as string | undefined;
  if (!todo) return;
  if (todo.confirmation) {
    const text = typeof todo.confirmation === "object" ? todo.confirmation.text : undefined;
    if (!window.confirm(text ?? "Are you sure?")) return;
  }
  switch (todo.action) {
    case "more-info":
      moreInfo(todo.entity ?? entity);
      break;
    case "toggle":
      if (entity) void house.hass.callService!("homeassistant", "toggle", { entity_id: entity });
      break;
    case "perform-action":
    case "call-service": {
      const [domain, service] = String(todo.perform_action ?? todo.service ?? "").split(".");
      void house.hass.callService!(domain, service, { ...todo.target, ...todo.data });
      break;
    }
    case "navigate":
      note("navigate", String(todo.navigation_path));
      break;
    case "url":
      note("open", String(todo.url_path));
      break;
    default:
      note(todo.action, "is not part of the demo");
  }
});
