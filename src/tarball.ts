/**
 * A minimal tar reader for the codeload fallback.
 *
 * When `api.github.com` is rate-limited, the only unauthenticated way to read a
 * repository tree is the tarball on `codeload.github.com`. That means the page
 * has to unpack a gzipped tar in the browser. There is no library for this in
 * the bundle and adding one for a fallback path is not worth the bytes, so this
 * reads exactly the subset codeload emits: ustar entries, no long-name extension
 * beyond the 100-byte prefix field, no sparse files.
 *
 * `DecompressionStream("gzip")` does the inflation; the platform has shipped it
 * since 2020 in every engine this project targets. Where it is missing the
 * fallback refuses rather than returning a wrong tree.
 */

export interface TarEntry {
  readonly path: string;
  readonly bytes: Uint8Array;
}

/** The tar block size. Every header and every file body is padded to this. */
const BLOCK = 512;

/** Read a NUL-terminated string out of a fixed-width header field. */
function field(b: Uint8Array, offset: number, length: number): string {
  const slice = b.subarray(offset, offset + length);
  const end = slice.indexOf(0);
  const bytes = end === -1 ? slice : slice.subarray(0, end);
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

/** Parse an octal header field, tolerating the space-padded form GNU tar uses. */
function octal(b: Uint8Array, offset: number, length: number): number {
  const s = field(b, offset, length).trim();
  if (!s) return 0;
  const n = Number.parseInt(s, 8);
  return Number.isFinite(n) ? n : 0;
}

/** True when the header block is the two-zero-block end marker. */
function isZeroBlock(b: Uint8Array, at: number): boolean {
  for (let i = at; i < at + BLOCK; i++) {
    if (b[i] !== 0) return false;
  }
  return true;
}

/**
 * Inflate a gzipped tar and return its regular-file entries.
 *
 * Directories, symlinks, and pax/global headers are skipped: only regular files
 * carry source text, and a fallback that guessed at the others would be inventing
 * structure rather than reading it.
 */
export async function inflateTarGz(
  gz: Uint8Array,
  cap: { maxBytes: number },
): Promise<TarEntry[]> {
  const DS = (globalThis as { DecompressionStream?: typeof DecompressionStream })
    .DecompressionStream;
  if (!DS) {
    throw new Error("DecompressionStream unavailable — cannot read tarball");
  }

  // `Blob` accepts the typed array directly and gives the stream something with
  // a known length, which avoids the backpressure stalls a manual writer hits.
  const stream = new Blob([gz as BlobPart]).stream().pipeThrough(new DS("gzip"));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());
  if (raw.byteLength > cap.maxBytes) {
    throw new Error(`inflated ${raw.byteLength} bytes exceeds cap ${cap.maxBytes}`);
  }

  const out: TarEntry[] = [];
  let at = 0;
  let total = 0;
  while (at + BLOCK <= raw.byteLength) {
    if (isZeroBlock(raw, at)) break;

    // Every field is read at `at`, the offset of *this* header. Reading them at
    // a fixed zero parses the first entry on every iteration, which is how this
    // reader first reported a repository as six copies of `pax_global_header`.
    const name = field(raw, at, 100);
    const prefix = field(raw, at + 345, 155);
    const path = prefix ? `${prefix}/${name}` : name;
    const size = octal(raw, at + 124, 12);
    const type = String.fromCharCode(raw[at + 156] || 0x30);

    at += BLOCK;

    // A size that runs past the buffer means the archive is truncated or the
    // header lied. Stopping is honest; reading past the end would fabricate.
    if (size < 0 || at + size > raw.byteLength) break;

    // `0` and `\0` are regular files; `5` is a directory, `2` a symlink.
    // Everything else — notably `g` (pax global header) and `x` (pax extended
    // header) — carries a body that must still be skipped by its declared size,
    // or the next header lands mid-body and every following entry desyncs. That
    // is exactly how this reader first reported a repository as six copies of
    // `pax_global_header` and nothing else.
    if ((type === "0" || type === "\0") && path) {
      total += size;
      if (total > cap.maxBytes) break;
      out.push({ path, bytes: raw.subarray(at, at + size) });
    }

    // Bodies are padded to the block size.
    at += Math.ceil(size / BLOCK) * BLOCK;
  }

  return out;
}
