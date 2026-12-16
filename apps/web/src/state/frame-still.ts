import { timecode } from "../player/resolve";
import { usePlayback } from "../player/playback-store";
import { useProject } from "./project";
import { currentTimeline, exportView } from "./timelines";
import { exportSource } from "./media-files";

/**
 * The frame under the playhead as a full-size PNG: saved as a file (Deliver
 * page) or copied to the clipboard (Ctrl+Shift+C anywhere) to paste into a
 * chat, a document or a thumbnail tool.
 */

/** The frame at the playhead of the timeline being edited, and a file name for it. */
async function stillAtPlayhead(fileName?: string): Promise<{ blob: Blob; name: string } | null> {
  const session = useProject.getState().session;
  if (!session) return null;
  const view = exportView(session, currentTimeline(session.view()));
  const t = usePlayback.getState().t;
  const { exportStill } = await import("../export/render");
  const blob = await exportStill(view, exportSource, t);
  return { blob, name: `${fileName ?? view.name} ${timecode(t, view.fpsNum, view.fpsDen).replace(/:/g, "-")}.png` };
}

/** Save the frame at the playhead as a PNG download. */
export async function saveFrame(fileName?: string): Promise<void> {
  try {
    const still = await stillAtPlayhead(fileName);
    if (!still) return;
    const url = URL.createObjectURL(still.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = still.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    useProject.setState({ notice: `Saved ${still.name}` });
  } catch (e) {
    useProject.setState({ notice: `Could not save the frame: ${e instanceof Error ? e.message : String(e)}` });
  }
}

/** Whether this browser can put a picture on the clipboard. */
export function canCopyPicture(): boolean {
  return typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;
}

/** Copy the frame at the playhead to the clipboard as a PNG; falls back to saving it. */
export async function copyFrame(): Promise<boolean> {
  if (!useProject.getState().session) return false;
  if (!canCopyPicture()) {
    await saveFrame();
    return false;
  }
  try {
    // Hand the clipboard a promise so the copy keeps the key press's permission while the frame renders.
    const pending = stillAtPlayhead().then((s) => {
      if (!s) throw new Error("no project is open");
      return s.blob;
    });
    await navigator.clipboard.write([new ClipboardItem({ "image/png": pending })]);
    useProject.setState({ notice: "Copied the frame: paste it anywhere" });
    return true;
  } catch (e) {
    useProject.setState({ notice: `Could not copy the frame: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}
