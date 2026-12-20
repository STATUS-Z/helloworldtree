/**
 * The SLEIGH panel.
 *
 * Two states:
 *   - a measured decode, showing the instruction and its p-code
 *   - a refusal row, showing `no SLEIGH decoder present`
 *
 * The demo bundle carries a refusal row plus a *demo* decoded card, so a viewer
 * sees the target shape without mistaking it for a measurement.
 */

export interface SemRow {
  claim: string;
  value: number | null;
  evidence: string;
  reason: string | null;
}

export interface DecodedCard {
  bytes: string;
  mnemonic: string;
  operands: string[];
  pcode: string[];
}

/** Render the panel. */
export function renderSleighPanel(
  rows: SemRow[],
  demoCard?: DecodedCard,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "sleigh-panel";

  const title = document.createElement("h3");
  title.textContent = "SLEIGH";
  wrap.append(title);

  const decode = rows.find((r) => r.claim.endsWith("sem.decode"));
  if (decode) {
    const row = document.createElement("div");
    row.className = decode.value !== null ? "sleigh__row sleigh__row--measured" : "sleigh__row sleigh__row--refusal";
    row.dataset.evidence = decode.evidence;

    const claim = document.createElement("span");
    claim.textContent = decode.claim;

    const value = document.createElement("span");
    value.textContent = decode.value !== null ? `${decode.value} ops` : decode.reason ?? "—";

    row.append(claim, value);
    wrap.append(row);
  }

  if (demoCard) {
    const card = document.createElement("div");
    card.className = "sleigh__card sleigh__card--demo";

    const mark = document.createElement("span");
    mark.className = "sleigh__demo-mark";
    mark.textContent = "demo";

    const bytes = document.createElement("code");
    bytes.textContent = demoCard.bytes;

    const mnemonic = document.createElement("code");
    mnemonic.textContent = `${demoCard.mnemonic} ${demoCard.operands.join(", ")}`;

    const pcode = document.createElement("div");
    pcode.className = "sleigh__pcode";
    pcode.textContent = demoCard.pcode.join(" → ");

    card.append(mark, bytes, mnemonic, pcode);
    wrap.append(card);
  }

  return wrap;
}
