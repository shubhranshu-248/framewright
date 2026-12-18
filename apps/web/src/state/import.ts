import { secondsToFlicks } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { offerShapeFor } from "./shape";
import { ensureProxy, ensureThumbnail } from "./media-cache";
import { registerFile } from "./media-files";
import { isImageFile, probeStill, stillSeconds } from "./stills";
import { SUBTITLE_STYLE, isSubtitleFile, parseSubtitles } from "./subtitles";
import { isTimelineFile, parseTimeline, planImport } from "./timeline-import";
import { count } from "../platform/usage";

/** A saved project (.framewright) or a project packed with its media (.zip). */
export function isProjectFile(file: { name: string }): boolean {
  return /\.(framewright|zip)$/i.test(file.name);
}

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
  const out: ImportOutcome = { added: [], failed: [] };
  let all = [...files];
  // A project file (or a project packed with its media) among them opens
  // as a project; the other files then go into it.
  const project = all.find(isProjectFile);
  if (project) {
    const { openProjectFile } = await import("./projects");
    await openProjectFile(project);
    const keep = all.map((f) => !isProjectFile(f));
    handles = handles.filter((_, i) => keep[i]);
    all = all.filter((_, i) => keep[i]);
    if (all.length === 0) return out;
  }
  const session = useProject.getState().session;
  if (!session) return out;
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
  const timelines = all.filter(isTimelineFile);
  const media = all.map((file, i) => ({ file, handle: handles[i] ?? null })).filter(({ file }) => !isSubtitleFile(file) && !isTimelineFile(file));
  if (media.length === 0 && timelines.length > 0) {
    // Subtitles were added above; the timeline's message says the rest.
    await importTimelines(timelines, out);
    return out;
  }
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
  // Files are read side by side, then added in the order they were picked
  // (reading finishes in any order).
  const wasEmpty = session.rootView().media.length === 0;
  const shapes: ({ width: number; height: number; rotation: number } | null)[] = media.map(() => null);
  const jobs = media.map(async ({ file, handle }, i): Promise<(() => string) | null> => {
    try {
      if (isImageFile(file)) {
        const [, fingerprint] = await Promise.all([probeStill(file, file.name), fingerprintMedia(file)]);
        registerFile(fingerprint, file);
        if (handle) void import("./file-links").then((l) => l.saveHandle(fingerprint, handle));
        void ensureThumbnail(fingerprint, file).catch(() => {});
        return () => session.view().media.find((m) => m.fingerprint === fingerprint)?.id ?? session.addStill({ name: file.name, fingerprint, duration: secondsToFlicks(stillSeconds()) });
      }
      const [probe, fingerprint] = await Promise.all([probeMedia(file, file.name), fingerprintMedia(file)]);
      shapes[i] = probe.video;
      registerFile(fingerprint, file);
      if (handle) void import("./file-links").then((l) => l.saveHandle(fingerprint, handle));
      // Thumbnails and proxies build in the background; import returns now.
      void ensureThumbnail(fingerprint, file).catch(() => {});
      ensureProxy(fingerprint, file, probe);
      return () =>
        session.view().media.find((m) => m.fingerprint === fingerprint)?.id ??
        session.addMedia({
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
  const adds = await Promise.all(jobs);
  const first = shapes.find((v) => v !== null);
  if (first) offerShapeFor(first, wasEmpty);
  adds.forEach((add, i) => {
    if (!add) return;
    try {
      out.added.push(add());
    } catch (e) {
      out.failed.push({ name: media[i]!.file.name, reason: e instanceof Error ? e.message : String(e) });
    }
  });
  // Timelines go last, so media dropped with them is there to match.
  if (timelines.length > 0) {
    await importTimelines(timelines, out);
    return out;
  }
  const n = out.added.length;
  if (n > 0) count("imports", n);
  const subs = lines > 0 ? ` and ${lines} subtitle${lines === 1 ? "" : "s"}` : "";
  const notice =
    out.failed.length === 0
      ? `Imported ${n} file${n === 1 ? "" : "s"}${subs}`
      : `Imported ${n}, could not read ${out.failed.map((f) => f.name).join(", ")}`;
  useProject.setState({ notice });
  return out;
}

/**
 * Add each timeline file as new tracks, matching clips to media in the pool
 * by file name. Sets the notice.
 */
export async function importTimelines(files: readonly File[], out: ImportOutcome = { added: [], failed: [] }): Promise<ImportOutcome> {
  const session = useProject.getState().session;
  if (!session) return out;
  const said: string[] = [];
  for (const file of files) {
    try {
      const view = session.view();
      const plan = planImport(parseTimeline(file.name, await file.text(), view.fpsNum / view.fpsDen), view);
      const missing = plan.missing.length > 0 ? `; not in the project: ${plan.missing.slice(0, 4).join(", ")}${plan.missing.length > 4 ? ` and ${plan.missing.length - 4} more` : ""} (import those files, then the timeline again)` : "";
      if (plan.clips === 0) throw new Error(`no clips matched media in the project${missing}`);
      session.importTimeline(plan.timeline);
      const t = plan.timeline.tracks.length;
      said.push(`${file.name}: ${plan.clips} clip${plan.clips === 1 ? "" : "s"} on ${t} new track${t === 1 ? "" : "s"}${missing}`);
    } catch (e) {
      out.failed.push({ name: file.name, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  const media = out.added.length > 0 ? `Imported ${out.added.length} file${out.added.length === 1 ? "" : "s"}. ` : "";
  const failed = out.failed.map((f) => `could not read ${f.name}: ${f.reason}`).join("; ");
  useProject.setState({ notice: `${media}${said.join(". ")}${said.length && failed ? ". " : ""}${failed}` || "Nothing imported" });
  return out;
}
