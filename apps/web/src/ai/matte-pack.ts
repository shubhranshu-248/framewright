import { FLICKS_PER_SECOND, type Cutout } from "@framewright/engine-wasm";

/**
 * The OPFS name (under mattes/) of a media file's mattes for one kind of
 * cutout; a picked object's pack also names where it was picked.
 */
export function packName(fingerprint: string, kind: Cutout, at?: string): string {
  const base = `${fingerprint.replace(/[^\w-]/g, "_")}.${kind}`;
  return kind === "object" && at ? `${base}.${at.replace(/[^\d]+/g, "-")}` : base;
}

/** The picked point of an "object" cutout ("x,y,flicks"), as fractions and media seconds. */
export function cutoutPoint(at: string | undefined): { x: number; y: number; at: number } | null {
  const m = /^(\d+),(\d+),(\d+)$/.exec(at ?? "");
  return m ? { x: Number(m[1]) / 1000, y: Number(m[2]) / 1000, at: Number(m[3]) / FLICKS_PER_SECOND } : null;
}

/** The OPFS name (under faces/) of a media file's found faces. */
export function facesName(fingerprint: string): string {
  return fingerprint.replace(/[^\w-]/g, "_");
}
