import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as mdi from "@mdi/js";
import { defineConfig, type Plugin } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const repo = fileURLToPath(new URL("..", import.meta.url));
const { version } = JSON.parse(readFileSync(`${repo}/package.json`, "utf8"));

/** Bundles only the icons whose names appear in the sources. */
function usedIcons(): Plugin {
  const id = "virtual:icons";
  const all = mdi as unknown as Record<string, string>;
  return {
    name: "used-icons",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(source) {
      if (source !== `\0${id}`) return undefined;
      const names = new Set<string>();
      for (const dir of ["src", "demo"]) {
        for (const file of readdirSync(`${repo}/${dir}`, { recursive: true, encoding: "utf8" })) {
          if (!file.endsWith(".ts")) continue;
          for (const [, name] of readFileSync(`${repo}/${dir}/${file}`, "utf8").matchAll(/mdi:([a-z0-9-]+)/g)) names.add(name);
        }
      }
      const paths: Record<string, string> = {};
      for (const name of names) {
        const key = `mdi${name.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("")}`;
        if (all[key]) paths[name] = all[key];
      }
      return `export default ${JSON.stringify(paths)}`;
    },
  };
}

// The demo site: static files with relative links, so it works in any folder.
export default defineConfig({
  root,
  base: "./",
  define: { __VERSION__: JSON.stringify(version) },
  plugins: [usedIcons()],
  build: { outDir: `${repo}/site`, emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 4000 },
});
