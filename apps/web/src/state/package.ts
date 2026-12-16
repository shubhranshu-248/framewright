import type { MediaView } from "@framewright/engine-wasm";
import { ZipWriter, readStoredZip } from "../export/zip";
import { originalFile } from "./media-files";
import { useProject } from "./project";

/**
 * A project with its media in one ZIP, to move it to another computer or
 * hand it to someone: the project file plus every original file this
 * session can read, under media/. Opening the ZIP opens the project and
 * links its clips to the files inside.
 */

export const PACKAGE_MEDIA_DIR = "media/";

/** File names inside the ZIP: unsafe characters out, and no two the same. */
export function packageNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.map((n) => {
    const safe = n.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").trim() || "media";
    const dot = safe.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [safe.slice(0, dot), safe.slice(dot)] : [safe, ""];
    let name = safe;
    for (let k = 2; seen.has(name.toLowerCase()); k++) name = `${stem} (${k})${ext}`;
    seen.add(name.toLowerCase());
    return name;
  });
}

/** The media a package carries: real files, not compound clips or timelines. */
export function packableMedia(media: readonly MediaView[]): MediaView[] {
  return media.filter((m) => !m.fingerprint.startsWith("seq:"));
}

export interface PackResult {
  zip: Blob;
  packed: number;
  /** Media whose file is not open this session (left out). */
  missing: string[];
}

/** Build the ZIP of the open project: `projectName` plus media/. */
export async function packProject(projectName: string, onFile?: (done: number, total: number) => void): Promise<PackResult | null> {
  const session = useProject.getState().session;
  if (!session) return null;
  const media = packableMedia(session.rootView().media);
  const zip = new ZipWriter();
  zip.add(projectName, session.toBytes() as Uint8Array<ArrayBuffer>);
  const have = media.map((m) => ({ m, file: originalFile(m.fingerprint) }));
  const names = packageNames(have.filter((h) => h.file).map((h) => h.file!.name || h.m.name));
  const missing: string[] = [];
  let k = 0;
  for (const { m, file } of have) {
    if (!file) {
      missing.push(m.name);
      continue;
    }
    await zip.addBlob(PACKAGE_MEDIA_DIR + names[k++]!, file);
    onFile?.(k, names.length);
  }
  return { zip: zip.finish(), packed: k, missing };
}

/** A project file and the media files in a package ZIP. */
export async function unpack(zip: Blob, ext: string): Promise<{ project: Uint8Array; files: File[] }> {
  const entries = await readStoredZip(zip);
  const proj = entries.find((e) => e.name.toLowerCase().endsWith(ext) && !e.name.includes("/"));
  if (!proj) throw new Error(`no ${ext} project file in the ZIP`);
  const files = entries
    .filter((e) => e.name.startsWith(PACKAGE_MEDIA_DIR) && e.name.length > PACKAGE_MEDIA_DIR.length)
    .map((e) => new File([e.blob], e.name.slice(PACKAGE_MEDIA_DIR.length)));
  return { project: new Uint8Array(await proj.blob.arrayBuffer()), files };
}

/** Whether `head` (the first bytes of a file) starts a ZIP. */
export function isZip(head: Uint8Array): boolean {
  return head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4;
}
