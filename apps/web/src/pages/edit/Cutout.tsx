import { useEffect, useState } from "react";
import { listCachedModels } from "@framewright/ai";
import type { ClipView, Cutout, ProjectView } from "@framewright/engine-wasm";
import { MATTE_MODELS, formatBytes, matteModel, detectHardware, matteDeviceFor, type AsrDevice } from "../../ai/models";
import { analyseClip, cancelAnalysis, clipReady, ensureMattes, useMattes } from "../../state/mattes";
import { startPicking, stopPicking, usePickObject } from "../../state/pick-object";
import "../../styles/cutout.css";

/**
 * Background removal for a video clip (8.6): pick what to keep, then the
 * mattes are worked out once on this device. Off shows the whole picture
 * again; the mattes stay cached for next time.
 */
export function CutoutRow({ view, clip, onEdit }: { view: ProjectView; clip: ClipView; onEdit: (kind: Cutout | null) => void }) {
  const job = useMattes((s) => s.jobs[clip.id]);
  const readyTick = useMattes((s) => s.ready);
  const [ready, setReady] = useState<boolean | null>(null);
  const [cached, setCached] = useState<Set<string>>(new Set());
  const [device, setDevice] = useState<AsrDevice | null>(null);
  const kind = clip.cutout ?? null;
  const picking = usePickObject((s) => s.clip === clip.id);
  const needsPick = kind === "object" && !clip.cutoutAt;

  useEffect(() => {
    let live = true;
    setReady(null);
    if (kind) void clipReady(view, clip).then((r) => live && setReady(r));
    return () => {
      live = false;
    };
  }, [view, clip, kind, readyTick, job?.stage]);
  useEffect(() => {
    void listCachedModels().then((l) => setCached(new Set(l.map((m) => m.id))));
    void detectHardware().then((hw) => setDevice(matteDeviceFor(hw)));
  }, [kind, job?.stage]);

  const model = kind ? matteModel(kind) : null;
  const size = model && device ? model.files[device]?.bytes : undefined;
  return (
    <div className="cutout">
      <label className="inspector__row">
        <span>Background</span>
        <select value={kind ?? ""} disabled={!!job && job.stage !== "error"} onChange={(e) => {
            const next = (e.target.value || null) as Cutout | null;
            onEdit(next);
            if (next === "object") startPicking(clip.id);
            else if (picking) stopPicking();
            // With the model already here there is nothing to ask: start at once.
            if (next && next !== "object" && cached.has(matteModel(next).dir)) setTimeout(() => void ensureMattes(clip.id), 0);
          }}
        >
          <option value="">Keep the background</option>
          {MATTE_MODELS.filter((m) => !m.paused || m.kind === kind).map((m) => (
            <option key={m.kind} value={m.kind} disabled={!!m.paused || (device !== null && !m.files[device])}>
              Remove: keep {m.label.toLowerCase()}
              {m.paused ? " (not available yet)" : device !== null && !m.files[device] ? " (needs WebGPU)" : ""}
            </option>
          ))}
        </select>
      </label>
      {kind && model && (
        <div className="cutout__status">
          {job?.stage === "loading" ? (
            <>
              <progress max={1} value={job.total ? job.loaded / job.total : 0} />
              <span>
                Loading {model.label}: {formatBytes(job.loaded)} of {formatBytes(job.total)}
              </span>
              <button type="button" className="btn btn--small" onClick={() => cancelAnalysis(clip.id)}>
                Cancel
              </button>
            </>
          ) : job?.stage === "working" ? (
            <>
              <progress max={job.total} value={job.done} />
              <span>
                {kind === "object" ? "Following the object" : `Finding the ${kind === "people" ? "people" : "subject"}`}: frame {job.done} of {job.total}
              </span>
              <button type="button" className="btn btn--small" onClick={() => cancelAnalysis(clip.id)}>
                Cancel
              </button>
            </>
          ) : needsPick || picking ? (
            <span className="cutout__ok">
              {picking ? "Click the thing to keep in the Program viewer." : "Pick the thing to keep in the Program viewer."}{" "}
              {!picking && (
                <button type="button" className="btn btn-accent btn--small" onClick={() => startPicking(clip.id)}>
                  Pick in viewer
                </button>
              )}
              {!cached.has(model.dir) && size !== undefined && (
                <span className="muted">
                  {" "}First use downloads {model.repo.split("/")[1]} ({formatBytes(size)}, licence {model.licence}).
                </span>
              )}
            </span>
          ) : ready ? (
            <span className="cutout__ok">
              Background removed. Put a picture, colour or another clip on the track below.{" "}
              <button type="button" className="btn btn--small" onClick={() => void analyseClip(clip.id)}>
                Redo
              </button>
              {kind === "object" && (
                <button type="button" className="btn btn--small" onClick={() => startPicking(clip.id)}>
                  Pick again
                </button>
              )}
            </span>
          ) : ready === false ? (
            <>
              {job?.stage === "error" && (
                <span className="cutout__error" role="alert">
                  {job.message}
                </span>
              )}
              {!cached.has(model.dir) && size !== undefined && (
                <span className="muted">
                  First use downloads {model.repo.split("/")[1]} ({formatBytes(size)}, licence {model.licence}) and keeps it on this device.
                </span>
              )}
              <button type="button" className="btn btn-accent btn--small" onClick={() => void analyseClip(clip.id)}>
                Remove background
              </button>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
