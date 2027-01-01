/** The small part of Home Assistant's frontend objects the cards use. */

export interface HassEntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed: string;
  last_updated: string;
}

/** Entry of `hass.entities` (the entity registry, display subset). */
export interface HassEntityRegistryEntry {
  entity_id: string;
  device_id?: string | null;
  area_id?: string | null;
  name?: string | null;
  /** Chosen by the user. */
  icon?: string | null;
  platform?: string;
  hidden?: boolean;
  entity_category?: string | null;
}

/** Entry of `hass.devices` (the device registry). */
export interface HassDevice {
  id: string;
  name?: string | null;
  name_by_user?: string | null;
  model?: string | null;
  manufacturer?: string | null;
  area_id?: string | null;
  via_device_id?: string | null;
  /** [domain, id] pairs. */
  identifiers?: Array<[string, string]>;
}

export interface HassArea {
  area_id: string;
  name: string;
  floor_id?: string | null;
}

export interface HassFloor {
  floor_id: string;
  name: string;
}

export interface HomeAssistant {
  states: Record<string, HassEntityState>;
  entities: Record<string, HassEntityRegistryEntry>;
  devices: Record<string, HassDevice>;
  areas?: Record<string, HassArea>;
  floors?: Record<string, HassFloor>;
  locale?: { language?: string };
  language?: string;
  themes?: { darkMode?: boolean };
  /** The services of the instance, by domain. */
  services?: Record<string, Record<string, unknown>>;
  config?: { unit_system?: { temperature?: string }; currency?: string };
  /** Makes a path of the instance (a cover, for example) a full address. */
  hassUrl?: (path?: string) => string;
  formatEntityState?: (stateObj: HassEntityState, state?: string) => string;
  formatEntityAttributeValue?: (stateObj: HassEntityState, attribute: string, value?: unknown) => string;
  connection?: {
    subscribeMessage: <T>(callback: (message: T) => void, message: Record<string, unknown>) => Promise<() => void>;
  };
  /** A request to an address of the instance, as the logged-in user. */
  fetchWithAuth?: (path: string, init?: RequestInit) => Promise<Response>;
  callWS?: <T>(message: Record<string, unknown>) => Promise<T>;
  callService?: (
    domain: string,
    service: string,
    data?: Record<string, unknown>,
    target?: Record<string, unknown>,
    /** Home Assistant shows an error itself (default). */
    notifyOnError?: boolean,
    /** For an action with an answer: `{ response }`. */
    returnResponse?: boolean,
  ) => Promise<unknown>;
}

export interface LovelaceCardConfig {
  type: string;
  [key: string]: unknown;
}
