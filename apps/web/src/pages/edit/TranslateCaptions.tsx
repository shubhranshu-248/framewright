import { useEffect, useMemo, useState } from "react";
import type { TrackView } from "@framewright/engine-wasm";
import { listCachedModels } from "@framewright/ai";
import { formatBytes } from "../../ai/models";
import { MT_LANGUAGES, MT_PAIR_BYTES, mtLanguageName, mtRoute, mtTargets } from "../../ai/translate-models";
import { cancelTranslation, translateCaptions, useTranslateCaptions } from "../../state/translate-captions";

const REMEMBER = "fw.translate";

/** The language a caption track is most likely in: its name, then the language picked for auto captions. */
export function guessLanguage(name: string): string {
  const tagged = /\(([^)]+)\)\s*$/.exec(name)?.[1]?.toLowerCase();
  const hit = MT_LANGUAGES.find((l) => l.name.toLowerCase() === tagged);
  if (hit) return hit.code;
  try {
    const code = (JSON.parse(localStorage.getItem("fw.autoCaptions") ?? "null") as { language?: string } | null)?.language;
    if (code && MT_LANGUAGES.some((l) => l.code === code)) return code;
  } catch {
    /* fall through */
  }
  return "en";
}

function rememberedTarget(from: string): string {
  const v = localStorage.getItem(REMEMBER);
  if (v && mtRoute(from, v)) return v;
  return from === "en" ? "hi" : "en";
}

function pct(n: number, d: number): number {
  return d > 0 ? Math.min(100, Math.round((n / d) * 100)) : 0;
}

/** Translate a caption track into a new one with the same timing, on this device. */
export function TranslateCaptions({ track, onClose }: { track: TrackView; onClose: () => void }) {
  const [from, setFrom] = useState(() => guessLanguage(track.name));
  const targets = useMemo(() => mtTargets(from), [from]);
  const [to, setTo] = useState(() => rememberedTarget(guessLanguage(track.name)));
  const [cached, setCached] = useState<Set<string>>(new Set());
  const stage = useTranslateCaptions((s) => s.stage);
  const running = useTranslateCaptions((s) => s.abort !== null);
  const route = mtRoute(from, to);

  // A fresh panel starts clean; the finished message stays when the new track is shown.
  useEffect(() => {
    if (!running) useTranslateCaptions.setState({ stage: { kind: "idle" } });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void listCachedModels().then((m) => setCached(new Set(m.map((x) => x.id))));
  }, [stage.kind]);
  useEffect(() => {
    if (!targets.includes(to)) setTo(targets.includes("en") ? "en" : (targets[0] ?? ""));
  }, [targets]); // eslint-disable-line react-hooks/exhaustive-deps

  const missing = route?.filter((s) => !cached.has(s.dir)).length ?? 0;
  const note = !route
    ? "Pick another language"
    : missing
      ? `First use downloads about ${formatBytes(missing * MT_PAIR_BYTES)}${route.length > 1 ? `, going through English` : ""}. Model: OPUS-MT by Helsinki-NLP (CC-BY 4.0).`
      : `Ready on this device${route.length > 1 ? `, going through English` : ""}.`;

  const start = () => {
    localStorage.setItem(REMEMBER, to);
    void translateCaptions(track.id, from, to);
  };

  return (
    <div className="translate" role="group" aria-label="Translate captions">
      <div className="translate__row">
        <label>
          From
          <select value={from} disabled={running} onChange={(e) => setFrom(e.target.value)} aria-label="Captions are in">
            {MT_LANGUAGES.filter((l) => mtTargets(l.code).length).map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          To
          <select value={to} disabled={running} onChange={(e) => setTo(e.target.value)} aria-label="Translate into">
            {targets.map((c) => (
              <option key={c} value={c}>
                {mtLanguageName(c)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted translate__note">{note}</p>
      {stage.kind === "loading" && (
        <p className="translate__status" role="status">
          Downloading model{stage.steps > 1 ? ` ${stage.step + 1} of ${stage.steps}` : ""} {pct(stage.loaded, stage.total)}%
          <progress max={100} value={pct(stage.loaded, stage.total)} />
        </p>
      )}
      {stage.kind === "translating" && (
        <p className="translate__status" role="status">
          Translating {pct(stage.done, stage.total)}%
          <progress max={100} value={pct(stage.done, stage.total)} />
        </p>
      )}
      {stage.kind === "done" && (
        <p className="translate__status" role="status">
          {stage.count} caption{stage.count === 1 ? "" : "s"} on the new track {stage.track}; the original track is hidden. Retype any line in the Inspector.
        </p>
      )}
      {stage.kind === "error" && (
        <p className="translate__status translate__status--error" role="alert">
          {stage.message}
        </p>
      )}
      <div className="translate__row">
        {running ? (
          <button type="button" className="btn btn--small" onClick={cancelTranslation}>
            Cancel
          </button>
        ) : (
          <button type="button" className="btn btn--small btn-accent" disabled={!route} onClick={start}>
            Translate into {mtLanguageName(to)}
          </button>
        )}
        <button type="button" className="btn btn--small" disabled={running} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
