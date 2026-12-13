import { useEffect, useState } from "react";
import { formatBytes } from "../ai/models";
import { clearCache, storageReport, type CacheKind, type StorageReport } from "../state/storage";
import { ModelStorage } from "./AutoCaptions";
import "../styles/storage.css";

const CACHES: { kind: CacheKind; name: string; hint: string }[] = [
  { kind: "mattes", name: "Background removal", hint: "Clips with a removed background need their analysis again." },
  { kind: "faces", name: "Faces found", hint: "Clips with face blur need their faces found again." },
  { kind: "proxies", name: "Proxies", hint: "Playback uses the original files until proxies are rebuilt." },
  { kind: "thumbs", name: "Thumbnails", hint: "Rebuilt from the files the next time the project opens." },
];

/** Where this device's space goes: AI models and rebuildable caches, each with a way to free it. */
export function StorageSection() {
  const [report, setReport] = useState<StorageReport | null>(null);
  const [busy, setBusy] = useState<CacheKind | null>(null);
  const refresh = () => void storageReport().then(setReport);
  useEffect(refresh, []);
  if (!report) return <p className="muted storage__note">Measuring…</p>;
  const pct = report.quota ? Math.min(100, (report.usage / report.quota) * 100) : 0;
  return (
    <div className="storage">
      <p className="storage__total">
        Framewright uses {formatBytes(report.usage)}
        {report.quota ? ` of ${formatBytes(report.quota)} the browser allows` : ""}.
      </p>
      {report.quota ? <progress className="storage__bar" max={100} value={pct} aria-label="Storage used" /> : null}
      <h4>AI models</h4>
      <ModelStorage models={report.models} onChange={refresh} />
      <h4>Rebuildable caches</h4>
      <ul className="storage__list" aria-label="Caches">
        {CACHES.map((c) => (
          <li key={c.kind}>
            <span>
              {c.name}
              <span className="muted">
                {formatBytes(report.caches[c.kind])} · {c.hint}
              </span>
            </span>
            <button
              type="button"
              className="btn btn--small"
              disabled={!report.caches[c.kind] || busy !== null}
              aria-label={`Clear ${c.name}`}
              onClick={() => {
                setBusy(c.kind);
                void clearCache(c.kind)
                  .then(refresh)
                  .finally(() => setBusy(null));
              }}
            >
              {busy === c.kind ? "Clearing…" : "Clear"}
            </button>
          </li>
        ))}
      </ul>
      <p className="muted storage__note">Projects, autosaves and recordings are kept. Your media files stay where they are.</p>
    </div>
  );
}
