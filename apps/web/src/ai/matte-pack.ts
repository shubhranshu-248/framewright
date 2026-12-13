import type { Cutout } from "@framewright/engine-wasm";

/** The OPFS name (under mattes/) of a media file's mattes for one kind of cutout. */
export function packName(fingerprint: string, kind: Cutout): string {
  return `${fingerprint.replace(/[^\w-]/g, "_")}.${kind}`;
}
