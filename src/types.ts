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
}

export interface HomeAssistant {
  states: Record<string, HassEntityState>;
  entities: Record<string, HassEntityRegistryEntry>;
  devices: Record<string, HassDevice>;
  locale?: { language?: string };
  language?: string;
  formatEntityState?: (stateObj: HassEntityState, state?: string) => string;
}

export interface LovelaceCardConfig {
  type: string;
  [key: string]: unknown;
}
