import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GRADE_RANGE, NEUTRAL_GRADE, flicksToSeconds, type ClipView, type Grade, type ProjectView } from "@framewright/engine-wasm";
import { Panel } from "./Panel";
import { ProgramViewer } from "./edit/ProgramViewer";
import type { Player } from "../player/player";
import { timecode } from "../player/resolve";
import { useProject, useProjectView } from "../state/project";
import { useMediaCache } from "../state/media-cache";
import { Scopes } from "../color/Scopes";
import { EffectsControls } from "../color/EffectsControls";
import { KeyControls } from "../color/KeyControls";
import { MaskControls } from "../color/MaskControls";
import { LumaKeyControls } from "../color/LumaKeyControls";
import { CurveEditor } from "../color/CurveEditor";
import { QualifierControls } from "../color/QualifierControls";
import "../styles/qualifier.css";
import { LutControls } from "../color/LutControls";
import { ColorWheels } from "../color/ColorWheels";
import { AutoColour } from "../color/AutoColour";
import { Gallery } from "../color/Gallery";
import { useUiTime } from "../player/live-time";
import { ColorTab, ColorTabs } from "../color/ColorTabs";
import { ClipboardPaste, Copy, RotateCcw } from "lucide-react";

interface Control {
  key: keyof Grade;
  label: string;
  /** Shown value = stored / scale. */
  scale: number;
  unit: string;
  step: number;
}

const CONTROLS: Control[] = [
  { key: "exposure", label: "Exposure", scale: 1000, unit: " st", step: 50 },
  { key: "contrast", label: "Contrast", scale: 1000, unit: "", step: 10 },
  { key: "saturation", label: "Saturation", scale: 1000, unit: "", step: 10 },
  { key: "temperature", label: "Temperature", scale: 1000, unit: "", step: 10 },
  { key: "tint", label: "Tint", scale: 1000, unit: "", step: 10 },
];

/** Video clips in timeline order (top track wins at equal times), titles left out. */
export function gradableClips(view: ProjectView | null): { clip: ClipView; track: string }[] {
  if (!view) return [];
  const out: { clip: ClipView; track: string }[] = [];
  view.tracks.forEach((t) => {
    if (t.kind !== "video") return;
    for (const c of t.clips) if (!c.title) out.push({ clip: c, track: t.name });
  });
  return out.sort((a, b) => a.clip.start - b.clip.start || b.track.localeCompare(a.track));
}

/** The clip being graded: the top video clip under the playhead, as in most grading tools. */
export function clipUnderPlayhead(view: ProjectView | null, t: number): ClipView | null {
  if (!view) return null;
  for (let i = view.tracks.length - 1; i >= 0; i--) {
    const track = view.tracks[i]!;
    if (track.kind !== "video") continue;
    for (const c of track.clips) {
      const s = flicksToSeconds(c.start);
      if (!c.title && t >= s && t < s + flicksToSeconds(c.duration)) return c;
    }
  }
  return null;
}

function isNeutral(g: Grade | undefined): boolean {
  return !g || (Object.keys(NEUTRAL_GRADE) as (keyof Grade)[]).every((k) => g[k] === NEUTRAL_GRADE[k]);
}

export default function ColorPage() {
  const view = useProjectView();
  const t = useUiTime();
  const clip = clipUnderPlayhead(view, t);
  const player = useRef<Player | null>(null);
  const [live, setLive] = useState<Player | null>(null);
  const onPlayer = useCallback((p: Player | null) => {
    player.current = p;
    setLive(p);
  }, []);
  return (
    <>
      <ProgramViewer page="color" onPlayer={onPlayer} />
      <Panel className="area-primaries" title="Grade" extra={<span className="timecode">{clip ? nameOf(view, clip) : "No clip"}</span>}>
        {clip ? (
          <>
            <ColorTabs active={toolsInUse(clip)} />
            <ColorTab id="primaries">
              <Primaries key={clip.id} clip={clip} player={player} />
            </ColorTab>
            <ColorTab id="curves">
              <CurveEditor clip={clip} />
            </ColorTab>
            <ColorTab id="qualifier">
              <QualifierControls clip={clip} player={player} />
            </ColorTab>
            <ColorTab id="lut">
              <LutControls clip={clip} />
            </ColorTab>
            <ColorTab id="keys">
              <KeyControls clip={clip} />
              <LumaKeyControls clip={clip} />
            </ColorTab>
            <ColorTab id="mask">
              <MaskControls clip={clip} />
            </ColorTab>
            <ColorTab id="effects">
              <EffectsControls clip={clip} />
            </ColorTab>
          </>
        ) : (
          <div className="empty-state">
            <p className="empty-state__title">No clip under the playhead</p>
            <p className="empty-state__text">Move the playhead onto a video clip, or pick one in Clips below, to grade it.</p>
          </div>
        )}
      </Panel>
      <ClipStrip current={clip} />
      <Scopes player={live} />
    </>
  );
}

/** Which grading tools change this clip, for the dots on the tool bar. */
export function toolsInUse(clip: ClipView): ReadonlySet<string> {
  const on = new Set<string>();
  if (!isNeutral(clip.grade)) on.add("primaries");
  if (clip.curves && Object.values(clip.curves).some((v) => Array.isArray(v) && v.length > 0)) on.add("curves");
  if (clip.qualifier) on.add("qualifier");
  if (clip.lut) on.add("lut");
  if (clip.key || clip.lumaKey) on.add("keys");
  if (clip.mask || clip.maskPath?.length) on.add("mask");
  const fx = clip.effects as Record<string, unknown> | undefined;
  if ((fx && Object.values(fx).some((v) => typeof v === "number" && v !== 0)) || (clip.effectKeys && Object.keys(clip.effectKeys).length)) on.add("effects");
  return on;
}

function nameOf(view: ProjectView | null, clip: ClipView): string {
  if (clip.adjustment) return "Adjustment layer";
  return view?.media.find((m) => m.id === clip.media)?.name ?? "Clip";
}

function Primaries({ clip, player }: { clip: ClipView; player: React.RefObject<Player | null> }) {
  const saved = clip.grade ?? NEUTRAL_GRADE;
  const [draft, setDraft] = useState<Grade>(saved);
  const savedKey = Object.values(saved).join(",");
  useEffect(() => setDraft(clip.grade ?? NEUTRAL_GRADE), [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = useProjectView();
  const others = useMemo(
    () =>
      gradableClips(view)
        .filter((o) => o.clip.id !== clip.id && !o.clip.adjustment)
        .map((o) => ({ clip: o.clip, label: `${o.track} · ${timecode(flicksToSeconds(o.clip.start), view?.fpsNum ?? 30, view?.fpsDen ?? 1)} · ${nameOf(view, o.clip)}` })),
    [view, clip.id],
  );
  const commit = (g: Grade) => {
    player.current?.previewGrade(null, null);
    if (Object.values(g).join(",") === savedKey) return;
    try {
      useProject.getState().session?.setClipGrade(clip.id, g);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const change = (k: keyof Grade, v: number) => {
    const g = { ...draft, [k]: v };
    setDraft(g);
    player.current?.previewGrade(clip.id, g);
  };

  const preview = (g: Grade) => {
    setDraft(g);
    player.current?.previewGrade(clip.id, g);
  };

  return (
    <div className="grade">
      <ColorWheels draft={draft} change={preview} commit={commit} />
      {CONTROLS.map((c) => {
        const [lo, hi] = GRADE_RANGE[c.key];
        const v = draft[c.key];
        return (
          <label key={c.key} className="inspector__row grade__row">
            <span>{c.label}</span>
            <input
              type="range"
              min={lo}
              max={hi}
              step={c.step}
              value={v}
              onChange={(e) => change(c.key, Number(e.target.value))}
              onPointerUp={() => commit(draft)}
              onKeyUp={() => commit(draft)}
              onDoubleClick={() => {
                const g = { ...draft, [c.key]: NEUTRAL_GRADE[c.key] };
                setDraft(g);
                commit(g);
              }}
              title="Double-click to reset"
            />
            <output className="timecode">
              {c.key === "exposure" && v > 0 ? "+" : ""}
              {(v / c.scale).toFixed(2)}
              {c.unit}
            </output>
          </label>
        );
      })}
      <div className="grade__actions">
        <AutoColour clip={clip} base={saved} onGrade={commit} others={others} />
        <button type="button" className="btn" disabled={isNeutral(draft)} title="Put every primary back to neutral" onClick={() => commit({ ...NEUTRAL_GRADE })}>
          <RotateCcw size={14} aria-hidden="true" />
          Reset all
        </button>
        <CopyGrade grade={saved} />
      </div>
      <p className="inspector__hint">
        Drag a wheel's puck towards a colour to tint the shadows (Lift), mid-tones (Gamma), highlights (Gain) or everything (Offset). Double-click a wheel or slider to reset it. Corrections work in linear light, so the viewer matches the export.
      </p>
    </div>
  );
}

/** Copy this clip's grade, paste it onto other clips (one undo step per clip). */
let clipboard: Grade | null = null;
function CopyGrade({ grade }: { grade: Grade }) {
  const [, force] = useState(0);
  const view = useProjectView();
  const t = useUiTime();
  const target = clipUnderPlayhead(view, t);
  return (
    <>
      <button
        type="button"
        className="btn"
        title="Copy this clip's grade"
        onClick={() => {
          clipboard = { ...grade };
          force((n) => n + 1);
          useProject.setState({ notice: "Copied the grade" });
        }}
      >
        <Copy size={14} aria-hidden="true" />
        Copy
      </button>
      <button
        type="button"
        className="btn"
        disabled={!clipboard || !target}
        title="Paste the copied grade onto the clip under the playhead"
        onClick={() => {
          if (!clipboard || !target) return;
          useProject.getState().session?.setClipGrade(target.id, clipboard);
          useProject.setState({ notice: "Pasted the grade" });
        }}
      >
        <ClipboardPaste size={14} aria-hidden="true" />
        Paste
      </button>
    </>
  );
}

/** Every gradable clip in order; click one to move the playhead onto it. */
function ClipStrip({ current: currentClip }: { current: ClipView | null }) {
  const view = useProjectView();
  const thumbs = useMediaCache((s) => s.thumbs);
  const clips = useMemo(() => gradableClips(view), [view]);
  const current = currentClip?.id ?? null;
  const [tab, setTab] = useState<"clips" | "gallery">("clips");
  const extra = (
    <span className="seg" role="group" aria-label="Show">
      <button type="button" className="seg__btn" aria-pressed={tab === "clips"} onClick={() => setTab("clips")}>
        Clips {clips.length}
      </button>
      <button type="button" className="seg__btn" aria-pressed={tab === "gallery"} onClick={() => setTab("gallery")}>
        Gallery
      </button>
    </span>
  );
  return (
    <Panel className="area-clips" title={tab === "clips" ? "Clips" : "Stills"} extra={extra}>
      {tab === "gallery" ? (
        <Gallery clip={currentClip} all={clips.map((c) => c.clip)} />
      ) : clips.length === 0 ? (
        <p className="pool__empty">Put video on the timeline in the Edit page to grade it here.</p>
      ) : (
        <ol className="clipstrip">
          {clips.map(({ clip, track }) => {
            const media = view?.media.find((m) => m.id === clip.media);
            const thumb = media ? thumbs[media.fingerprint] : undefined;
            return (
              <li key={clip.id}>
                <button
                  type="button"
                  className="clipstrip__item"
                  aria-pressed={clip.id === current}
                  onClick={() => {
                    // A hair past the start so the clip is the one under the playhead.
                    const p = (globalThis as { __fwPlayer?: Player }).__fwPlayer;
                    void p?.seek(flicksToSeconds(clip.start) + 1e-3);
                  }}
                >
                  <span className="clipstrip__thumb">{thumb ? <img src={thumb} alt="" /> : null}</span>
                  <span className="clipstrip__label">
                    {track} · {timecode(flicksToSeconds(clip.start), view?.fpsNum ?? 30, view?.fpsDen ?? 1)}
                  </span>
                  <span className="clipstrip__name">
                    {clip.adjustment ? "Adjustment layer" : (media?.name ?? "Clip")}
                    {isNeutral(clip.grade) ? "" : " ●"}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
