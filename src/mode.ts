/**
 * The hostname mode switch.
 *
 * localhost tries the live `hwt dev` server on 127.0.0.1:2024 and falls back to
 * the committed demo bundle. Every other host loads the demo bundle directly.
 * The Pages build never calls the loopback service, and the banner is persistent
 * whenever the demo bundle is showing.
 */

export const DEMO_BANNER =
  "Design preview — measurements shown are examples; refusals are real.";

/** The ports a local `hwt dev` may be on, in probe order.
 *
 * One list, used by both discovery and the bundle fetch. There were two before:
 * `LOOPBACK` hardcoded port 2024 for the fetch and `SERVICE_PORTS` drove only
 * the `data-service` label, so changing the probe list could not break live mode
 * and a check that mutated it still passed. One list means one thing to get
 * wrong, and the live-mode check catches it.
 *
 * Must include `DEFAULT_PORT` from `hwt_cli/cli.py`; the manifest pins both.
 */
export const SERVICE_PORTS = [2024, 8930, 8931, 8932, 8933] as const;

/** The first address to try for a live bundle. */
export const LOOPBACK = `http://127.0.0.1:${SERVICE_PORTS[0]}`;

/**
 * The demo bundle's URL.
 *
 * `./assets/...` is wrong under Vite: the built page is served from
 * `/helloworldtree/`, so a bare relative path resolves against whatever
 * directory the reader happens to be in. `import.meta.env.BASE_URL` is Vite's
 * own answer — `/helloworldtree/` in production, `/` in dev — so the fetch lands
 * in both.
 *
 * The fallback to `./assets/` covers a page served without Vite's base (a raw
 * `docs/` checkout at the server root), which is exactly the case a local
 * reviewer hits.
 */
export function demoPath(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  return `${base.replace(/\/$/, "")}/assets/demo-bundle.json`;
}

export const DEMO_PATH = "./assets/demo-bundle.json";

export type Mode = "live" | "demo";

export interface LoadedBundle {
  mode: Mode;
  bundle: Record<string, unknown>;
  banner: string | null;
}

/** True only for loopback hostnames. */
export function isLocalhost(host: string = location.hostname): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

async function fetchJSON(url: string, timeoutMs = 1200): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Load the bundle for the current host.
 *
 * The live attempt is bounded so a missing server cannot hang the page. A
 * failure is not an error the viewer sees — it is the documented fallback.
 */
export async function loadBundle(host: string = location.hostname): Promise<LoadedBundle> {
  if (isLocalhost(host)) {
    try {
      // `/bundle`, not `/graph`. `/graph` flattens the graph quarter into
      // `nodes`/`edges` and drops the rest, so the panels received four keys and
      // rendered nothing — live mode looked like it had never connected.
      const bundle = (await fetchJSON(`${LOOPBACK}/bundle`, 5000)) as Record<string, unknown>;
      return { mode: "live", bundle, banner: null };
    } catch {
      // Fall through to the demo bundle.
    }
  }

  // Try the base-resolved path first, then the plain relative one. The second
  // covers a raw docs/ checkout served at the server root, where Vite's base
  // does not apply.
  let bundle: Record<string, unknown>;
  try {
    bundle = (await fetchJSON(demoPath(), 5000)) as Record<string, unknown>;
  } catch {
    bundle = (await fetchJSON(DEMO_PATH, 5000)) as Record<string, unknown>;
  }
  return { mode: "demo", bundle, banner: DEMO_BANNER };
}

/** Render the persistent banner. It is not dismissible. */
export function renderBanner(banner: string | null): HTMLElement | null {
  if (!banner) return null;
  const el = document.createElement("div");
  el.className = "banner banner--demo";
  el.setAttribute("role", "status");
  el.textContent = banner;
  return el;
}
