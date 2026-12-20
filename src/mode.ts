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

export const LOOPBACK = "http://127.0.0.1:2024";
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
      const bundle = (await fetchJSON(`${LOOPBACK}/graph`)) as Record<string, unknown>;
      return { mode: "live", bundle, banner: null };
    } catch {
      // Fall through to the demo bundle.
    }
  }

  const bundle = (await fetchJSON(DEMO_PATH, 5000)) as Record<string, unknown>;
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
