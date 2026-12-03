/** The form fields for scenes as moods, shared by the light cards. */

import { localize } from "../localize";
import type { HomeAssistant } from "../types";
import type { MoodSource, SceneConfig } from "./scenes";

export function sceneSchema(hass: HomeAssistant | undefined, source: MoodSource | undefined) {
  return [
    {
      name: "mood_source",
      selector: {
        select: {
          mode: "dropdown",
          options: [
            { value: "effects", label: localize(hass, "editor_mood_effects") },
            { value: "scenes", label: localize(hass, "editor_mood_scenes") },
          ],
        },
      },
    },
    ...(source === "scenes"
      ? [{ name: "scenes", selector: { entity: { multiple: true, reorder: true, filter: [{ domain: "scene" }] } } }]
      : []),
  ];
}

/** Leave out what says nothing. */
export function dropScenes(config: SceneConfig): void {
  if (config.mood_source !== "scenes") delete config.mood_source;
  if (!config.scenes?.length) delete config.scenes;
}
