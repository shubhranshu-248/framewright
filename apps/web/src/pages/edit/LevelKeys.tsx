import type { ClipView, Level } from "@framewright/engine-wasm";
import { usePlayback } from "../../player/playback-store";
import { levelAt, sourceAt } from "../../player/keyframes";
import { useProject, useProjectView } from "../../state/project";

const SECOND = 705_600_000;

export interface LevelKeyState {
  animated: boolean;
  count: number;
  /** The playhead is on the clip, so a key can be set. */
  inside: boolean;
  /** Media time under the playhead, snapped onto a key within half a frame. */
  at: number;
  keyHere: boolean;
  /** The value at the playhead: from the keys when animated, else the fixed one. */
  value: number;
}

/** Keyframe state of a clip's opacity or volume at the playhead. */
export function useLevelKeys(
  clip: ClipView | null,
  level: Level,
): LevelKeyState {
  const t = usePlayback((s) => s.t);
  const view = useProjectView();
  if (!clip)
    return {
      animated: false,
      count: 0,
      inside: false,
      at: 0,
      keyHere: false,
      value: 0,
    };
  const keys = (level === "opacity" ? clip.opacityKeys : clip.volumeKeys) ?? [];
  const fixed =
    level === "opacity" ? (clip.opacity ?? 1000) : (clip.volumeMb ?? 0);
  const fps = view ? view.fpsNum / view.fpsDen : 30;
  const inside =
    t >= clip.start / SECOND && t < (clip.start + clip.duration) / SECOND;
  const rawAt = sourceAt(clip, t);
  const halfFrame = (SECOND / fps / 2) * ((clip.speed ?? 1000) / 1000);
  const hit = keys.find((k) => Math.abs(k.at - rawAt) <= halfFrame);
  const at = hit ? hit.at : rawAt;
  const value = keys.length ? Math.round(levelAt(keys, at / SECOND)!) : fixed;
  return {
    animated: keys.length > 0,
    count: keys.length,
    inside,
    at,
    keyHere: !!hit,
    value,
  };
}

/**
 * Save a new opacity or volume: on the keyframe at the playhead when the
 * property is animated, otherwise as the clip's fixed value.
 */
export function commitLevel(
  clip: ClipView,
  level: Level,
  k: LevelKeyState,
  value: number,
  setFixed: () => void,
  onEdit: (fn: () => void) => void,
): void {
  if (value === k.value) return;
  if (!k.animated) return onEdit(setFixed);
  if (!k.inside) {
    useProject.setState({
      notice: "Move the playhead onto the clip to set a keyframe",
    });
    return;
  }
  onEdit(() =>
    useProject.getState().session?.setLevelKey(clip.id, level, k.at, value),
  );
}

/** ◆ toggles a keyframe at the playhead; a second button clears them all. */
export function LevelKeyButtons({
  clip,
  level,
  state: k,
  value,
  onEdit,
}: {
  clip: ClipView;
  level: Level;
  state: LevelKeyState;
  value: number;
  onEdit: (fn: () => void) => void;
}) {
  const session = () => useProject.getState().session;
  const name = level === "opacity" ? "opacity" : "volume";
  return (
    <span className="level-keys">
      <button
        type="button"
        className={`btn level-keys__key${k.keyHere ? " transform__key--on" : ""}`}
        disabled={!k.inside}
        aria-label={
          k.keyHere ? `Remove ${name} keyframe` : `Add ${name} keyframe`
        }
        title={
          k.keyHere
            ? `Remove the ${name} keyframe at the playhead`
            : `Add a ${name} keyframe at the playhead`
        }
        onClick={() =>
          onEdit(() =>
            k.keyHere
              ? session()?.deleteLevelKey(clip.id, level, k.at)
              : session()?.setLevelKey(clip.id, level, k.at, value),
          )
        }
      >
        ◆
      </button>
      {k.animated ? (
        <button
          type="button"
          className="btn level-keys__clear"
          aria-label={`Clear ${name} keyframes`}
          title={`${k.count} ${name} keyframe${k.count > 1 ? "s" : ""}. Click to remove them all.`}
          onClick={() =>
            onEdit(() => session()?.deleteLevelKey(clip.id, level))
          }
        >
          ×{k.count}
        </button>
      ) : null}
    </span>
  );
}
