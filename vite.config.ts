/// <reference types="vitest/config" />
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

const banner = `/*! PyLoxone Cards ${version}, MIT. The German and Czech texts, and parts of the HVAC, energy flow and light color code, build on PyLoxone-Ui by JoDehli and contributors, Apache-2.0, changed.
 * Licences: https://github.com/kristoffer-tungland/pyloxone-cards (LICENSE, LICENSES/Apache-2.0.txt) */`;

// One self-contained ES module, as Home Assistant loads dashboard resources.
export default defineConfig({
  define: {
    __VERSION__: JSON.stringify(version),
  },
  build: {
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: () => "pyloxone-cards.js",
    },
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    sourcemap: false,
    rolldownOptions: { output: { postBanner: banner } },
  },
  test: {
    environment: "node",
  },
});
