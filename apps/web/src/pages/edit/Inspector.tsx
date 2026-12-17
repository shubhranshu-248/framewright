import { useEffect, useRef, useState } from "react";
import { AudioLines, Film, Image as ImageIcon, Layers, Type } from "lucide-react";
import { COLOUR_LIST_ID } from "../../state/recent-colours";
import { VOICES } from "../../player/voice";
import { BLEND_MODES, flicksToSeconds, secondsToFlicks, type BlendMode, type SlowFrames, type ClipView, type DissolveKind, type ProjectView, type TitleAnimation, type TitleParticles, type TitleVisual, type TitlePath, type TitleShape, type TitleStyle } from "@framewright/engine-wasm";
import { setStopMotion, STOP_MOTION_RATES } from "../../state/stop-motion";
import { FLIP_HORIZONTAL, FLIP_VERTICAL, toggleFlip } from "../../state/flip";
import "../../styles/flip.css";
import { useProject, useProjectView } from "../../state/project";
import { useSelection } from "../../state/selection";
import { BEAT_STEPS, beatCutClips, beatCutPlan } from "../../state/beat-cuts";
import { clearBeats, markBeatsOfSelected, useBeats } from "../../state/beats";
import { RAMPS, rampSpeeds } from "../../player/ramps";
import { TextBehindRow } from "./TextBehind";
import { blurPart, canBlurPart } from "../../state/blur-part";
import { canSpotlight, spotlight } from "../../state/spotlight";
import { MaskControls } from "../../color/MaskControls";
import { FrameStyle } from "./FrameStyle";
import { followChoices, setFollow } from "../../state/follow";
import { PAUSE_SPEED, removePausesFromSelected, speedUpPausesInSelected, useSilences } from "../../state/silences";
import { zoomJumpCuts } from "../../state/jump-zoom";
import { fitMusicToVideo, useMusicFit } from "../../state/music-fit";
import { slowZoomPhotos } from "../../state/ken-burns";
import { addLogo, useLogo, type LogoCorner } from "../../state/logo";
import "../../styles/logo.css";
import { openAutoCaptions } from "../../shell/AutoCaptions";
import { CutoutRow } from "./Cutout";
import { FaceBlurRow } from "./FaceBlur";
import { syncSelectedBySound, useSync } from "../../state/sync";
import { openMulticam } from "./Multicam";
import { markHighlightsOfSelected, useHighlights } from "../../state/highlights";
import { MarkerList } from "./Markers";
import { SHAPE_NAMES, barsFor } from "../../player/shapes";
import { PARTICLE_NAMES } from "../../player/particles";
import { ReplaceMedia, replaceChoices } from "../media/ReplaceMedia";
import { TransformEditor } from "./TransformEditor";
import { PULSE_STYLES, beatsIn, pulseKeys } from "../../player/beat-pulse";
import { BrandColours, BrandStyles } from "./BrandKit";
import { commitLevel, LevelKeyButtons, useLevelKeys } from "./LevelKeys";
import { glowOf, shadowOf, titleLook } from "../../player/title";
import { markSelectedSceneCuts, splitSelectedAtSceneCuts, useSceneCuts } from "../../state/scene-cuts";
import { autoZoomSelected, useAutoZoom } from "../../state/auto-zoom";
import { SPLIT_STEPS, neighbours, splitLimits, splitOffset, type SplitKind } from "../../state/split-edit";
import { VISUAL_NAMES } from "../../player/visualiser";
import { PanSlider } from "../mix/Pan";
import { ClipLabelRow } from "./ClipLabel";
import { TITLE_TOKENS } from "../../player/title-tokens";
import { cutsFor } from "../../timeline/cuts";
import { EnhanceSpeechRow } from "./EnhanceSpeech";
import { SeparateSoundRow } from "./SeparateSound";
import { NormaliseRow } from "./Normalise";
import { FxPanel } from "../AudioPage";
import { sequenceOfClip } from "../../player/compound";
import { CompoundInspector } from "./CompoundInspector";
import { InspectorGroup, InspectorTabs } from "./InspectorGroup";
import { ColourDropper } from "./ColourDropper";
import { EmojiPicker } from "./EmojiPicker";
import { insertEmoji } from "../../player/emoji";
import { GettingStarted } from "./GettingStarted";

const BLEND_LABEL: Record<BlendMode, string> = { normal: "Normal", screen: "Screen", multiply: "Multiply", add: "Add" };

function formatDb(db: number): string {
  if (db <= -60) return "-∞ dB";
  return `${db > 0 ? "+" : ""}${db.toFixed(1)} dB`;
}

/** Settings of the selected clip. Sliders preview locally and commit once on release, so one drag is one undo step. */
/** Motion blur shutter choices (thousandths of a frame). */
const MOTION_BLUR: readonly (readonly [number, string])[] = [
  [0, "Off"],
  [250, "Light (90° shutter)"],
  [500, "Film (180° shutter)"],
  [1000, "Strong (360° shutter)"],
];

export function Inspector() {
  const view = useProjectView();
  const selected = useSelection((s) => s.clip);
  const count = useSelection((s) => s.clips.length);
  let found: { trackKind: string; clip: NonNullable<typeof view>["tracks"][number]["clips"][number]; afterCut: boolean } | null = null;
  for (const t of view?.tracks ?? []) {
    const i = t.clips.findIndex((x) => x.id === selected);
    const c = t.clips[i];
    const prev = t.clips[i - 1];
    if (c) found = { trackKind: t.kind, clip: c, afterCut: !!prev && prev.start + prev.duration === c.start };
  }
  const clip = found?.clip ?? null;
  const media = view?.media.find((m) => m.id === clip?.media) ?? null;
  const [opacity, setOpacity] = useState(100);
  const [db, setDb] = useState(0);
  const [fadeIn, setFadeIn] = useState("0");
  const [fadeOut, setFadeOut] = useState("0");
  const [dissolve, setDissolve] = useState("0");
  useEffect(() => setDissolve(flicksToSeconds(clip?.dissolve ?? 0).toFixed(2)), [clip?.id, clip?.dissolve]);
  const opKeys = useLevelKeys(clip, "opacity");
  const volKeys = useLevelKeys(clip, "volume");
  const panKeys = useLevelKeys(clip, "pan");
  useEffect(() => setOpacity(Math.round(opKeys.value / 10)), [clip?.id, opKeys.value]);
  useEffect(() => setDb(volKeys.value / 100), [clip?.id, volKeys.value]);
  useEffect(() => {
    setFadeIn(flicksToSeconds(clip?.fadeIn ?? 0).toFixed(2));
    setFadeOut(flicksToSeconds(clip?.fadeOut ?? 0).toFixed(2));
  }, [clip?.id, clip?.fadeIn, clip?.fadeOut]);

  if (!clip || !found)
    return (
      <>
        <GettingStarted />
        <p className="pool__empty">Select a clip to see its settings.</p>
        <MarkerList />
        <LogoRow />
      </>
    );
  const session = () => useProject.getState().session;
  const tryEdit = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const seq = view ? sequenceOfClip(view, clip) : undefined;
  if (view && seq) return <CompoundInspector view={view} clip={clip} seq={seq} count={count} />;
  const commitOpacity = () => {
    if (Math.round(opKeys.value / 10) === opacity) return;
    commitLevel(clip, "opacity", opKeys, opacity * 10, () => session()?.setClipOpacity(clip.id, opacity * 10), tryEdit);
  };
  const commitDb = () => {
    const mb = Math.round(db * 100);
    commitLevel(clip, "volume", volKeys, mb, () => session()?.setClipVolume(clip.id, mb), tryEdit);
  };
  const commitFades = () => {
    const fi = Math.max(0, Number(fadeIn) || 0);
    const fo = Math.max(0, Number(fadeOut) || 0);
    const inF = secondsToFlicks(fi);
    const outF = secondsToFlicks(fo);
    if (inF === clip.fadeIn && outF === clip.fadeOut) return;
    if (inF + outF > clip.duration) {
      useProject.setState({ notice: "The fades together cannot be longer than the clip" });
      setFadeIn(flicksToSeconds(clip.fadeIn).toFixed(2));
      setFadeOut(flicksToSeconds(clip.fadeOut).toFixed(2));
      return;
    }
    tryEdit(() => session()?.setClipFades(clip.id, inF, outF));
  };
  const commitDissolve = () => {
    const d = secondsToFlicks(Math.max(0, Number(dissolve) || 0));
    if (d === (clip.dissolve ?? 0)) return;
    if (d > clip.duration) {
      useProject.setState({ notice: "A dissolve cannot be longer than the clip" });
      setDissolve(flicksToSeconds(clip.dissolve ?? 0).toFixed(2));
      return;
    }
    tryEdit(() => session()?.setClipDissolve(clip.id, d));
  };
  const isVideo = found.trackKind === "video";
  const title = clip.title ?? null;
  const hasSound = !!media?.hasAudio && !clip.silent;

  return (
    <div className="inspector">
      <div className="inspector__head">
        <span className={`inspector__kind inspector__kind--${title ? "title" : clip.adjustment ? "adjust" : found.trackKind}`} aria-hidden="true">
          {title ? <Type size={16} /> : clip.adjustment ? <Layers size={16} /> : found.trackKind === "audio" ? <AudioLines size={16} /> : media?.still ? <ImageIcon size={16} /> : <Film size={16} />}
        </span>
        <div className="inspector__head-text">
          <p className="inspector__name">{title ? "Title" : clip.adjustment ? "Adjustment layer" : (media?.name ?? "Clip")}</p>
          <span className="inspector__meta">
            {title ? "Text" : clip.adjustment ? "Adjustment" : found.trackKind === "audio" ? "Sound" : media?.still ? "Photo" : "Video"} · {flicksToSeconds(clip.duration).toFixed(2)} s
          </span>
        </div>
      </div>
      {clip.adjustment ? <p className="inspector__hint">Grade it on the Color page; its look, effects and mask apply to every track below while it plays.</p> : null}
      {count > 1 ? (
        <>
          <p className="inspector__hint">{count} clips selected. These settings are for the last one you picked; Delete, Ctrl+C and dragging act on all of them.</p>
          <SyncButton />
        </>
      ) : null}
      <ClipLabelRow clip={clip} onEdit={tryEdit} />
      <div className="inspector__row">
        <span>Attributes</span>
        <button type="button" className="btn btn--small" title="Copy a clip first (Ctrl+C), then choose which of its settings land on the selected clips (Ctrl+Alt+V)" onClick={() => void import("../../shell/PasteAttributes").then((m) => m.openPasteAttributes())}>
          Paste attributes…
        </button>
      </div>
      {!clip.title && !clip.adjustment && view ? (
        <label className="inspector__row">
          <span>Media</span>
          <ReplaceMedia
            choices={replaceChoices(view.media, found.trackKind === "audio" ? "audio" : "video", clip.media)}
            label="Replace clip media with"
            title={`Swap the media of ${count > 1 ? "the selected clips" : "this clip"}, keeping place, look, effects and keyframes (one undo step)`}
            onPick={(id) =>
              tryEdit(() => {
                // Selected clips of the same kind as this one; titles and adjustment layers have no media.
                const pick = new Set(useSelection.getState().clips);
                const ids = view.tracks
                  .filter((t) => t.kind === found.trackKind)
                  .flatMap((t) => t.clips)
                  .filter((c) => (pick.has(c.id) || c.id === clip.id) && !c.title && !c.adjustment)
                  .map((c) => c.id);
                const n = session()?.replaceClipMedia(ids, id) ?? 0;
                useProject.setState({ notice: `Replaced the media of ${n} clip${n === 1 ? "" : "s"}` });
              })
            }
          />
        </label>
      ) : null}
      {title ? <TitleEditor key={clip.id} clipId={clip.id} style={title} onEdit={tryEdit} /> : null}
      {title && view ? <TextBehindRow view={view} clipId={clip.id} /> : null}
      {title && view ? <FollowRow view={view} clipId={clip.id} follow={clip.follow ?? ""} /> : null}
      <InspectorTabs />
      <InspectorGroup id="picture" title="Picture">
        {isVideo ? (
          <>
            <label className="inspector__row">
              <span>Opacity</span>
              <input
                type="range"
                min={0}
                max={100}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                onPointerUp={commitOpacity}
                onKeyUp={commitOpacity}
                onBlur={commitOpacity}
              />
              <output className="timecode">{opacity}%</output>
              <LevelKeyButtons clip={clip} level="opacity" state={opKeys} value={opacity * 10} onEdit={tryEdit} />
            </label>
            <label className="inspector__row">
              <span>Blend</span>
              <select value={clip.blend} onChange={(e) => tryEdit(() => session()?.setClipBlend(clip.id, e.target.value as BlendMode))}>
                {BLEND_MODES.map((m) => (
                  <option key={m} value={m}>
                    {BLEND_LABEL[m]}
                  </option>
                ))}
              </select>
            </label>
            {clip.adjustment ? null : <TransformEditor key={clip.id} clip={clip} onEdit={tryEdit} />}
            {clip.adjustment || title ? null : <FrameStyle clip={clip} />}
            {clip.adjustment ? null : (
              <label className="inspector__row" title="Smears the picture along its path while it moves (keyframes or a title animation), like a real camera shutter">
                <span>Motion blur</span>
                <select
                  aria-label="Motion blur"
                  value={String(clip.motionBlur ?? 0)}
                  onChange={(e) => tryEdit(() => session()?.setClipMotionBlur(clip.id, Number(e.target.value)))}
                >
                  {MOTION_BLUR.some(([v]) => v === (clip.motionBlur ?? 0)) ? null : <option value={String(clip.motionBlur)}>Custom</option>}
                  {MOTION_BLUR.map(([v, label]) => (
                    <option key={v} value={String(v)}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        ) : null}
        {isVideo && !title && !clip.adjustment && !clip.freeze ? (
          <div className="inspector__row">
            <span />
            <button type="button" className="btn" title="Hold the picture at the playhead for 2 seconds (Shift+F)" onClick={() => void import("../../shell/edit-shortcuts").then((m) => m.freezeAtPlayhead())}>
              Freeze frame at playhead
            </button>
          </div>
        ) : null}
        {isVideo && clip.mask ? (
          <div className="inspector__mask">
            <MaskControls clip={clip} />
          </div>
        ) : null}
      </InspectorGroup>
      <InspectorGroup id="sound" title="Sound">
        {isVideo && hasSound && !clip.freeze ? (
          <div className="inspector__row">
            <span />
            <button
              type="button"
              className="btn"
              title="Put this clip's sound on an audio track of its own, to move, trim or mix it separately (Ctrl+Shift+L)"
              onClick={() => void import("../../shell/edit-shortcuts").then((m) => m.detachSelectedAudio())}
            >
              Detach audio
            </button>
          </div>
        ) : null}
        {isVideo && clip.silent && media?.hasAudio ? (
          <p className="inspector__hint">
            {clip.link ? "Sound detached to an audio track and linked to this picture: they are picked and moved together (Ctrl+L to unlink)." : "Sound detached to an audio track. Undo to put it back."}
          </p>
        ) : null}
        {!isVideo && clip.link ? <p className="inspector__hint">Linked to its picture: they are picked and moved together (Ctrl+L to unlink).</p> : null}
        {hasSound && !clip.freeze && !clip.title ? (
          <label className="inspector__row" title="Mute this clip's sound; the picture still plays (Alt+M)">
            <span>Mute</span>
            <input type="checkbox" aria-label="Mute this clip's sound" checked={!!clip.muted} onChange={(e) => tryEdit(() => session()?.setClipsMuted([clip.id], e.target.checked))} />
          </label>
        ) : null}
        {hasSound ? (
          <label className="inspector__row">
            <span>Volume</span>
            <input
              type="range"
              min={-60}
              max={12}
              step={0.5}
              value={db}
              onChange={(e) => setDb(Number(e.target.value))}
              onPointerUp={commitDb}
              onKeyUp={commitDb}
              onBlur={commitDb}
              onDoubleClick={() => {
                setDb(0);
                commitLevel(clip, "volume", volKeys, 0, () => session()?.setClipVolume(clip.id, 0), tryEdit);
              }}
              title="Double-click to reset to 0 dB"
            />
            <output className="timecode">{formatDb(db)}</output>
            <LevelKeyButtons clip={clip} level="volume" state={volKeys} value={Math.round(db * 100)} onEdit={tryEdit} />
          </label>
        ) : null}
        {hasSound ? <NormaliseRow /> : null}
        {hasSound && !clip.freeze && !clip.title ? <EnhanceSpeechRow clip={clip} /> : null}
        {hasSound && !clip.freeze && !clip.title ? <SeparateSoundRow clip={clip} /> : null}
        {hasSound ? (
          <div className="inspector__row">
            <span>Pan</span>
            <PanSlider value={panKeys.value} label="Clip pan" onCommit={(p) => commitLevel(clip, "pan", panKeys, p, () => session()?.setClipPan(clip.id, p), tryEdit)} />
            <LevelKeyButtons clip={clip} level="pan" state={panKeys} value={panKeys.value} onEdit={tryEdit} />
          </div>
        ) : null}
        {hasSound ? (
          <label className="inspector__row" title="Change how the voice sounds: pitch it up or down, or give it a character">
            <span>Voice</span>
            <select aria-label="Voice effect" value={clip.voice ?? ""} onChange={(e) => tryEdit(() => session()?.setClipVoice(clip.id, e.target.value))}>
              <option value="">Natural</option>
              {VOICES.map((v) => (
                <option key={v.id} value={v.id} title={v.hint}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {hasSound ? (
          <div className="inspector__row inspector__row--sound">
            <span title="EQ and processing for this clip only, before the track's own">Clip sound</span>
            <FxPanel
              target={{ name: "Clip", ...clip.soundFx }}
              live={() => undefined}
              save={(eq, sw) => tryEdit(() => session()?.setClipSoundFx(clip.id, eq, sw))}
            />
          </div>
        ) : null}
      </InspectorGroup>
      <InspectorGroup id="fades" title="Fades and transition">
        <div className="inspector__row inspector__row--fades">
          <span>Fades</span>
          <label>
            In
            <input
              type="number"
              min={0}
              step={0.1}
              value={fadeIn}
              onChange={(e) => setFadeIn(e.target.value)}
              onBlur={commitFades}
              onKeyDown={(e) => e.key === "Enter" && commitFades()}
            />
          </label>
          <label>
            Out
            <input
              type="number"
              min={0}
              step={0.1}
              value={fadeOut}
              onChange={(e) => setFadeOut(e.target.value)}
              onBlur={commitFades}
              onKeyDown={(e) => e.key === "Enter" && commitFades()}
            />
          </label>
        </div>
        {isVideo ? (
          <label className="inspector__row">
            <span>Transition</span>
            <input
              type="number"
              min={0}
              step={0.1}
              value={dissolve}
              disabled={!found.afterCut}
              onChange={(e) => setDissolve(e.target.value)}
              onBlur={commitDissolve}
              onKeyDown={(e) => e.key === "Enter" && commitDissolve()}
              title={found.afterCut ? "Seconds of transition from the clip before" : "Needs a clip right before this one on the track"}
            />
          </label>
        ) : null}
        {isVideo && found.afterCut && (clip.dissolve ?? 0) > 0 ? (
          <label className="inspector__row">
            <span>Look</span>
            <select
              value={clip.dissolveKind ?? "cross"}
              onChange={(e) => tryEdit(() => session()?.setDissolveKind(clip.id, e.target.value as DissolveKind))}
            >
              <optgroup label="Blend">
                <option value="cross">Cross dissolve</option>
                <option value="black">Dip to black</option>
                <option value="white">Dip to white</option>
                <option value="zoom">Zoom in</option>
                <option value="blur">Blur dissolve</option>
                <option value="spin">Spin in</option>
                <option value="zoom-out">Zoom out</option>
                <option value="glitch">Glitch</option>
                <option value="iris">Circle reveal</option>
                <option value="flash">Flash</option>
                <option value="pixelate">Pixelate</option>
                <option value="door">Doors open</option>
                <option value="box">Box out</option>
                <option value="diamond">Diamond</option>
                <option value="heart">Heart</option>
              </optgroup>
              {(["wipe", "slide", "push", "whip"] as const).map((style) => (
                <optgroup key={style} label={MOVE_NAME[style]}>
                  {(["left", "right", "up", "down"] as const).map((dir) => (
                    <option key={dir} value={`${style}-${dir}`}>
                      {MOVE_NAME[style]} {dir}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <span />
          </label>
        ) : null}
        {isVideo && found.afterCut && (clip.dissolve ?? 0) > 0 ? (
          <div className="inspector__row">
            <span />
            <button
              type="button"
              className="btn btn--small"
              title={count > 1 ? "Give every cut among the selected clips this transition (one undo step)" : "Give every cut on this track this transition (one undo step)"}
              onClick={() =>
                tryEdit(() => {
                  const s = session();
                  if (!s || !view) return;
                  const cuts = cutsFor(view, clip.id, useSelection.getState().clips, clip.dissolve ?? 0);
                  s.setTransitions(cuts.map((x) => ({ clip: x.clip, length: x.length, kind: clip.dissolveKind ?? "cross" })));
                  useProject.setState({ notice: `Transition on ${cuts.length} cut${cuts.length === 1 ? "" : "s"}` });
                })
              }
            >
              {count > 1 ? "Apply to selected cuts" : "Apply to every cut on the track"}
            </button>
          </div>
        ) : null}
        <p className="inspector__hint">
          Fades and dissolves are in seconds.
          {isVideo ? " A dissolve blends in from the clip just before this one." : ""}
          {isVideo ? " Picture fades through black, or into the track below." : ""}
          {hasSound ? " Sound fades with it." : ""}
        </p>
      </InspectorGroup>
      <InspectorGroup id="speed" title="Speed and direction">
        {clip.freeze ? (
          <p className="inspector__hint">
            {media?.still ? "Picture" : "Freeze frame"}: holds one picture, without sound. Trim its end to hold it longer or shorter.
          </p>
        ) : title || clip.adjustment ? null : (
          <>
            <SpeedRow key={clip.id} clipId={clip.id} speed={clip.speed ?? 1000} onEdit={tryEdit} />
            <div className="inspector__row">
              <span>Ramp</span>
              <select
                aria-label="Speed ramp"
                value=""
                title="Cuts the clip into short parts that change speed smoothly. Undo puts it back."
                onChange={(e) => {
                  const ramp = RAMPS.find((r) => r.id === e.target.value);
                  if (ramp) tryEdit(() => useProject.getState().session?.speedRamp(clip.id, rampSpeeds(ramp, clip.speed ?? 1000)));
                }}
              >
                <option value="">Add a speed ramp…</option>
                {RAMPS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        {!title && !clip.freeze && media && !media.still ? (
          <div className="inspector__row">
            <span>Direction</span>
            <label className="inspector__check" title="Play the clip backwards, picture and sound">
              <input
                type="checkbox"
                checked={!!clip.reversed}
                onChange={(e) => {
                  const on = e.target.checked;
                  tryEdit(() => session()?.setClipReversed(clip.id, on));
                }}
              />
              Play backwards
            </label>
          </div>
        ) : null}
        {isVideo && !title && !clip.freeze && !clip.adjustment && media && !media.still ? (
          <div className="inspector__row">
            <span>Boomerang</span>
            <select
              aria-label="Boomerang"
              title="Adds copies right after the clip that play backwards and forwards in turn, so the motion swings to and fro. Later clips move to make room."
              value=""
              onChange={(e) => {
                const bounces = Number(e.target.value);
                if (bounces) tryEdit(() => session()?.boomerang(clip.id, bounces));
              }}
            >
              <option value="">Add…</option>
              <option value="1">Back once</option>
              <option value="2">Back and forth</option>
              <option value="4">Back and forth twice</option>
            </select>
          </div>
        ) : null}
        {hasSound && !clip.freeze && (clip.speed ?? 1000) !== 1000 ? (
          <div className="inspector__row">
            <span>Pitch</span>
            <label className="inspector__check">
              <input
                type="checkbox"
                checked={clip.keepPitch !== false}
                onChange={(e) => {
                  const keep = e.target.checked;
                  tryEdit(() => session()?.setClipKeepPitch(clip.id, keep));
                }}
              />
              Keep the original pitch
            </label>
          </div>
        ) : null}
        {isVideo && !clip.freeze && !clip.title && !clip.adjustment ? (
          <div className="inspector__row">
            <span>Stop motion</span>
            <select
              aria-label="Stop motion"
              title="Moves the clip in steps, like hand-animated stop motion. Applies to every selected clip."
              value={clip.stopFps ?? 0}
              onChange={(e) => setStopMotion(clip.id, Number(e.target.value))}
            >
              {STOP_MOTION_RATES.map((fps) => (
                <option key={fps} value={fps}>
                  {fps ? `${fps} pictures a second` : "Off (smooth)"}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {isVideo && !clip.title && !clip.adjustment ? (
          <div className="inspector__row">
            <span>Flip</span>
            <span className="inspector__flip">
              <button
                type="button"
                aria-pressed={((clip.flip ?? 0) & FLIP_HORIZONTAL) !== 0}
                title="Mirror the picture left to right. Applies to every selected clip."
                onClick={() => toggleFlip(clip.id, FLIP_HORIZONTAL)}
              >
                ↔ Mirror
              </button>
              <button
                type="button"
                aria-pressed={((clip.flip ?? 0) & FLIP_VERTICAL) !== 0}
                title="Turn the picture upside down. Applies to every selected clip."
                onClick={() => toggleFlip(clip.id, FLIP_VERTICAL)}
              >
                ↕ Upside down
              </button>
            </span>
          </div>
        ) : null}
        {isVideo && !clip.freeze && !clip.title && !clip.adjustment && !clip.reversed && (clip.speed ?? 1000) < 1000 ? (
          <div className="inspector__row">
            <span>Slow motion</span>
            <select
              aria-label="Slow motion frames"
              title="How the frames between real ones are made on export. Smooth uses RIFE, which comes with the app."
              value={clip.interpolate ? "ai" : clip.frameBlend ? "blend" : "repeat"}
              onChange={(e) => {
                const mode = e.target.value as SlowFrames;
                tryEdit(() => session()?.setClipSlowFrames(clip.id, mode));
              }}
            >
              <option value="repeat">Repeat frames</option>
              <option value="blend">Blend frames</option>
              <option value="ai">Smooth with AI (on export)</option>
            </select>
          </div>
        ) : null}
      </InspectorGroup>
      <InspectorGroup id="smart" title="Smart tools">
        {isVideo && !title && !clip.freeze && media && !media.still ? <SceneCutsButton /> : null}
        {isVideo && !title && !clip.freeze && media && !media.still ? <AutoZoomButton /> : null}
        {isVideo && hasSound && !clip.freeze && view ? <SoundCuts view={view} clip={clip} onEdit={tryEdit} /> : null}
        {media?.hasAudio && !clip.freeze ? <BeatButtons /> : null}
        {!isVideo && media?.hasAudio && !clip.freeze && !clip.reversed && (clip.speed ?? 1000) === 1000 ? <FitMusicButton /> : null}
        {isVideo && !clip.adjustment && !clip.reversed && (view?.beats ?? []).length ? <BeatPulse clip={clip} beats={view!.beats!} fps={view!.fpsNum / view!.fpsDen} onEdit={tryEdit} /> : null}
        {isVideo && !clip.adjustment && view && (view.beats ?? []).length ? <BeatCuts view={view} clip={clip} onEdit={tryEdit} /> : null}
        {isVideo && view && !clip.title && !clip.adjustment && media?.hasVideo && !media.still ? (
          <CutoutRow view={view} clip={clip} onEdit={(kind) => tryEdit(() => session()?.setClipCutout(clip.id, kind))} />
        ) : null}
        {isVideo && view && !clip.title && !clip.adjustment && media?.hasVideo && !media.still ? (
          <FaceBlurRow view={view} clip={clip} onEdit={(amount) => tryEdit(() => session()?.setClipFaceBlur(clip.id, amount))} />
        ) : null}
        {isVideo && !clip.title && !clip.adjustment && media?.hasVideo ? (
          <div className="inspector__row">
            <span>Upscale</span>
            <label className="inspector__check" title="Real-ESRGAN, downloaded on first use (about 5 MB). Only clips smaller than the frame change.">
              <input
                type="checkbox"
                checked={!!clip.upscale}
                onChange={(e) => {
                  const on = e.target.checked;
                  tryEdit(() => session()?.setClipUpscale(clip.id, on));
                }}
              />
              Sharpen small footage with AI (applied on export)
            </label>
          </div>
        ) : null}
        {isVideo && media?.still && !clip.title ? <SlowZoomButton /> : null}
        {view && canBlurPart(view, clip) && !clip.mask ? (
          <div className="inspector__row">
            <span>Privacy</span>
            <button type="button" className="btn" title="Blur a box of the picture (a number plate, a screen) on a copy above this clip; move it and make it follow its subject (one undo step)" onClick={() => blurPart(clip.id)}>
              Blur a part…
            </button>
          </div>
        ) : null}
        {view && canSpotlight(view, clip) && !clip.mask ? (
          <div className="inspector__row">
            <span>Spotlight</span>
            <button type="button" className="btn" title="Darken everything but a soft oval, on a copy above this clip; move the oval and make it follow its subject (one undo step)" onClick={() => spotlight(clip.id)}>
              Spotlight a part…
            </button>
          </div>
        ) : null}
        {hasSound && !clip.freeze && !clip.silent ? <PauseButton /> : null}
        {isVideo && hasSound && media?.hasVideo && !media.still && !clip.freeze ? <JumpZoomButton /> : null}
        {hasSound && !clip.freeze && !clip.silent && !clip.reversed ? <CaptionButton /> : null}
        {hasSound && !clip.freeze && !clip.silent ? <HighlightButton /> : null}
      </InspectorGroup>
    </div>
  );
}

/** Text commits on blur (one undo step per edit); the rest commit on change. */
const MOVE_NAME = { wipe: "Wipe", slide: "Slide", push: "Push", whip: "Whip pan" } as const;

const WEIGHT_NAME: Record<number, string> = { 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black" };

/** One-click looks; each sets size, place and look together. */
/** Brand amber: where a new gradient fades to. */
const GRADIENT_DEFAULT = "#f0a63a";

export const TITLE_PRESETS: { label: string; hint: string; style: Partial<TitleStyle> }[] = [
  { label: "Headline", hint: "Big and bold in the middle", style: { size: 150, weight: 800, align: "center", x: 500, y: 500, backdrop: false, outline: 0 } },
  { label: "Lower third", hint: "Name strip at the bottom left", style: { size: 60, weight: 600, align: "left", x: 80, y: 840, backdrop: true, outline: 0 } },
  { label: "Subtitle", hint: "Readable captions at the bottom", style: { size: 52, weight: 500, align: "center", x: 500, y: 900, backdrop: false, outline: 4 } },
  { label: "Top", hint: "Centred near the top", style: { align: "center", x: 500, y: 150 } },
  { label: "Credits", hint: "Rolls up the screen over the clip, for the end (one name per line)", style: { size: 54, weight: 500, align: "center", x: 500, y: 500, backdrop: false, outline: 0, animation: "roll" } },
  { label: "Ticker", hint: "News-style text crawling along the bottom over the clip (lines run one after another)", style: { size: 48, weight: 600, align: "left", x: 0, y: 930, backdrop: true, outline: 0, animation: "crawl" } },
  { label: "Neon", hint: "Glowing sign letters in hot pink", style: { size: 140, weight: 700, align: "center", x: 500, y: 500, backdrop: false, outline: 0, shadow: 0, color: "#ff4fd8", color2: "", glow: 80 } },
];

/** The title just added: its text box takes the focus with the text selected, ready to type over. */
let typeInto: string | null = null;
export function focusTitleText(clipId: string): void {
  typeInto = clipId;
}

function TitleEditor({ clipId, style, onEdit }: { clipId: string; style: TitleStyle; onEdit: (fn: () => void) => void }) {
  const textBox = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (typeInto !== clipId) return;
    typeInto = null;
    textBox.current?.focus();
    textBox.current?.select();
  }, [clipId]);
  const [text, setText] = useState(style.text);
  const [size, setSize] = useState(style.size);
  useEffect(() => setText(style.text), [style.text]);
  useEffect(() => setSize(style.size), [style.size]);
  const commit = (patch: Partial<TitleStyle>) => {
    const next = { ...style, ...patch };
    if (JSON.stringify(next) !== JSON.stringify(style)) onEdit(() => useProject.getState().session?.setTitle(clipId, next));
  };
  const look = titleLook(style);
  // Keep the text's anchor sensible when the alignment changes.
  const alignTo = (align: "left" | "center" | "right") => commit({ align, x: align === "left" ? 80 : align === "right" ? 920 : 500 });
  return (
    <>
      <label className="inspector__row inspector__row--text">
        <span>Text</span>
        <textarea ref={textBox} rows={2} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => commit({ text })} />
      </label>
      <EmojiPicker
        onPick={(emoji) => {
          const box = textBox.current;
          const next = insertEmoji(text, emoji, box?.selectionStart ?? text.length, box?.selectionEnd ?? text.length);
          setText(next.text);
          commit({ text: next.text });
          requestAnimationFrame(() => {
            box?.focus();
            box?.setSelectionRange(next.caret, next.caret);
          });
        }}
      />
      <p className="inspector__hint" title={TITLE_TOKENS.map((t) => `${t.token}: ${t.hint}`).join("\n")}>
        Live text: {TITLE_TOKENS.map((t) => t.token).join(" ")}
      </p>
      <label className="inspector__row">
        <span>Size</span>
        <input
          type="range"
          min={16}
          max={300}
          value={size}
          onChange={(e) => setSize(Number(e.target.value))}
          onPointerUp={() => commit({ size })}
          onKeyUp={() => commit({ size })}
        />
        <output className="timecode">{size}px</output>
      </label>
      <div className="inspector__row">
        <span>Colour</span>
        <input type="color" list={COLOUR_LIST_ID} aria-label="Title colour" value={style.color} onChange={(e) => commit({ color: e.target.value })} /> <ColourDropper label="title colour" onPick={(hex) => commit({ color: hex })} />
        <BrandColours colour={style.color} onPick={(color) => commit({ color })} />
      </div>
      <div className="inspector__row">
        <span>Gradient</span>
        <span className="title-fx">
          <input
            type="checkbox"
            aria-label="Gradient fill"
            checked={!!style.color2}
            onChange={(e) => commit({ color2: e.target.checked ? (style.color2 || GRADIENT_DEFAULT) : "" })}
          />
          {style.color2 ? (
                <>
                  <input type="color" list={COLOUR_LIST_ID} aria-label="Gradient colour" title="The colour the letters fade to at the bottom" value={style.color2} onChange={(e) => commit({ color2: e.target.value })} /> <ColourDropper label="gradient colour" onPick={(hex) => commit({ color2: hex })} />
                </>
              ) : null}
        </span>
        <span />
      </div>
      <div className="inspector__row inspector__row--wide">
        <span>Style</span>
        <div className="inspector__buttons">
          {TITLE_PRESETS.map((p) => (
            <button key={p.label} type="button" className="btn" title={p.hint} onClick={() => commit(p.style)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <BrandStyles style={style} apply={commit} />
      <label className="inspector__row">
        <span>Font</span>
        <select value={look.font} onChange={(e) => commit({ font: e.target.value as "sans" | "serif" | "mono" })}>
          <option value="sans">Sans (Space Grotesk)</option>
          <option value="serif">Serif</option>
          <option value="mono">Mono (JetBrains Mono)</option>
        </select>
        <span />
      </label>
      <label className="inspector__row">
        <span>Weight</span>
        <select value={look.weight} onChange={(e) => commit({ weight: Number(e.target.value) })}>
          {[300, 400, 500, 600, 700, 800, 900].map((w) => (
            <option key={w} value={w}>
              {WEIGHT_NAME[w]}
            </option>
          ))}
        </select>
        <span />
      </label>
      <div className="inspector__row">
        <span>Align</span>
        <div className="inspector__buttons">
          {(["left", "center", "right"] as const).map((a) => (
            <button key={a} type="button" className="btn" aria-pressed={look.align === a} onClick={() => alignTo(a)}>
              {a === "left" ? "Left" : a === "center" ? "Centre" : "Right"}
            </button>
          ))}
        </div>
      </div>
      <label className="inspector__row">
        <span>Outline</span>
        <input type="range" min={0} max={20} value={look.outline} onChange={(e) => commit({ outline: Number(e.target.value) })} />
        <output className="timecode">{look.outline}px</output>
      </label>
      {look.outline > 0 ? (
        <div className="inspector__row">
          <span>Outline colour</span>
          <input type="color" list={COLOUR_LIST_ID} aria-label="Outline colour" value={style.outlineColor ?? "#000000"} onChange={(e) => commit({ outlineColor: e.target.value })} /> <ColourDropper label="outline colour" onPick={(hex) => commit({ outlineColor: hex })} />
          <span />
        </div>
      ) : null}
      {!style.backdrop ? (
        <label className="inspector__row">
          <span>Shadow</span>
          <input type="range" min={0} max={100} step={5} aria-label="Shadow" value={shadowOf(style)} onChange={(e) => commit({ shadow: Number(e.target.value) })} />
          <output className="timecode">{shadowOf(style)}%</output>
        </label>
      ) : null}
      {style.text.trim() ? (
        <label className="inspector__row">
          <span>Neon glow</span>
          <input type="range" min={0} max={100} step={5} aria-label="Neon glow" title="A glow around the letters in their own colour" value={Math.round(glowOf(style) * 100)} onChange={(e) => commit({ glow: Number(e.target.value) })} />
          <output className="timecode">{Math.round(glowOf(style) * 100)}%</output>
        </label>
      ) : null}
      <ShapeControls style={style} commit={commit} />
      <ParticleControls style={style} commit={commit} />
      <VisualControls style={style} commit={commit} />
      <label className="inspector__row">
        <span>Path</span>
        <select
          value={style.path ?? "none"}
          aria-label="Text path"
          title="The line the text sits on"
          onChange={(e) => {
            const path = e.target.value as TitlePath;
            // A ring is as tall as it is wide: start it in the middle of the frame.
            commit({ path, bend: path === "none" || path === "circle" ? 0 : style.bend || 50, ...(path === "circle" ? { x: 500, y: 500 } : {}) });
          }}
        >
          <option value="none">Straight</option>
          <option value="arc">Arc</option>
          <option value="wave">Wave</option>
          <option value="circle">Circle</option>
        </select>
      </label>
      {style.path && style.path !== "none" ? (
        <label className="inspector__row" title={style.path === "circle" ? "Turns the ring" : style.path === "arc" ? "Up bulges, down sags like a smile" : "Height of the wave"}>
          <span>{style.path === "circle" ? "Turn" : "Bend"}</span>
          <input type="range" min={-100} max={100} step={5} aria-label="Bend" value={style.bend ?? 0} onChange={(e) => commit({ bend: Number(e.target.value) })} />
          <output className="timecode">{style.bend ?? 0}</output>
        </label>
      ) : null}
      <label className="inspector__row">
        <span>Animate</span>
        <select value={style.animation ?? "none"} onChange={(e) => commit({ animation: e.target.value as TitleAnimation })}>
          <option value="none">None</option>
          <option value="fade">Fade on and off</option>
          <option value="rise">Rise up</option>
          <option value="pop">Pop</option>
          <option value="bounce">Bounce in</option>
          <option value="slide">Slide in from the left</option>
          <option value="wiggle">Wiggle (keeps moving)</option>
          <option value="marker">Highlighter (a marker sweeps behind)</option>
          <option value="scramble">Decode (letters scramble, then lock in)</option>
          <option value="spin">Spin in</option>
          <option value="zoom">Zoom in from big</option>
          <option value="flicker">Flicker on (like a neon sign)</option>
          <option value="type">Type on</option>
          <option value="letters">Letter by letter (rise and fade)</option>
          <option value="words">Word by word</option>
          <option value="karaoke">Karaoke (spoken word lit up)</option>
          <option value="roll">Roll up (credits)</option>
          <option value="crawl">News ticker (crawls right to left)</option>
        </select>
        <span />
      </label>
      <label className="inspector__row">
        <span>Box</span>
        <input type="checkbox" checked={style.backdrop} onChange={(e) => commit({ backdrop: e.target.checked })} />
        <span />
      </label>
      <RestyleCaptions clipId={clipId} style={style} onEdit={onEdit} />
    </>
  );
}

/** For caption tracks: give every title on the track this one's look, keeping each one's words. */
function RestyleCaptions({ clipId, style, onEdit }: { clipId: string; style: TitleStyle; onEdit: (fn: () => void) => void }) {
  const view = useProjectView();
  const track = view?.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  const others = (track?.clips.filter((c) => c.title).length ?? 0) - 1;
  if (others < 1) return null;
  return (
    <div className="inspector__row">
      <span />
      <button
        type="button"
        className="btn"
        title="Font, size, colour, position, box and animation go to every title on this track; each keeps its own words. One undo puts them back."
        onClick={() =>
          onEdit(() => {
            const n = useProject.getState().session?.restyleTitlesLike(clipId, style) ?? 0;
            useProject.setState({ notice: n ? `Restyled ${n} caption${n === 1 ? "" : "s"} on ${track!.name}` : "Every caption on this track already looks like this" });
          })
        }
      >
        Use this look for all {others + 1} captions
      </button>
    </div>
  );
}

const SPEED_PRESETS = [25, 50, 75, 100, 150, 200, 400, 800];

/**
 * Clip speed in percent. The clip keeps the media it plays, so it gets
 * shorter or longer and later clips on its track move with it. Sound
 * keeps its pitch unless the clip asks for the tape effect.
 */
/**
 * J and L cuts (split edits) at this clip's cuts: the sound changes a little
 * before or after the picture. Shown when a neighbouring clip with sound
 * touches this one.
 */
function SoundCuts({ view, clip, onEdit }: { view: ProjectView; clip: ClipView; onEdit: (fn: () => void) => void }) {
  const [secs, setSecs] = useState<number>(1);
  const { before, after } = neighbours(view, clip);
  const into = before ? splitLimits(view, before, clip) : { j: 0, l: 0 };
  const out = after ? splitLimits(view, clip, after) : { j: 0, l: 0 };
  if (!into.j && !out.l) return null;
  const run = (left: ClipView, right: ClipView, kind: SplitKind) =>
    onEdit(() => {
      useProject.getState().session?.splitEdit(left.id, right.id, splitOffset(kind, secs));
      useProject.setState({ notice: kind === "j" ? `J cut: the sound comes in ${secs} s early` : `L cut: the sound runs on ${secs} s` });
    });
  return (
    <div className="inspector__row">
      <span>Sound cut</span>
      <div className="grade__actions">
        <select aria-label="Sound cut length" value={secs} onChange={(e) => setSecs(Number(e.target.value))}>
          {SPLIT_STEPS.map((s) => (
            <option key={s} value={s}>
              {s} s
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn"
          disabled={!before || into.j < secs}
          title="J cut: this clip's sound starts under the end of the clip before it (both sounds go on an audio track)"
          onClick={() => before && run(before, clip, "j")}
        >
          J cut in
        </button>
        <button
          type="button"
          className="btn"
          disabled={!after || out.l < secs}
          title="L cut: this clip's sound runs on under the start of the next clip (both sounds go on an audio track)"
          onClick={() => after && run(clip, after, "l")}
        >
          L cut out
        </button>
      </div>
    </div>
  );
}

function SpeedRow({ clipId, speed, onEdit }: { clipId: string; speed: number; onEdit: (fn: () => void) => void }) {
  const [text, setText] = useState(String(speed / 10));
  useEffect(() => setText(String(speed / 10)), [speed]);
  const commit = (pct: number) => {
    const next = Math.round(pct * 10);
    if (!Number.isFinite(next) || next === speed) {
      setText(String(speed / 10));
      return;
    }
    if (next < 100 || next > 10000) {
      useProject.setState({ notice: "Speed must be 10% to 1000%" });
      setText(String(speed / 10));
      return;
    }
    onEdit(() => useProject.getState().session?.setClipSpeed(clipId, next));
  };
  return (
    <div className="inspector__row inspector__row--speed">
      <span>Speed</span>
      <input
        type="number"
        aria-label="Speed in percent"
        min={10}
        max={1000}
        step={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => commit(Number(text))}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(Number(text));
        }}
      />
      <select aria-label="Speed presets" value="" onChange={(e) => e.target.value && commit(Number(e.target.value))}>
        <option value="">%</option>
        {SPEED_PRESETS.map((p) => (
          <option key={p} value={p}>
            {p}%
          </option>
        ))}
      </select>
    </div>
  );
}

/** Glide in on where a screen recording changes (typing, menus, clicks). */
function AutoZoomButton() {
  const { busy, progress } = useAutoZoom();
  return (
    <div className="inspector__row">
      <span />
      <button
        type="button"
        className="btn"
        disabled={busy}
        title="For screen recordings: zooms in where the screen changes (typing, menus, clicks) and back out when the action moves on. Adjust the zooms on the Motion page; one undo step."
        onClick={() => void autoZoomSelected()}
      >
        {busy ? `Finding the action… ${Math.round(progress * 100)}%` : "Auto zoom on the action"}
      </button>
    </div>
  );
}

/** Find the shots in the selected clip and cut it at each one. */
function SceneCutsButton() {
  const { busy, progress } = useSceneCuts();
  return (
    <>
    <div className="inspector__row">
      <span />
      <button
        type="button"
        className="btn"
        disabled={busy}
        title="Look through the clip for changes of shot and split it at each one (one undo step)"
        onClick={() => void splitSelectedAtSceneCuts()}
      >
        {busy ? `Finding cuts… ${Math.round(progress * 100)}%` : "Split at scene cuts"}
      </button>
    </div>
    {busy ? null : (
      <div className="inspector__row">
        <span />
        <button type="button" className="btn" title="Look through the clip for changes of shot and put a marker at each one; the clip stays whole" onClick={() => void markSelectedSceneCuts()}>
          Mark scene cuts
        </button>
      </div>
    )}
    </>
  );
}

/** Cut the pauses out of the selected clip's speech. */
function SyncButton() {
  const { busy } = useSync();
  return (
    <div className="inspector__row">
      <span>Sync</span>
      <button
        type="button"
        className="btn"
        disabled={busy}
        title="Line up the selected clips by matching their sound, such as a camera and a separate microphone. The first clip you picked stays put (one undo step)"
        onClick={() => void syncSelectedBySound()}
      >
        {busy ? "Listening…" : "Sync by sound"}
      </button>
      <button type="button" className="btn" title="Cut between the selected camera clips live while playing: press 1-9 or click an angle" onClick={openMulticam}>
        Multicam…
      </button>
    </div>
  );
}

function HighlightButton() {
  const { busy } = useHighlights();
  return (
    <div className="inspector__row">
      <span>Highlights</span>
      <button
        type="button"
        className="btn"
        disabled={busy}
        title="Listen for the liveliest stretches (cheers, laughter, action, the music kicking in) and put a marker at the start of each, best first"
        onClick={() => void markHighlightsOfSelected()}
      >
        {busy ? "Listening…" : "Find highlights"}
      </button>
    </div>
  );
}

function CaptionButton() {
  return (
    <div className="inspector__row">
      <span>Captions</span>
      <button type="button" className="btn" title="Turn this clip's speech into captions on a new track (runs on this device)" onClick={() => openAutoCaptions("selection")}>
        Auto captions…
      </button>
    </div>
  );
}

function PauseButton() {
  const { busy } = useSilences();
  return (
    <div className="inspector__row">
      <span>Pauses</span>
      <div className="inspector__buttons">
        <button
          type="button"
          className="btn"
          disabled={busy}
          title="Find gaps in the speech longer than 0.6 s and cut them out, closing up the clip (one undo step)"
          onClick={() => void removePausesFromSelected()}
        >
          {busy ? "Listening…" : "Remove pauses"}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          title={`Play gaps in the speech longer than 0.6 s ${PAUSE_SPEED / 1000}× faster instead of cutting them: a quicker pace that keeps every moment (one undo step)`}
          onClick={() => void speedUpPausesInSelected()}
        >
          Speed up
        </button>
      </div>
    </div>
  );
}

function SlowZoomButton() {
  return (
    <div className="inspector__row">
      <span>Photos</span>
      <button
        type="button"
        className="btn"
        title="Each selected photo drifts slowly in or out over its time on screen, alternating from photo to photo (one undo step)"
        onClick={() => slowZoomPhotos()}
      >
        Slow zoom
      </button>
    </div>
  );
}

function LogoRow() {
  const { corner, busy } = useLogo();
  const view = useProjectView();
  const hasClips = !!view?.tracks.some((t) => t.clips.length);
  return (
    <div className="logo-row">
      <strong>Logo</strong>
      <div className="inspector__row">
        <span>Corner</span>
        <select aria-label="Logo corner" value={corner} onChange={(e) => useLogo.setState({ corner: e.target.value as LogoCorner })}>
          <option value="top-right">Top right</option>
          <option value="top-left">Top left</option>
          <option value="bottom-right">Bottom right</option>
          <option value="bottom-left">Bottom left</option>
        </select>
      </div>
      <button type="button" className="btn" disabled={busy || !hasClips} title="Put an image (PNG, WebP, SVG or JPEG) over the whole video, small in a corner, on its own top track" onClick={() => void addLogo()}>
        {busy ? "Adding…" : "Add a logo…"}
      </button>
    </div>
  );
}

function FitMusicButton() {
  const { busy } = useMusicFit();
  return (
    <div className="inspector__row">
      <span>Fit music</span>
      <button
        type="button"
        className="btn"
        disabled={busy}
        title="Cut or repeat part of the song on the beat so it ends with the picture, keeping its opening and ending (one undo step)"
        onClick={() => void fitMusicToVideo()}
      >
        {busy ? "Listening…" : "End with the video"}
      </button>
    </div>
  );
}

function JumpZoomButton() {
  return (
    <div className="inspector__row">
      <span>Jump cuts</span>
      <button
        type="button"
        className="btn"
        title="Push every other piece of a cut-up talking clip in to 115%, keeping the face in place, so each cut looks like a new shot (one undo step)"
        onClick={() => void zoomJumpCuts()}
      >
        Zoom every other cut
      </button>
    </div>
  );
}

/** Make the clip kick on every beat on the ruler (transform keyframes, one undo step). */
function BeatPulse({ clip, beats, fps, onEdit }: { clip: ClipView; beats: number[]; fps: number; onEdit: (fn: () => void) => void }) {
  const n = beatsIn(clip, beats);
  return (
    <div className="inspector__row">
      <span>On beats</span>
      <select
        aria-label="Move on the beat"
        value=""
        disabled={!n}
        title={n ? `Keyframes that kick on the ${n} beat${n === 1 ? "" : "s"} under this clip, on top of its own movement` : "No beats fall inside this clip"}
        onChange={(e) => {
          const style = PULSE_STYLES.find((p) => p.id === e.target.value);
          if (!style) return;
          onEdit(() => {
            useProject.getState().session?.setTransformKeys(clip.id, pulseKeys(clip, beats, style.id, 1, fps), `Beat ${style.label.toLowerCase()}`);
            useProject.setState({ notice: `${style.label} on ${n} beat${n === 1 ? "" : "s"}` });
          });
        }}
      >
        <option value="">{n ? `Move on ${n} beat${n === 1 ? "" : "s"}…` : "No beats in this clip"}</option>
        {PULSE_STYLES.map((p) => (
          <option key={p.id} value={p.id} title={p.hint}>
            {p.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Cut to the beat: the selected clips (or this one and every later clip on
 * its track) each start on a beat and last a set number of beats.
 */
function BeatCuts({ view, clip, onEdit }: { view: ProjectView; clip: ClipView; onEdit: (fn: () => void) => void }) {
  const selected = useSelection((s) => s.clips);
  const clips = beatCutClips(view, clip, selected);
  const what = selected.length > 1 ? `the ${clips.length} selected clips` : clips.length > 1 ? `this clip and the ${clips.length - 1} after it` : "this clip";
  return (
    <div className="inspector__row">
      <span>Cut to beat</span>
      <select
        aria-label="Cut to the beat"
        value=""
        title={`Line up ${what} so each starts on a beat of the ruler and lasts the beats you choose (one undo step)`}
        onChange={(e) => {
          const every = Number(e.target.value);
          if (!every) return;
          const plan = beatCutPlan(clips, view.beats ?? [], every);
          if (!plan.length) {
            useProject.setState({ notice: "No beat on the ruler after this clip starts" });
            return;
          }
          onEdit(() => {
            useProject.getState().session?.retimeClips(plan, "Cut to the beat");
            useProject.setState({ notice: `Cut ${plan.length} clip${plan.length === 1 ? "" : "s"} to the beat` });
          });
        }}
      >
        <option value="">Line up {clips.length > 1 ? `${clips.length} clips` : "this clip"}…</option>
        {BEAT_STEPS.map((s) => (
          <option key={s.every} value={s.every}>
            {s.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Find the beat of the selected clip's music, or clear the beats. */
function BeatButtons() {
  const { busy } = useBeats();
  const view = useProjectView();
  const any = (view?.beats ?? []).length > 0;
  return (
    <div className="inspector__row">
      <span>Beats</span>
      <button type="button" className="btn" disabled={busy} title="Find the beat of this clip's music and mark it on the ruler; clip edges then snap to it (B)" onClick={() => void markBeatsOfSelected()}>
        {busy ? "Listening…" : "Mark beats"}
      </button>
      {any ? (
        <button type="button" className="btn" title="Remove every beat from the ruler" onClick={clearBeats}>
          Clear
        </button>
      ) : null}
    </div>
  );
}

const BAR_RATIOS: { ratio: number; label: string }[] = [
  { ratio: 2.76, label: "2.76:1 (ultra wide)" },
  { ratio: 2.39, label: "2.39:1 (cinema scope)" },
  { ratio: 2, label: "2:1" },
  { ratio: 1.85, label: "1.85:1 (cinema flat)" },
];

/** Cinema bars: the picture shape they leave and their colour. */
function BarsControls({ style, commit }: { style: TitleStyle; commit: (patch: Partial<TitleStyle>) => void }) {
  const view = useProjectView();
  const aspect = view ? view.width / view.height : 16 / 9;
  const current = BAR_RATIOS.find((r) => barsFor(r.ratio, aspect) === style.shapeH)?.ratio ?? 0;
  return (
    <>
      <label className="inspector__row" title="The picture shape the bars leave between them">
        <span>Picture</span>
        <select aria-label="Picture shape" value={current} onChange={(e) => commit({ shapeH: barsFor(Number(e.target.value), aspect) })}>
          {current === 0 ? <option value={0}>Custom</option> : null}
          {BAR_RATIOS.map((r) => (
            <option key={r.ratio} value={r.ratio} disabled={barsFor(r.ratio, aspect) === 0}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <label className="inspector__row">
        <span>Bar height</span>
        <input type="range" min={0} max={400} step={2} aria-label="Bar height" value={style.shapeH ?? 0} onChange={(e) => commit({ shapeH: Number(e.target.value) })} />
        <output className="timecode">{((style.shapeH ?? 0) / 10).toFixed(1)}%</output>
      </label>
      <label className="inspector__row">
        <span>Colour</span>
        <input type="color" list={COLOUR_LIST_ID} aria-label="Bar colour" value={style.shapeFill || "#000000"} onChange={(e) => commit({ shapeFill: e.target.value })} /> <ColourDropper label="bar colour" onPick={(hex) => commit({ shapeFill: hex })} />
      </label>
    </>
  );
}

/** A title's shape: kind, size, fill, edge and corners. */
function ShapeControls({ style, commit }: { style: TitleStyle; commit: (patch: Partial<TitleStyle>) => void }) {
  const shape = style.shape ?? "none";
  const fill = style.shapeFill ?? "#f0a63a";
  return (
    <>
      <label className="inspector__row">
        <span>Shape</span>
        <select value={shape} aria-label="Shape" title="A shape behind the text: a box for a lower third, a ring or arrow to point something out" onChange={(e) => commit({ shape: e.target.value as TitleShape })}>
          {(Object.keys(SHAPE_NAMES) as TitleShape[]).map((k) => (
            <option key={k} value={k}>
              {SHAPE_NAMES[k]}
            </option>
          ))}
        </select>
      </label>
      {shape === "bars" ? <BarsControls style={style} commit={commit} /> : null}
      {shape !== "none" && shape !== "bars" ? (
        <>
          <label className="inspector__row">
            <span>Width</span>
            <input type="range" min={10} max={1000} step={10} aria-label="Shape width" value={style.shapeW ?? 400} onChange={(e) => commit({ shapeW: Number(e.target.value) })} />
            <output className="timecode">{((style.shapeW ?? 400) / 10).toFixed(0)}%</output>
          </label>
          {shape !== "line" ? (
            <label className="inspector__row">
              <span>Height</span>
              <input type="range" min={10} max={1000} step={10} aria-label="Shape height" value={style.shapeH ?? 120} onChange={(e) => commit({ shapeH: Number(e.target.value) })} />
              <output className="timecode">{((style.shapeH ?? 120) / 10).toFixed(0)}%</output>
            </label>
          ) : null}
          {shape !== "line" ? (
            <div className="inspector__row">
              <span>Fill</span>
              <label className="title-fx">
                <input type="checkbox" aria-label="Shape fill" checked={!!fill} onChange={(e) => commit({ shapeFill: e.target.checked ? "#f0a63a" : "" })} />
                {fill ? (
                <>
                  <input type="color" list={COLOUR_LIST_ID} aria-label="Shape fill colour" value={fill} onChange={(e) => commit({ shapeFill: e.target.value })} /> <ColourDropper label="shape fill colour" onPick={(hex) => commit({ shapeFill: hex })} />
                </>
              ) : null}
              </label>
              <span />
            </div>
          ) : null}
          <label className="inspector__row">
            <span>{shape === "line" ? "Thickness" : "Edge"}</span>
            <input type="range" min={0} max={40} aria-label="Shape edge" value={style.shapeStroke ?? 0} onChange={(e) => commit({ shapeStroke: Number(e.target.value) })} />
            <output className="timecode">{style.shapeStroke ?? 0}px</output>
          </label>
          <div className="inspector__row">
            <span>{shape === "line" ? "Colour" : "Edge colour"}</span>
            <input type="color" list={COLOUR_LIST_ID} aria-label="Shape edge colour" value={style.shapeStrokeColor ?? "#ffffff"} onChange={(e) => commit({ shapeStrokeColor: e.target.value })} /> <ColourDropper label="shape edge colour" onPick={(hex) => commit({ shapeStrokeColor: hex })} />
            <span />
          </div>
          {shape === "rect" ? (
            <label className="inspector__row">
              <span>Corners</span>
              <input type="range" min={0} max={100} step={5} aria-label="Shape corners" value={style.radius ?? 0} onChange={(e) => commit({ radius: Number(e.target.value) })} />
              <output className="timecode">{style.radius ?? 0}%</output>
            </label>
          ) : null}
        </>
      ) : null}
    </>
  );
}

/** A title's particles: kind, how many and their colour. */
function ParticleControls({ style, commit }: { style: TitleStyle; commit: (patch: Partial<TitleStyle>) => void }) {
  const kind = style.particles ?? "none";
  const colour = style.particleColor ?? "";
  return (
    <>
      <label className="inspector__row">
        <span>Particles</span>
        <select value={kind} aria-label="Particles" title="Moving particles over the whole frame, behind the text" onChange={(e) => commit({ particles: e.target.value as TitleParticles })}>
          {(Object.keys(PARTICLE_NAMES) as TitleParticles[]).map((k) => (
            <option key={k} value={k}>
              {PARTICLE_NAMES[k]}
            </option>
          ))}
        </select>
      </label>
      {kind !== "none" ? (
        <>
          <label className="inspector__row">
            <span>Amount</span>
            <input type="range" min={1} max={500} aria-label="Particle amount" value={style.particleCount ?? 120} onChange={(e) => commit({ particleCount: Number(e.target.value) })} />
            <output className="timecode">{style.particleCount ?? 120}</output>
          </label>
          <div className="inspector__row">
            <span>Colour</span>
            <label className="title-fx" title="Off: the kind's own colours">
              <input type="checkbox" aria-label="One particle colour" checked={!!colour} onChange={(e) => commit({ particleColor: e.target.checked ? "#ffffff" : "" })} />
              {colour ? (
                <>
                  <input type="color" list={COLOUR_LIST_ID} aria-label="Particle colour" value={colour} onChange={(e) => commit({ particleColor: e.target.value })} /> <ColourDropper label="particle colour" onPick={(hex) => commit({ particleColor: hex })} />
                </>
              ) : null}
            </label>
            <span />
          </div>
        </>
      ) : null}
    </>
  );
}

function VisualControls({ style, commit }: { style: TitleStyle; commit: (patch: Partial<TitleStyle>) => void }) {
  const kind = style.visual ?? "none";
  const colour = style.visualColor ?? "";
  const ownBox = !style.shape || style.shape === "none";
  return (
    <>
      <label className="inspector__row">
        <span>Visualiser</span>
        <select
          value={kind}
          aria-label="Audio visualiser"
          title="Bars, a wave or a ring that move to the timeline's sound, drawn in the shape box"
          onChange={(e) => {
            const v = e.target.value as TitleVisual;
            commit(v !== "none" && ownBox && kind === "none" ? { visual: v, shapeW: Math.max(style.shapeW ?? 400, 600), shapeH: Math.max(style.shapeH ?? 120, 200) } : { visual: v });
          }}
        >
          <option value="none">None</option>
          {(Object.keys(VISUAL_NAMES) as Exclude<TitleVisual, "none">[]).map((k) => (
            <option key={k} value={k}>
              {VISUAL_NAMES[k]}
            </option>
          ))}
        </select>
      </label>
      {kind !== "none" ? (
        <>
          {ownBox ? (
            <>
              <label className="inspector__row">
                <span>Width</span>
                <input type="range" min={10} max={1000} step={10} aria-label="Visualiser width" value={style.shapeW ?? 400} onChange={(e) => commit({ shapeW: Number(e.target.value) })} />
                <output className="timecode">{((style.shapeW ?? 400) / 10).toFixed(0)}%</output>
              </label>
              <label className="inspector__row">
                <span>Height</span>
                <input type="range" min={10} max={1000} step={10} aria-label="Visualiser height" value={style.shapeH ?? 120} onChange={(e) => commit({ shapeH: Number(e.target.value) })} />
                <output className="timecode">{((style.shapeH ?? 120) / 10).toFixed(0)}%</output>
              </label>
            </>
          ) : null}
          <div className="inspector__row">
            <span>Colour</span>
            <label className="title-fx" title="Off: the text colour">
              <input type="checkbox" aria-label="Own visualiser colour" checked={!!colour} onChange={(e) => commit({ visualColor: e.target.checked ? "#f0a63a" : "" })} />
              {colour ? (
                <>
                  <input type="color" list={COLOUR_LIST_ID} aria-label="Visualiser colour" value={colour} onChange={(e) => commit({ visualColor: e.target.value })} /> <ColourDropper label="visualiser colour" onPick={(hex) => commit({ visualColor: hex })} />
                </>
              ) : null}
            </label>
            <span />
          </div>
        </>
      ) : null}
    </>
  );
}

/** Motion: make a title move with a masked (tracked) object in a video clip. */
function FollowRow({ view, clipId, follow }: { view: ProjectView; clipId: string; follow: string }) {
  const choices = followChoices(view, clipId);
  if (!choices.length && !follow) return null;
  return (
    <label className="inspector__row" title="The title moves with the mask of a video clip. Put a mask over the object on that clip and track it, then pick it here.">
      <span>Follow</span>
      <select aria-label="Follow object" value={follow} onChange={(e) => setFollow(clipId, e.target.value)}>
        <option value="">Stay put</option>
        {follow && !choices.some((c) => c.id === follow) ? <option value={follow}>A clip no longer under the title</option> : null}
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}
