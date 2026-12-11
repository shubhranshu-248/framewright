import { secondsToFlicks } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { ensureProxy, ensureThumbnail } from "./media-cache";
import { registerFile } from "./media-files";
import { STILL_SECONDS, isImageFile, probeStill } from "./stills";
import { SUBTITLE_STYLE, isSubtitleFile, parseSubtitles } from "./subtitles";

export interface ImportOutcome {
  added: string[];
  failed: { name: string; reason: string }[];
}

/**
 * Add files to the project's media pool. Only headers are read (probe) plus
 * 2 MiB for the fingerprint, so this is quick even for large files. The
 * files never leave the device (R4).
 */
export async function importFiles(
  files: Iterable<File>,
  handles: readonly (FileSystemFileHandle | null)[] = [],
): Promise<ImportOutcome> {
  const session = useProject.getState().session;
  const out: ImportOutcome = { added: [], failed: [] };
  if (!session) return out;
  const all = [...files];
  const subtitles = all.filter(isSubtitleFile);
  let lines = 0;
  for (const file of subtitles) {
    try {
      const cues = parseSubtitles(await file.text());
      if (cues.length === 0) throw new Error("no subtitles found");
      session.importSubtitles("Subtitles", cues, SUBTITLE_STYLE);
      lines += cues.length;
    } catch (e) {
      out.failed.push({ name: file.name, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  const media = all.map((file, i) => ({ file, handle: handles[i] ?? null })).filter(({ file }) => !isSubtitleFile(file));
  if (media.length === 0) {
    useProject.setState({
      notice:
        out.failed.length === 0
          ? `Added ${lines} subtitle${lines === 1 ? "" : "s"}`
          : `Could not read ${out.failed.map((f) => f.name).join(", ")}`,
    });
    return out;
  }
  // The demuxer is loaded on first import, not with the Edit page.
  const { fingerprintMedia, probeMedia } = await import("@framewright/media-web/src/import");
  const jobs = media.map(async ({ file, handle }) => {
    try {
      if (isImageFile(file)) {
        const [, fingerprint] = await Promise.all([probeStill(file, file.name), fingerprintMedia(file)]);
        registerFile(fingerprint, file);
        if (handle) void import("./file-links").then((l) => l.saveHandle(fingerprint, handle));
        void ensureThumbnail(fingerprint, file).catch(() => {});
        const known = session.view().media.find((m) => m.fingerprint === fingerprint);
        if (known) return known.id;
        return session.addStill({ name: file.name, fingerprint, duration: secondsToFlicks(STILL_SECONDS) });
      }
      const [probe, fingerprint] = await Promise.all([probeMedia(file, file.name), fingerprintMedia(file)]);
      registerFile(fingerprint, file);
      if (handle) void import("./file-links").then((l) => l.saveHandle(fingerprint, handle));
      // Thumbnails and proxies build in the background; import returns now.
      void ensureThumbnail(fingerprint, file).catch(() => {});
      ensureProxy(fingerprint, file, probe);
      const known = session.view().media.find((m) => m.fingerprint === fingerprint);
      if (known) return known.id;
      return session.addMedia({
        name: file.name,
        fingerprint,
        duration: secondsToFlicks(probe.durationSecs),
        hasVideo: probe.video !== null,
        hasAudio: probe.audio !== null,
      });
    } catch (e) {
      out.failed.push({ name: file.name, reason: e instanceof Error ? e.message : String(e) });
      return null;
    }
  });
  for (const id of await Promise.all(jobs)) if (id) out.added.push(id);
  const n = out.added.length;
  const subs = lines > 0 ? ` and ${lines} subtitle${lines === 1 ? "" : "s"}` : "";
  const notice =
    out.failed.length === 0
      ? `Imported ${n} file${n === 1 ? "" : "s"}${subs}`
      : `Imported ${n}, could not read ${out.failed.map((f) => f.name).join(", ")}`;
  useProject.setState({ notice });
  return out;
}
