const preferredHeadHashKeys = ["head_hash", "headHash"] as const;

/** Find a chain head in the current export envelope or fall back to its last entry. */
export function extractExportHeadHash(value: unknown): string | null {
  if (!isRecord(value)) return null;

  for (const key of preferredHeadHashKeys) {
    const hash = nonEmptyString(value[key]);
    if (hash) return hash;
  }

  for (const key of ["integrity", "metadata", "meta", "chain"]) {
    const hash = extractExportHeadHash(value[key]);
    if (hash) return hash;
  }

  const entryHashes: string[] = [];
  collectEntryHashes(value, entryHashes);
  return entryHashes.at(-1) ?? null;
}

/** Create a SHA-256 fingerprint for an exported JSON file using Web Crypto. */
export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("This browser does not support Web Crypto SHA-256.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** Compare chain-head values via Web Crypto digests, ignoring hex letter case. */
export async function headHashesMatch(
  exportedHeadHash: string,
  serverHeadHash: string,
): Promise<boolean> {
  const encoder = new TextEncoder();
  const [exportedDigest, serverDigest] = await Promise.all([
    digestText(encoder, exportedHeadHash.trim().toLowerCase()),
    digestText(encoder, serverHeadHash.trim().toLowerCase()),
  ]);
  return constantTimeEqual(exportedDigest, serverDigest);
}

function collectEntryHashes(value: unknown, hashes: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item) => collectEntryHashes(item, hashes));
    return;
  }
  if (!isRecord(value)) return;

  const entryHash = nonEmptyString(value.entry_hash ?? value.entryHash);
  if (entryHash) hashes.push(entryHash);

  Object.values(value).forEach((item) => collectEntryHashes(item, hashes));
}

async function digestText(
  encoder: TextEncoder,
  value: string,
): Promise<Uint8Array> {
  const encoded = encoder.encode(value);
  const data = new Uint8Array(encoded.byteLength);
  data.set(encoded);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return new Uint8Array(digest);
}

function constantTimeEqual(first: Uint8Array, second: Uint8Array): boolean {
  if (first.length !== second.length) return false;
  let difference = 0;
  for (let index = 0; index < first.length; index += 1) {
    difference |= first[index] ^ second[index];
  }
  return difference === 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
