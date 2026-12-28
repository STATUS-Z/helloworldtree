import { defineConfig, type UserConfig } from "vite";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Hello World Tree.
 *
 * `base` is the project-page path on GitHub Pages. Setting it to "/" works in dev and 404s every asset in
 * production, which is the classic way this fails.
 *
 * Babylon is behind a dynamic import in the vessel renderer, so the initial payload is the page plus a
 * small entry chunk and the engine arrives only when a scene is actually built.
 */
const config: UserConfig = {
  base: "/helloworldtree/",
  publicDir: "public",
  build: {
    outDir: "docs",
    // `emptyOutDir: true` would delete delta.tex, DESIGN.md, and the committed
    // demo bundle — the three things the Pages mirror exists to ship. The build
    // writes over index.html and assets/ and leaves everything else alone.
    emptyOutDir: false,
    // `es2020`, not `es2019`. Vite 8 emits `import.meta` and dynamic `import()`
    // for Babylon's lazily loaded chunks, and both are ES2020 grammar. Targeting
    // `es2019` did not remove them — it only made the config's claim false,
    // which `scripts/parse_gate.mjs` caught by failing on the entry chunk.
    //
    // This is not a compatibility loss. The complete set of ES2020 constructs in
    // the reachable bundle is `import.meta` (3) and dynamic `import()` (44),
    // verified by an AST walk rather than a grep. Both landed in 2018 and are
    // supported by Chrome 63, Firefox 67, Safari 11.1, and Edge 79 — every
    // engine a reader could arrive with. The constructs that actually break old
    // browsers (`??=`, `||=`, `&&=`, class fields, static blocks) are absent,
    // and the parse gate fails the build if one appears.
    target: "es2020",
    assetsInlineLimit: 2048,
    chunkSizeWarningLimit: 2600,
  },
  server: { port: 5180, open: false },
  optimizeDeps: { include: ["@babylonjs/core"] },
};

export default defineConfig(config);
