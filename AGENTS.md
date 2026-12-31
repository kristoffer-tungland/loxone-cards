# AGENTS.md

Rules for AI agents and contributors in this repository.

Loxone Cards are Home Assistant dashboard cards that look like the Loxone app and work on the entities of [PyLoxone](https://github.com/JoDehli/PyLoxone). Read [docs/DESIGN.md](docs/DESIGN.md) before you add or change a card.

## Who does what

Agreed with JoDehli, who maintains PyLoxone, in [discussion #645](https://github.com/JoDehli/PyLoxone/discussions/645):

- **This repository has the user interface.** It is to take over from [PyLoxone-Ui](https://github.com/JoDehli/PyLoxone-Ui).
- **PyLoxone has the connection to Loxone**, and JoDehli alone decides what goes into it.
- **Issue first.** When a card needs something PyLoxone lacks, draft an issue for PyLoxone that says what the card needs and why. Do not start on a pull request there before JoDehli has answered how it fits in.

Issues, comments and pull requests in other people's repositories are public: show the text to the person you work for, and post it only after their yes.

## Rules for the cards

1. **No raw websocket commands.** Never add a use of `loxone.event_websocket_command` or `loxone.event_secured_websocket_command`. Use the actions of Home Assistant (`cover.stop_cover`) or PyLoxone (`loxone.select_mood`). If there is no action, open an issue as above and leave that part out until there is one.
2. **Hide what the installed PyLoxone cannot do.** Check `hass.services.loxone?.<action>` and the attribute, and hide only the part that needs it. Never fall back to a raw command.
3. **One entity per Loxone control.** Read the main entity's attributes first. Do not ask PyLoxone for an extra entity when an attribute (a value) or an action (a function) will do. A value that needs its own history can be an exception, for JoDehli to decide.
4. **Data from the Miniserver, through PyLoxone, where it is available.** Do not calculate or make the user configure what PyLoxone can give, such as the energy flow from `loxone.get_energy_flow`. Other entities may still be chosen in the options.
5. **Every text in English and Norwegian** (`src/localize.ts`). Code, comments, docs and commits are in English.
6. **Existing dashboards keep working.** Card types (`custom:loxone-…-card`) and options keep their names; new options are optional.
7. **No private data** in code, tests, demo, screenshots or issues: no real `LoxAPP3.json`, addresses, serial numbers, tokens or names from a home.
8. **A real house may be connected.** Do not send commands to a Miniserver unless the person asked for that very action.

## Where the code does not follow the rules yet

Do not copy these or build on them. Remove a line when it is fixed.

| Where | Now | Wanted |
|---|---|---|
| `src/schedule/model.ts`, `modesCall` | Sends raw `modeslist/…` for the operating modes of the schedule block | An action in PyLoxone, issue first |
| `src/presence/model.ts`, `hold` | Falls back to raw `presence/…` and `deactivate/…` | Only `loxone.activate_presence` and `loxone.deactivate_presence` |
| `src/energy-flow` | Power sensors chosen in the options | Loxone's Energy Flow Monitor: its `sensor` and `loxone.get_energy_flow`; own sensors stay possible |
| `src/light-controller/model.ts`, `findCircuits` | Finds the circuits as separate light entities | The `circuits` attribute of the light controller, with `loxone.set_circuit` |

## Features to bring over from PyLoxone-Ui

JoDehli asked that these are not lost. Remove a line when it is released here.

- HVAC controller (`ClimateController`, `ClimateControllerUS`)
- Central light (`CentralLightController`): compare with the light overview, and add what it lacks
- The note of a control (`loxone.get_control_notes`)
- Daylight and colour sequences (`loxone.start_daylight`, `loxone.set_daylight_config`, `loxone.set_color_sequence`)
- Partial opening of gates (`loxone.gate_partially_open`)

Read how PyLoxone-Ui does it first. Its code may be used, but it is Apache-2.0 and this repository is MIT: when you copy or adapt code, keep its copyright and licence notices, include the Apache-2.0 text, and say in the file where it came from and that it was changed.

## Working on PyLoxone itself

Follow its own [CONTRIBUTING.md](https://github.com/JoDehli/PyLoxone/blob/master/CONTRIBUTING.md), [AGENTS.md](https://github.com/JoDehli/PyLoxone/blob/master/AGENTS.md) and [#641](https://github.com/JoDehli/PyLoxone/issues/641), read fresh from `master`, since a fork may be old. In short: one topic per pull request, existing unique IDs never change, tests and docs in the same change, and say what was tested on a real Miniserver and what was not. Audio belongs in a separate integration.

Which actions and attributes exist: [services.yaml](https://github.com/JoDehli/PyLoxone/blob/master/custom_components/loxone/services.yaml) and [implemented control types](https://github.com/JoDehli/PyLoxone/blob/master/site-docs/developer/implemented-control-types.md). `master` can be ahead of the latest release, so write in the README which version a feature needs.

## Commands

```bash
npm ci
npm run check   # typecheck, tests, build and demo build; must pass before a pull request
npm run demo    # the demo page, with a simulated house
```
