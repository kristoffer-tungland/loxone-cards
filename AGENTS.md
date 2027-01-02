# AGENTS.md

Rules for AI agents and contributors in this repository.

PyLoxone Cards (called Loxone Cards until 0.19.0) are Home Assistant dashboard cards that look like the Loxone app and work on the entities of [PyLoxone](https://github.com/JoDehli/PyLoxone). Read [docs/DESIGN.md](docs/DESIGN.md) before you add or change a card.

## Who does what

Agreed with JoDehli, who maintains PyLoxone, in [discussion #645](https://github.com/JoDehli/PyLoxone/discussions/645):

- **This repository has the user interface.** It is to replace [PyLoxone-Ui](https://github.com/JoDehli/PyLoxone-Ui) step by step, as the [release notes of PyLoxone 0.18.0](https://github.com/JoDehli/PyLoxone/releases/tag/0.18.0) tell its users.
- **The cards belong to PyLoxone and need it.** They are not an official Loxone product: do not write or design anything that suggests so.
- **PyLoxone has the connection to Loxone**, and JoDehli alone decides what goes into it.
- **Register it here.** What a card lacks gets an issue in this repository, linked from the overview in [#61](https://github.com/kristoffer-tungland/pyloxone-cards/issues/61). Update the overview when a pull request is merged or released.
- **No new issues at PyLoxone for now.** JoDehli has asked us to wait (1 January 2027). Add what the cards need from PyLoxone to [#70](https://github.com/kristoffer-tungland/pyloxone-cards/issues/70) instead, until the person you work for says otherwise. Issues and pull requests that are already open there go on.
- **Issue before pull request.** When new issues are welcome again: say there what the card needs and why, and do not start on a pull request before JoDehli has answered how it fits in.

Issues, comments and pull requests in other people's repositories are public: show the text to the person you work for, and post it only after their yes.

## Rules for the cards

1. **No raw websocket commands.** Never add a use of `loxone.event_websocket_command` or `loxone.event_secured_websocket_command`. Use the actions of Home Assistant (`cover.stop_cover`) or PyLoxone (`loxone.select_mood`). If there is no action, register the need as above and leave that part out until there is one.
2. **Hide what the installed PyLoxone cannot do.** Check `hass.services.loxone?.<action>` and the attribute, and hide only the part that needs it. Never fall back to a raw command.
3. **One entity per Loxone control.** Read the main entity's attributes first. Do not ask PyLoxone for an extra entity when an attribute (a value) or an action (a function) will do. A value that needs its own history can be an exception, for JoDehli to decide.
4. **Data from the Miniserver, through PyLoxone, where it is available.** Do not calculate or make the user configure what PyLoxone can give, such as the energy flow from `loxone.get_energy_flow`. Other entities may still be chosen in the options.
5. **Every text in English, Norwegian, German, Czech, Swedish and Danish**, in `src/translations`, with the keys in the same order in every file. Take German and Czech from PyLoxone-Ui ([de](https://github.com/JoDehli/PyLoxone-Ui/blob/main/src/translations/de.json), [cs](https://github.com/JoDehli/PyLoxone-Ui/blob/main/src/translations/cs.json)) where it has the text, and else use its terms, which are those of the Loxone app. German, Swedish and Danish say "du", Czech "vy". Swedish and Danish have no texts from Loxone: use the words that are already in `sv.ts` and `da.ts`. Code, comments, docs and commits are in English. More languages: see below.
6. **Existing dashboards keep working.** Card types (`custom:loxone-…-card`) and options keep their names; new options are optional.
7. **No private data** in code, tests, demo, screenshots or issues: no real `LoxAPP3.json`, addresses, serial numbers, tokens or names from a home.
8. **A real house may be connected.** Do not send commands to a Miniserver unless the person asked for that very action.

## Where the code does not follow the rules yet

Do not copy these or build on them. Remove a line when it is fixed.

| Where | Now | Wanted |
|---|---|---|
| `src/schedule/model.ts`, `modesCall` | Sends raw `modeslist/…` for the operating modes of the schedule block | An action in PyLoxone ([#68](https://github.com/kristoffer-tungland/pyloxone-cards/issues/68)) |
| `src/light-controller/circuits.ts`, `lightCircuits` | Uses the light entity of a circuit where there is one, and the `circuits` attribute for the rest | Only the `circuits` attribute of the light controller, with `loxone.set_circuit` |

## Before the cards replace PyLoxone-Ui

Remove a line when it is released here.

**German** is very important to JoDehli, as many PyLoxone users speak it ([#8](https://github.com/kristoffer-tungland/pyloxone-cards/issues/8)). The texts are here, but he has offered to check them, and that remains.

**Features** that only PyLoxone-Ui has must not be lost. None are known to be missing; read how PyLoxone-Ui does it when one turns up. Its code may be used, but it is Apache-2.0 and this repository is MIT: when you copy or adapt code, keep its copyright and licence notices, include the Apache-2.0 text, and say in the file where it came from and that it was changed.

## How Loxone does it

Do not guess how a control works. Read the [structure file and command documentation](https://www.loxone.com/enen/kb/api/) first. When it does not say, look it up in the files of the Miniserver's web interface, as described in the skill [loxone-app-lookup](.agents/skills/loxone-app-lookup/SKILL.md). They have the commands, states, screens, texts and looks of every block type, so a card can also be built for a block that the person does not have.

Those files belong to Loxone. **Only look things up in them:** never copy them, commit them or paste code from them in an issue. A command found there tells what to ask PyLoxone for; the cards still do not send it themselves.

## More languages

Any language can be added. Do it when someone asks for it or can proofread it, as every new text must then be written in that language too. Swedish and Danish still wait for a reader who speaks them ([#8](https://github.com/kristoffer-tungland/pyloxone-cards/issues/8)).

- Translate the texts in `src/translations/en.ts` yourself, and look up Loxone's own terms in that language with the skill [loxone-app-lookup](.agents/skills/loxone-app-lookup/SKILL.md), section "A new language". The app has 23 languages, but not Swedish, Danish or Finnish: there, a reader who knows Loxone matters all the more. Many texts are our own, such as those of the editors, and are not in the app.
- Never copy Loxone's language files into the repository, and do not fetch them from the Miniserver in the cards.
- Say in the pull request that the texts have not been read by someone who speaks the language, until someone has.

## Skills

Instructions for one kind of task are in `.agents/skills/<name>/SKILL.md`, for every AI tool. Claude Code looks in `.claude/skills`, where each skill has a short file that points to the real one. Keep the `name` and `description` the same in both, and change the rest only in `.agents/skills`.

## Working on PyLoxone itself

Follow its own [CONTRIBUTING.md](https://github.com/JoDehli/PyLoxone/blob/master/CONTRIBUTING.md), [AGENTS.md](https://github.com/JoDehli/PyLoxone/blob/master/AGENTS.md) and [#641](https://github.com/JoDehli/PyLoxone/issues/641), read fresh from `master`, since a fork may be old. In short: one topic per pull request, existing unique IDs never change, tests and docs in the same change, and say what was tested on a real Miniserver and what was not. Audio belongs in a separate integration.

Which actions and attributes exist: [services.yaml](https://github.com/JoDehli/PyLoxone/blob/master/custom_components/loxone/services.yaml) and [implemented control types](https://github.com/JoDehli/PyLoxone/blob/master/site-docs/developer/implemented-control-types.md). `master` can be ahead of the latest release, so write in the README which version a feature needs. PyLoxone 0.18.0 (31 December 2026) added the schedule block, the presence actions, the energy flow monitor, the smoke alarm's level and causes, and the alarm clock.

## Commands

```bash
npm ci
npm run check   # typecheck, tests, build and demo build; must pass before a pull request
npm run demo    # the demo page, with a simulated house
```
