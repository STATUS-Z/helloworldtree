/**
 * The NPC memory panel.
 *
 * Shows each adapter's content-hash set, precedence, and warm/cold state, plus
 * the tombstones for retired adapters. A retired adapter is shown as retired,
 * not omitted — an omission would hide the fact that it once ran.
 */

export interface NpcRecord {
  id: string;
  mu: string[];
  pi: number;
  omega: "warm" | "cold";
  tau: number;
}

export interface NpcSet {
  npcs: NpcRecord[];
  retired: string[];
}

/** Render the panel. */
export function renderNpcPanel(set: NpcSet): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "npc-panel";

  const title = document.createElement("h3");
  title.textContent = "NPC memory";
  wrap.append(title);

  for (const n of set.npcs) {
    const row = document.createElement("div");
    row.className = `npc npc--${n.omega}`;
    row.dataset.omega = n.omega;

    const id = document.createElement("span");
    id.className = "npc__id";
    id.textContent = n.id;

    const state = document.createElement("span");
    state.className = "npc__omega";
    state.textContent = n.omega;

    const mem = document.createElement("span");
    mem.className = "npc__mu";
    mem.textContent = `${n.mu.length} hash${n.mu.length === 1 ? "" : "es"}`;

    const pi = document.createElement("span");
    pi.className = "npc__pi";
    pi.textContent = `π ${n.pi}`;

    row.append(id, state, mem, pi);
    wrap.append(row);
  }

  if (set.retired.length > 0) {
    const retiredTitle = document.createElement("h4");
    retiredTitle.textContent = "retired";
    wrap.append(retiredTitle);

    for (const id of set.retired) {
      const row = document.createElement("div");
      row.className = "npc npc--retired";
      row.dataset.omega = "retired";
      row.textContent = id;
      wrap.append(row);
    }
  }

  return wrap;
}
