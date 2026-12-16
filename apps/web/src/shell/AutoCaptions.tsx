import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { deleteModel, listCachedModels, type ModelCacheEntry } from "@framewright/ai";
import { ASR_MODELS, LANGUAGES, RUNTIME, asrDeviceFor, asrModel, defaultAsrModel, detectHardware, downloadBytes, formatBytes, type Hardware } from "../ai/models";
import { cancelCaptions, makeCaptions, useAutoCaptions, type CaptionOptions } from "../state/auto-captions";
import { useSelection } from "../state/selection";
import { markedRange, useTimelineRange } from "../state/timeline-range";
import "../styles/auto-captions.css";

export const useAutoCaptionsDialog = create<{ open: boolean; source: CaptionOptions["source"] | null; set: (open: boolean) => void }>((set) => ({
  open: false,
  source: null,
  set: (open) => set({ open }),
}));

/** Open the dialog, listening to the timeline or to the selected clips. */
export function openAutoCaptions(source?: CaptionOptions["source"]): void {
  useAutoCaptionsDialog.setState({ open: true, source: source ?? null });
}

const REMEMBER = "fw.autoCaptions";

const DEFAULTS: Omit<CaptionOptions, "device"> = {
  model: "fast",
  language: "",
  task: "transcribe",
  source: "timeline",
  length: "standard",
  look: "subtitle",
};

function remembered(): Omit<CaptionOptions, "device"> & { picked?: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(REMEMBER) ?? "null") as Partial<CaptionOptions> | null;
    if (v && typeof v === "object") return { ...DEFAULTS, ...v, picked: true };
  } catch {
    /* fall through */
  }
  return { ...DEFAULTS };
}

function pct(n: number, d: number): number {
  return d > 0 ? Math.min(100, Math.round((n / d) * 100)) : 0;
}

/** Downloaded AI models with their size and licence; Delete frees the space (section 9). */
export function ModelStorage({ models, onChange }: { models: ModelCacheEntry[]; onChange: () => void }) {
  if (!models.length) return <p className="muted captions__note">No AI models downloaded yet.</p>;
  const total = models.reduce((s, m) => s + m.bytes, 0);
  return (
    <ul className="captions__models" aria-label="Downloaded AI models">
      {models.map((m) => (
        <li key={m.id}>
          <span>
            {m.name}
            <span className="muted">
              {formatBytes(m.bytes)} · {m.licence}
            </span>
          </span>
          <button type="button" className="btn btn--small" onClick={() => void deleteModel(m.id).then(onChange)} aria-label={`Delete ${m.name}`}>
            Delete
          </button>
        </li>
      ))}
      <li className="muted">Total {formatBytes(total)} on this device</li>
    </ul>
  );
}

/** Speech to captions: pick the sound, language, model and look, then watch it listen. */
export function AutoCaptionsDialog() {
  const open = useAutoCaptionsDialog((s) => s.open);
  const setOpen = useAutoCaptionsDialog((s) => s.set);
  const dialog = useRef<HTMLDialogElement>(null);
  const [o, setO] = useState(remembered);
  const [hw, setHw] = useState<Hardware | null>(null);
  const [models, setModels] = useState<ModelCacheEntry[]>([]);
  const stage = useAutoCaptions((s) => s.stage);
  const running = useAutoCaptions((s) => s.abort !== null);
  const selected = useSelection((s) => s.clips.length);
  // Pick the two numbers, not a new [from, to] array: a selector that builds
  // a fresh array every call makes React re-render forever once both are set.
  const rangeIn = useTimelineRange((s) => s.in);
  const rangeOut = useTimelineRange((s) => s.out);
  const range = markedRange({ in: rangeIn, out: rangeOut });

  const refresh = () => void listCachedModels().then(setModels);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
    if (open) {
      const hint = useAutoCaptionsDialog.getState().source;
      if (hint && !running) setO((x) => ({ ...x, source: hint }));
      refresh();
      if (!hw)
        void detectHardware().then((h) => {
          setHw(h);
          // Until someone picks a model, offer the best one this machine runs quickly.
          if (!remembered().picked) setO((x) => ({ ...x, model: defaultAsrModel(h) }));
        });
      if (!running) useAutoCaptions.setState({ stage: { kind: "idle" } });
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (stage.kind === "done" || stage.kind === "error") refresh();
  }, [stage.kind]);

  const model = asrModel(o.model);
  const dev = (hw && asrDeviceFor(model, hw)) ?? "wasm";
  const usable = !!hw && asrDeviceFor(model, hw) !== null && downloadBytes(model, dev) !== null;
  const have = models.some((m) => m.id === model.dir);
  const runtime = dev === "wasm" && !models.some((m) => m.id === RUNTIME.dir) ? RUNTIME.bytes : 0;
  const size = (downloadBytes(model, dev) ?? 0) + runtime;
  const change = <K extends keyof typeof o>(k: K, v: (typeof o)[K]) => setO((x) => ({ ...x, [k]: v }));

  const start = () => {
    localStorage.setItem(REMEMBER, JSON.stringify({ ...o, picked: undefined }));
    const { picked: _picked, ...opts } = o;
    void makeCaptions({ ...opts, device: dev });
  };

  return (
    <dialog ref={dialog} className="help captions" aria-labelledby="captions-title" onClose={() => setOpen(false)}>
      <div className="help__head">
        <h2 id="captions-title">Auto captions</h2>
        <button type="button" className="btn" onClick={() => setOpen(false)} aria-label="Close">
          ×
        </button>
      </div>
      <p className="muted captions__note">Speech becomes captions on a new track. Everything runs on this device; your media is never uploaded.</p>

      <fieldset className="captions__group" disabled={running}>
        <legend>Listen to</legend>
        <label>
          <input type="radio" name="cap-src" checked={o.source === "timeline"} onChange={() => change("source", "timeline")} />
          {range ? "The timeline between In and Out" : "The whole timeline"}
        </label>
        <label>
          <input type="radio" name="cap-src" checked={o.source === "selection"} disabled={!selected} onChange={() => change("source", "selection")} />
          {selected ? `The selected clip${selected === 1 ? "" : "s"} only (${selected})` : "Selected clips only (select some first)"}
        </label>
      </fieldset>

      <fieldset className="captions__group captions__row" disabled={running}>
        <label>
          Spoken language
          <select value={o.language} onChange={(e) => change("language", e.target.value)}>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Captions in
          <select value={model.translates ? o.task : "transcribe"} disabled={!model.translates} onChange={(e) => change("task", e.target.value as CaptionOptions["task"])}>
            <option value="transcribe">The spoken language</option>
            <option value="translate">English (translated)</option>
          </select>
        </label>
      </fieldset>

      <fieldset className="captions__group" disabled={running}>
        <legend>Accuracy</legend>
        {ASR_MODELS.map((m) => {
          const where = hw ? asrDeviceFor(m, hw) : "wasm";
          const bytes = where ? downloadBytes(m, where) : null;
          const got = models.some((x) => x.id === m.dir);
          return (
            <label key={m.id} className={bytes === null ? "muted" : undefined}>
              <input type="radio" name="cap-model" checked={o.model === m.id} disabled={bytes === null} onChange={() => change("model", m.id)} />
              <span>
                {m.label}
                <span className="muted">
                  {m.hint} · {bytes === null ? "needs WebGPU" : got ? "downloaded" : formatBytes(bytes + (where === "wasm" && !models.some((x) => x.id === RUNTIME.dir) ? RUNTIME.bytes : 0))}
                  {where && bytes !== null ? (where === "webgpu" ? " · graphics card" : " · processor") : ""}
                </span>
              </span>
            </label>
          );
        })}
        <p className="muted captions__note">{hw ? (hw.discrete ? "Each choice runs where it is quickest: Fast on the processor, Balanced and Best on your graphics card." : hw.webgpu ? "Fast and Balanced run on the processor, which beats a built-in graphics chip here; Best uses the graphics chip." : "No WebGPU here: everything runs on the processor.") : "Checking your graphics card…"}</p>
      </fieldset>

      <fieldset className="captions__group captions__row" disabled={running}>
        <label>
          Look
          <select value={o.look} onChange={(e) => change("look", e.target.value as CaptionOptions["look"])}>
            <option value="subtitle">Subtitles</option>
            <option value="karaoke">Karaoke: the spoken word lights up</option>
            <option value="words">Word by word</option>
          </select>
        </label>
        <label>
          Length
          <select value={o.length} onChange={(e) => change("length", e.target.value as CaptionOptions["length"])}>
            <option value="standard">Up to two lines</option>
            <option value="short">A few words (social)</option>
          </select>
        </label>
      </fieldset>

      {!have && usable && (
        <p className="captions__consent" role="note">
          First use downloads <strong>{model.label}</strong> ({model.repo.split("/")[1]}) from Hugging Face{runtime ? " with the ONNX Runtime engine" : ""}: <strong>{formatBytes(size)}</strong>, licence {model.licence}. It stays on this device for next time; delete it below whenever you like.
        </p>
      )}

      <Progress />

      <div className="captions__actions">
        {running ? (
          <button type="button" className="btn" onClick={cancelCaptions}>
            Cancel
          </button>
        ) : (
          <button type="button" className="btn btn-accent" disabled={!hw || !usable || (o.source === "selection" && !selected)} onClick={start}>
            {have ? "Make captions" : `Download and make captions`}
          </button>
        )}
      </div>

      <details className="captions__storage">
        <summary>Storage: downloaded AI models</summary>
        <ModelStorage models={models} onChange={refresh} />
      </details>
    </dialog>
  );
}

function Progress() {
  const stage = useAutoCaptions((s) => s.stage);
  switch (stage.kind) {
    case "idle":
      return null;
    case "preparing":
      return <p className="captions__status">Gathering the sound…</p>;
    case "loading":
      return (
        <div className="captions__status">
          <progress max={100} value={pct(stage.loaded, stage.total)} />
          <span>
            Loading the model: {formatBytes(stage.loaded)} of {formatBytes(stage.total)}
          </span>
        </div>
      );
    case "listening":
      return (
        <div className="captions__status">
          <progress max={100} value={pct(stage.done, stage.total)} />
          <span>
            Listening: {stage.done} of {stage.total} part{stage.total === 1 ? "" : "s"}
          </span>
          {stage.preview && <q className="captions__preview">{stage.preview}</q>}
        </div>
      );
    case "done":
      return (
        <p className="captions__status">
          Added {stage.count} caption{stage.count === 1 ? "" : "s"} on a new track. The Transcript panel now shows the words: delete words there to cut them from the video.
        </p>
      );
    case "error":
      return (
        <p className="captions__status captions__status--error" role="alert">
          {stage.message}
        </p>
      );
  }
}
