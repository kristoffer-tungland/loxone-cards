#!/usr/bin/env node
// Downloads the JavaScript and the texts of the Miniserver's web interface to a
// temporary folder, and searches them. Only plain GET requests for files:
// nothing is logged in to and nothing is sent to the house. Needs Node 18+.
//
//   node loxone-web.mjs fetch [address]        address, or LOXONE_MINISERVER
//   node loxone-web.mjs find <regex> [--in name] [--around n] [--max n]
//   node loxone-web.mjs text <regex> [--max n] a text by its key or its words, in every language
//   node loxone-web.mjs icon <name> [address]  one of the app's own icons
//   node loxone-web.mjs clean
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";

const DIR = join(tmpdir(), "loxone-web");
const MARK = join(DIR, ".loxone-web");
/** The languages of the cards, as the app names them, and those asked for in LOXONE_LANGUAGES ("sv,da"). */
const LANGUAGES = [...new Set(["en", "de", "cs", "nb", ...(process.env.LOXONE_LANGUAGES ?? "").split(",").map((code) => code.trim()).filter((code) => /^[\w-]+$/.test(code))])];
const TEXTS = "resources/translations/js";
const ICONS = "resources/Images/new/aurora";
const MAX_FILES = 800;
const KNOWN = ["scripts5.js", "AppHub.js", "shared-app.js", "globals.js"];

const fail = (text) => {
  console.error(text);
  process.exit(1);
};

/** Loxone's code must never end up in a repository. */
function outsideRepository(dir) {
  for (let at = resolve(dir); ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) fail(`${DIR} is inside a git repository. Set TMPDIR (TEMP on Windows) to a folder outside it.`);
    if (at === dirname(at)) return;
  }
}

async function get(url, tries = 4) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  // The Miniserver refuses everything for about a minute after a file that does
  // not exist, or too many at once. It says for how long: do not ask before.
  if (response.status === 429 && tries > 1) {
    await response.arrayBuffer();
    const seconds = Math.min(Number(response.headers.get("retry-after")) || 60, 120) + 1;
    console.error(`The Miniserver asks to wait ${seconds} s.`);
    await new Promise((done) => setTimeout(done, seconds * 1000));
    return get(url, tries - 1);
  }
  return { ok: response.ok, status: response.status, url: response.url, text: await response.text() };
}

/** The scripts in the page's tags. Most are <lazyScript>, which the app loads itself. */
const inPage = (text) => [...text.matchAll(/<\w+\b[^>]*?\b(?:src|href)\s*=\s*["']?([^"'\s>]+\.m?js)\b/gi)].map((m) => m[1]);

/** The parts that are loaded when needed: a table in the runtime, without the last ".js". */
const inRuntime = (text) => [...text.matchAll(/\b\d+:"([\w./-]+)"/g)].map((m) => `${m[1]}.js`);

async function open(address) {
  if (!address) fail("Give the address of the Miniserver, or set LOXONE_MINISERVER.");
  const page = await get(/^https?:\/\//.test(address) ? address : `http://${address}`).catch((error) => fail(`No answer: ${error.cause?.code ?? error.name}`));
  if (!page.ok) fail(`The web interface answered ${page.status}.`);
  return page;
}

async function download(address) {
  outsideRepository(tmpdir());
  const page = await open(address);
  const origin = new URL(page.url).origin;

  clean();
  mkdirSync(DIR, { recursive: true });
  writeFileSync(MARK, "");
  // Only these two lists: the scripts also name hundreds of files that do not
  // exist by themselves, and asking for them makes the Miniserver refuse.
  const queue = inPage(page.text);
  const seen = new Set();
  let files = 0;
  let bytes = 0;
  const take = async (name) => {
    const url = new URL(name, page.url);
    const file = resolve(DIR, `.${decodeURIComponent(url.pathname)}`);
    if (url.origin !== origin || seen.has(url.pathname) || !file.startsWith(DIR + sep)) return;
    seen.add(url.pathname);
    const script = await get(url).catch(() => null);
    // A missing file may be answered with the page itself.
    if (!script?.ok || /^\s*</.test(script.text)) return console.error(`Not fetched: ${url.pathname} (${script?.ok ? "not a script" : (script?.status ?? "no answer")})`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, script.text);
    files++;
    bytes += script.text.length;
    if (/runtime[^/]*\.js$/.test(url.pathname)) queue.push(...inRuntime(script.text));
  };
  // A few at a time, to be gentle with the Miniserver.
  while (queue.length && seen.size < MAX_FILES) await Promise.all(queue.splice(0, 4).map(take));
  for (const language of LANGUAGES) {
    const answer = await get(new URL(`${TEXTS}/${language}.json`, page.url)).catch(() => null);
    if (!answer?.ok || !/^\s*\{/.test(answer.text)) {
      console.error(`No texts in ${language} (${answer?.status ?? "no answer"})`);
      continue;
    }
    mkdirSync(join(DIR, TEXTS), { recursive: true });
    writeFileSync(join(DIR, TEXTS, `${language}.json`), answer.text);
  }
  if (!files) fail("The page names no scripts. Is this the address of a Miniserver?");
  const got = scripts().map((name) => name.split(/[\\/]/).pop());
  for (const name of KNOWN) if (!got.includes(name)) console.error(`Missing: ${name}, one of the files the app had in firmware 17.3. The download may be incomplete.`);
  console.log(`${files} files, ${(bytes / 1e6).toFixed(1)} MB, in ${DIR}`);
}

function scripts() {
  if (!existsSync(MARK)) fail("Nothing downloaded yet: run fetch first.");
  return readdirSync(DIR, { recursive: true }).map(String).filter((name) => /\.m?js$/.test(name)).sort();
}

function find(args) {
  const option = (name, otherwise) => {
    const at = args.indexOf(`--${name}`);
    return at < 0 ? otherwise : args.splice(at, 2)[1];
  };
  const only = option("in", "");
  const around = Number(option("around", 200));
  const max = Number(option("max", 20));
  if (!args[0]) fail("Give something to search for.");
  const pattern = new RegExp(args[0], "g");
  const counts = [];
  let shown = 0;
  for (const name of scripts().filter((file) => file.includes(only))) {
    const text = readFileSync(join(DIR, name), "utf8");
    const hits = [...text.matchAll(pattern)];
    if (hits.length) counts.push(`${String(hits.length).padStart(6)}  ${name}`);
    for (const hit of hits) {
      if (shown++ >= max) break;
      const part = text.slice(Math.max(0, hit.index - around), hit.index + hit[0].length + around);
      console.log(`--- ${name} @${hit.index}\n${part.replace(/\s+/g, " ")}\n`);
    }
  }
  console.log(counts.length ? `Hits per file:\n${counts.join("\n")}` : "No hits.");
}

/** The texts by key: { "controls.sauna.on": "..." }. */
function flatten(value, key = "", into = {}) {
  if (value && typeof value === "object") for (const [name, part] of Object.entries(value)) flatten(part, key ? `${key}.${name}` : name, into);
  else into[key] = String(value);
  return into;
}

function texts(args) {
  const at = args.indexOf("--max");
  const max = Number(at < 0 ? 40 : args.splice(at, 2)[1]);
  if (!args[0]) fail("Give a key or a word to search for.");
  scripts();
  const pattern = new RegExp(args[0], "i");
  const all = readdirSync(join(DIR, TEXTS)).map((file) => file.replace(/\.json$/, "")).map((language) => [language, flatten(JSON.parse(readFileSync(join(DIR, TEXTS, `${language}.json`), "utf8")))]);
  const keys = [...new Set(all.flatMap(([, byKey]) => Object.keys(byKey).filter((key) => pattern.test(key) || pattern.test(byKey[key]))))];
  for (const key of keys.slice(0, max)) console.log(`${key}\n${all.map(([language, byKey]) => `  ${language}  ${byKey[key] ?? "(missing)"}`).join("\n")}`);
  console.log(`${keys.length} texts${keys.length > max ? `, ${max} shown` : ""}`);
}

async function icon(name, address) {
  if (!/^[\w-]+$/.test(name ?? "")) fail("Give the name of an icon, such as sauna-heat-stone.");
  scripts();
  const page = await open(address);
  const answer = await get(new URL(`${ICONS}/${name}.svg`, page.url));
  if (!answer.ok || !answer.text.includes("<svg")) fail(`No icon ${name} (${answer.status}).`);
  mkdirSync(join(DIR, ICONS), { recursive: true });
  writeFileSync(join(DIR, ICONS, `${name}.svg`), answer.text);
  console.log(join(DIR, ICONS, `${name}.svg`));
}

function clean() {
  if (existsSync(MARK)) rmSync(DIR, { recursive: true, force: true });
  else if (existsSync(DIR)) fail(`${DIR} was not made by this script: remove it yourself.`);
}

const [command, ...rest] = process.argv.slice(2);
if (command === "fetch") await download(rest[0] ?? process.env.LOXONE_MINISERVER);
else if (command === "find") find(rest);
else if (command === "text") texts(rest);
else if (command === "icon") await icon(rest[0], rest[1] ?? process.env.LOXONE_MINISERVER);
else if (command === "clean") clean();
else fail("Use: fetch [address] | find <regex> [--in name] [--around n] [--max n] | text <regex> | icon <name> | clean");
