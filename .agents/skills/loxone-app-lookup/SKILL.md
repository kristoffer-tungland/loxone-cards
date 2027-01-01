---
name: loxone-app-lookup
description: Look up how the Loxone app talks to the Miniserver, in the JavaScript of the Miniserver's web interface. Use when a card or a PyLoxone issue needs to know which command a control sends, how a state is read, allowed values, or when the app shows something, and Loxone's documentation does not say.
---

# Look up how the Loxone app does it

The Miniserver's web interface is the Loxone app in JavaScript. Its files need no login. Downloading them sends nothing to the house.

## Limits

- **Look things up only.** The code belongs to Loxone. Never commit it, and never paste it in an issue, a pull request, a comment or a document. Tell in your own words what the app does; names of commands and states, and the values they take, are fine.
- **Keep the files in the temporary folder** the script uses, and delete them when you are done.
- **The address of the Miniserver is private.** Ask the person, or take it from the configuration of a Home Assistant they have given you access to. Do not print it or write it in the repository.
- **Read only.** Do not log in, and do not try a command you find on a real Miniserver unless the person asks for that very command.
- **The cards do not send what you find.** It tells what to ask PyLoxone for, see "Who does what" in `AGENTS.md`.

## Steps

1. **Read the documentation first:** the Structure File and "Communicating with the Miniserver" at https://www.loxone.com/enen/kb/api/. Note the control's type, states and commands: these names are not changed when the code is minified, so they are what to search for.

2. **Download the files** on a computer in the same network as the Miniserver. A cloud container usually cannot reach it. Node 18 or newer is enough, with nothing to install:

   ```bash
   cd .agents/skills/loxone-app-lookup
   node scripts/loxone-web.mjs fetch <address>   # or set LOXONE_MINISERVER
   ```

3. **Search.** The files have very long lines, so a plain `grep` prints far too much. This shows a piece around each hit, and the number of hits per file:

   ```bash
   node scripts/loxone-web.mjs find "sequenceColorIdx"
   node scripts/loxone-web.mjs find "ALARM_CLOCK:\{" --in scripts5 --around 600
   ```

   The search is a regular expression and case sensitive. `--around` is characters on each side, `--max` the number of hits shown.

4. **Follow it from the name to the use:** the state or command name, then the constant it is given, then where that constant is used.

   | Question | Where to look (firmware 17.3) |
   |---|---|
   | The format of a command | `scripts/scripts5.js`, a list per control type, such as `JALOUSIE:{` |
   | How a state is read | `scripts/AppHub.js`, `StateContainer` |
   | When the app sends it, and what a screen shows | `shared-app.js` |

   The files can change with the firmware. If one is missing, search all files for the name.

5. **Look for what surrounds the command,** which is often worth more than its name: the allowed range and steps, the firmware it needs, what must be there before the app shows it, and how a value is interpreted.

6. **Compare** with the structure file of the control, with what PyLoxone already passes on, and with the person's own Loxone app, if they can send a screenshot.

7. **Delete the files:** `node scripts/loxone-web.mjs clean`.

## Report

- What the app does, in your own words, and the name of the command or state.
- The version of the app or firmware you read it in.
- "Read in the web interface, not tried", until it has been tried on a Miniserver.
- When you did not find something: which files and words you searched, as it may be there under another name.
