import { useEffect, useState } from "react";
import { formatBytes } from "../ai/models";
import { useProject } from "../state/project";
import { deleteVersion, refreshVersions, restoreVersion, saveVersion, useVersions } from "../state/versions";
import "../styles/project-versions.css";

function when(ms: number): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${time}`;
}

/** The Projects dialog's Versions section: keep the project as it is now, and go back to any kept version. */
export function VersionsSection({ open }: { open: boolean }) {
  const list = useVersions((s) => s.list);
  const session = useProject((s) => s.session);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => {
    if (open) void refreshVersions();
    setConfirm(null);
  }, [open, session]);

  const run = (f: () => Promise<unknown>) => {
    setBusy(true);
    void f()
      .catch((e) => useProject.setState({ notice: e instanceof Error ? e.message : String(e) }))
      .finally(() => setBusy(false));
  };

  return (
    <section className="versions" aria-label="Versions">
      <h3>Versions of this project</h3>
      <form
        className="projects__save"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await saveVersion(name);
            setName("");
          });
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Version name" placeholder="Name, e.g. Before client notes" maxLength={80} />
        <button type="submit" className="btn" disabled={busy || !session} title="Keep the project exactly as it is now (Ctrl+Shift+S)">
          Save version
        </button>
      </form>
      {list.length ? (
        <ul className="projects__list" aria-label="Saved versions">
          {list.map((v) => (
            <li key={v.id} className={`projects__item${v.auto ? " versions__auto" : ""}`}>
              <span className="versions__name">
                <span>{v.name}</span>
                <span className="muted timecode">
                  {when(v.savedAt)} · {formatBytes(v.size)}
                </span>
              </span>
              {confirm === v.id ? (
                <span className="versions__confirm" role="group" aria-label={`Go back to ${v.name}?`}>
                  <button type="button" className="btn btn--primary btn--small" disabled={busy} onClick={() => run(() => restoreVersion(v.id).then(() => setConfirm(null)))}>
                    Go back
                  </button>
                  <button type="button" className="btn btn--small" disabled={busy} onClick={() => setConfirm(null)}>
                    Cancel
                  </button>
                </span>
              ) : (
                <button type="button" className="btn btn--small" disabled={busy || !session} title="Replace the project with this version. The project as it is now is kept as a version first." onClick={() => setConfirm(v.id)}>
                  Go back to this
                </button>
              )}
              <button type="button" className="btn btn--ghost" aria-label={`Delete version ${v.name}`} disabled={busy} onClick={() => run(() => deleteVersion(v.id))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted projects__hint">Save a version before a big change. You can go back to it at any time, even after closing the browser. Ctrl+S saves now; Ctrl+Shift+S saves a version.</p>
      )}
    </section>
  );
}
