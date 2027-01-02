---
name: loxone-app-lookup
description: Look up how the Loxone app does it, in the files of the Miniserver's web interface, such as commands, states, screens, texts in every language, colours, sizes and icons. Use when building or changing a card, also for a Loxone block the person does not have, or writing a PyLoxone issue, and Loxone's documentation does not say.
---

# Look up how the Loxone app does it

The Miniserver's web interface is the Loxone app in JavaScript. It has the screens, texts and looks of **every** block type, also those that are not in the house. The files need no login, and downloading them sends nothing to the house.

## Limits

- **Look things up only.** The files belong to Loxone. Never commit them, and never paste code from them in an issue, a pull request, a comment or a document. Say in your own words what the app does. Names of commands and states, allowed values, single terms, colours and sizes are fine.
- **Texts:** use them to get Loxone's own term for a thing in each language. Do not copy the files or longer texts.
- **Icons:** look at them, but do not put them in the repository. Use Home Assistant's icons or draw our own.
- **Keep the files in the temporary folder** the script uses, and delete them when you are done.
- **The address of the Miniserver is private.** Ask the person, or take it from the configuration of a Home Assistant they have given you access to. Do not print it or write it in the repository.
- **Read only.** Do not log in, and do not try a command you find on a real Miniserver unless the person asks for that very command.
- **The cards do not send what you find.** It tells what to ask PyLoxone for, see "Who does what" in `AGENTS.md`.

## Get the files

Read Loxone's documentation first: the Structure File and "Communicating with the Miniserver" at https://www.loxone.com/enen/kb/api/. Names of types, states and commands are not changed when the code is minified, so they are what to search for.

Run this on a computer in the same network as the Miniserver. A cloud container usually cannot reach it. Node 18 or newer is enough.

```bash
cd .agents/skills/loxone-app-lookup
node scripts/loxone-web.mjs fetch <address>   # or set LOXONE_MINISERVER; about 47 MB, some seconds
node scripts/loxone-web.mjs find "APP_VERSION=" --in globals --around 60   # the version, for your report
```

## Search

```bash
node scripts/loxone-web.mjs find "ALARM_CLOCK:\{" --in scripts5 --around 600
node scripts/loxone-web.mjs text "controls\.sauna"     # by key
node scripts/loxone-web.mjs text "turn on sauna"       # by words, in any of the languages
node scripts/loxone-web.mjs icon sauna-heat-stone      # saves one icon and prints where
```

`find` takes a regular expression, is case sensitive, and shows `--around` characters on each side of a hit, `--max` hits at most, and the number of hits per file. Do not use `grep`, or patterns such as `.{0,300}`: the lines are megabytes long, so they take minutes and print far too much.

## From a block type to a card

This works from nothing but the type's name in the structure file, here `Sauna`. The names are those of app version 17.3.4. It was also tried with `Irrigation` and `PoolController`.

1. **The type:** `"Sauna"` in `shared-app.js`. A list there ties the type to the app's constant, `SAUNA`. The names below come from the constant, not from the type: `PoolController` is `POOL`, and its classes are `PoolControl…`. If you do not find them, search for `\bPool[A-Z]\w+`.
2. **Commands:** `SAUNA:\{` in `scripts/scripts5.js`.
3. **States:** `SaunaControlStateContainer,\[\{` in `scripts/AppHub.js`.
   - `prepareStates`: the states and how they are interpreted
   - `getStateText`, `getStateTextShort`, `getStateColor`, `getStateIconSmall`: the status, its colour and its icon. The order of the conditions is their priority, which is what a tile or row needs.
4. **Screens**, in `shared-app.js`:
   - `SaunaControl,\[`: which screens there are
   - `SaunaControlContent`: the large part at the top
   - `SaunaControlStatesSrc`: the rows with values, and when each is shown
   - `SaunaControlCommandSrc,\[`: the buttons, when they are shown, and what they send
   - other names that start with `Sauna`, such as `SaunaModes`: choices, limits, settings and service
5. **Texts:** take the keys from `_("…")` in the screens and the states, and look them up with `text`. Do not guess where they are: those of the sauna start with `controls.sauna`, but most of those of the pool with `pool.control`. When a key has others below it, the app uses the one with the same name as its last part. `__name__` in a text is a value.
6. **Look:** `useThemedStyles`, in the screen or just before it, names its colours and sizes. They are defined in `scripts/globals.js`: `modernDark`, `modernLight`, `fixedColors`, `spacings`, `borderRadius`. There are no style sheets; `scripts/appStyles.js` has the old styles as text.
7. **Icons:** `AuroraIconKey.` in the screens and in the states, where the icon can depend on the state. `AuroraIconKey.SaunaHeatStone` is the icon `sauna-heat-stone`.

Searching the scripts for words in German or Norwegian leads nowhere: the scripts only have keys. When a name is not found, search all files without `--in`, as files and names can change with the firmware.

**Look for what surrounds a command.** It is often worth more than its name: the allowed range and steps, the firmware it needs, what must be there before the app shows it, and how a value is interpreted.

## How the app's texts work

Read in 17.3.4:

- **One file per language**, `resources/translations/js/<code>.json`, about 5000 texts each. The app uses the library i18next, set up in `scripts/vendor.js` and `scripts/AppHub.js` (`fallbackLng`).
- **The language is that of the phone or browser,** not of the Miniserver. A missing text is taken from the language without its region, then `en`, then `dev`. If none has it, the key itself is shown.
- **Languages:** bg, ca, cs, de, el, en, es, fr, hr, hu, it, nb, nl, pl, pt, ro, ru, sk, th, tr, uk, vi and zh-CN. `en-GB` has wording of its own; `en-US`, `nb-NO`, `pl-PL`, `tr-TR` and `vi-VN` are the same as without the region. **Not there:** sv, da, fi, no, nn, pt-BR and zh-TW.
- **A text can be in English in any language,** also where it should have been translated. Compare it with `en` before you take it for the term. In Norwegian (`nb`) this is common for access, connection, users and light.
- **Where:** most texts of blocks are under `controls`, names of block types under `search`.
- **Plural:** a key that ends in `_plural`, beside the one for a single thing.
- **Not in the files:** names of rooms, blocks, moods and operating modes, and what the Miniserver writes itself, such as `infoText` and the events of the activity log. The app shows them as they are, so the cards do too, whatever the language. One line can therefore mix two languages.

## A new language

The cards have their own texts, one file per language in `src/translations`. The app's texts are for finding the word a Loxone user knows, not for copying.

1. Fetch the language beside the others, if it is in the list above: `LOXONE_LANGUAGES=nl,fr node scripts/loxone-web.mjs fetch`. Do not guess at codes: after one file that does not exist, the Miniserver refuses everything for about a minute. For a language that the app lacks, such as Swedish or Danish, there are no terms to look up. Translate from English, with the Norwegian and German texts beside it, and have someone who uses Loxone in that country read it.
2. For each Loxone term in `src/translations/en.ts` (modes, states, buttons, names of blocks), look up the English word with `text`, and take the term that the app uses for the same thing. Check the key, as one English word can have several translations.
3. Translate the rest yourself with the same terms. Keep the texts short, as in the other languages: they stand on small buttons.
4. Add the file and the language in `src/localize.ts`, with its formats for numbers and dates. The type check and `test/language.test.ts` tell what is missing. Update the languages named in the README, `AGENTS.md` and `docs/DESIGN.md`.
5. Look at the cards in the demo with `?lang=<code>`, also at phone size, for texts that are cut off.
6. Ask for someone who speaks the language to read the texts.

## For a block the person does not have

- The structure file and statistics need a login, and have only the house's own blocks. Take the shape of the block from Loxone's Structure File document, and make up the values.
- Put a made-up block in the demo house (`demo/house.ts`) and in the tests, shaped as PyLoxone would give it.
- Find out what PyLoxone has for the type before you build ([implemented control types](https://github.com/JoDehli/PyLoxone/blob/master/site-docs/developer/implemented-control-types.md)). If it lacks the type, an issue comes first.
- Say in the README and the pull request that the card has not been tried on a real block, and ask for someone who has it.

## Check and report

- Compare with what PyLoxone already passes on, and with the person's own Loxone app, if they have the block and can send a screenshot.
- Say what the app does in your own words, with the version you read it in, and "read in the web interface, not tried" until someone has tried it.
- When you did not find something, say which files and words you searched, as it may be there under another name.
- Delete the files: `node scripts/loxone-web.mjs clean`.
