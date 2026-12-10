/**
 * Content fingerprint used to relink media that moved or was renamed
 * (ADR-004). Hashing whole multi-gigabyte files would take minutes, so the
 * fingerprint covers the size plus the first and last 1 MiB, which differ
 * between any two real recordings. The value never leaves the device (R4).
 */

const EDGE_BYTES = 1024 * 1024;

export async function fingerprintMedia(file: Blob): Promise<string> {
  const size = file.size;
  const head = file.slice(0, Math.min(EDGE_BYTES, size));
  const tail = size > EDGE_BYTES ? file.slice(Math.max(EDGE_BYTES, size - EDGE_BYTES), size) : new Blob();
  const sizeBytes = new Uint8Array(8);
  new DataView(sizeBytes.buffer).setBigUint64(0, BigInt(size), true);
  const data = new Uint8Array(await new Blob([sizeBytes, head, tail]).arrayBuffer());
  const digest = await crypto.subtle.digest("SHA-256", data);
  return `v1:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
