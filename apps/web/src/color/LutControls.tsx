import { useEffect, useRef, useState } from "react";
import type { ClipView } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../state/project";
import { parseCube } from "./cube";

/** Pick a LUT stored in the project for this clip, import a .cube file, and set how much of it to use. */
export function LutControls({ clip }: { clip: ClipView }) {
  const view = useProjectView();
  const luts = view?.luts ?? [];
  const input = useRef<HTMLInputElement>(null);
  const saved = Math.round((clip.lutMix ?? 1000) / 10);
  const [mix, setMix] = useState(saved);
  useEffect(() => setMix(saved), [clip.id, saved]);
  const session = () => useProject.getState().session;
  const tryEdit = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const current = clip.lut ?? "";

  async function onFile(file: File) {
    try {
      const lut = parseCube(await file.text(), file.name.replace(/\.cube$/i, ""));
      const s = session();
      if (!s) return;
      const id = s.addLut(lut.title, lut.size, lut.data);
      s.setClipLut(clip.id, id, 1000);
      useProject.setState({ notice: `Imported ${lut.title} (${lut.size}³) and applied it` });
    } catch (e) {
      useProject.setState({ notice: `Could not use that LUT: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  return (
    <div className="lut">
      <h3 className="deliver__sub">LUT</h3>
      <div className="inspector__row lut__row">
        <span>Look</span>
        <select aria-label="LUT" value={current} onChange={(e) => tryEdit(() => session()?.setClipLut(clip.id, e.target.value || null, mix * 10))}>
          <option value="">None</option>
          {luts.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} ({l.size}³)
            </option>
          ))}
        </select>
        <button type="button" className="btn" onClick={() => input.current?.click()} title="Add a 3D LUT (.cube) to the project and apply it to this clip">
          Import .cube
        </button>
        <input
          ref={input}
          type="file"
          accept=".cube"
          hidden
          aria-label="LUT file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void onFile(f);
          }}
        />
      </div>
      {current ? (
        <label className="inspector__row">
          <span>Amount</span>
          <input
            type="range"
            min={0}
            max={100}
            value={mix}
            onChange={(e) => setMix(Number(e.target.value))}
            onPointerUp={() => mix !== saved && tryEdit(() => session()?.setClipLut(clip.id, current, mix * 10))}
            onKeyUp={() => mix !== saved && tryEdit(() => session()?.setClipLut(clip.id, current, mix * 10))}
          />
          <output className="timecode">{mix}%</output>
        </label>
      ) : null}
      <p className="inspector__hint">Applied after the corrections above, on the GPU viewer and in exports. The LUT is saved inside the project.</p>
    </div>
  );
}
