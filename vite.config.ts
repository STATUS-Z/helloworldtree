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
    // `es2019` rather than `es2022`: the newer target emits class fields,
    // top-level await, and `??=` that older engines cannot parse, and this page
    // must render on any browser a reader arrives with. The cost is a few
    // kilobytes of downlevel helpers; the benefit is that a 2020 browser does
    // not show a blank canvas.
    target: "es2019",
    assetsInlineLimit: 2048,
    chunkSizeWarningLimit: 2600,
  },
  server: { port: 5180, open: false },
  optimizeDeps: { include: ["@babylonjs/core"] },
};

export default defineConfig(config);
