import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { soundClipsOf } from "./normalise";

/** The engine's volume range, in millibels (-60 dB to +12 dB). */
export const GAIN_MIN_MB = -6000;
export const GAIN_MAX_MB = 1200;

export interface GainPlan {
  items: { clip: string; mb: number }[];
  /** Clips left alone because volume keyframes decide their level. */
  keyed: number;
  /** Clips already at the end of the range in the asked direction. */
  atLimit: number;
}

/** New volumes for `clips` raised (or lowered, for a negative step) by `stepDb`, kept inside the engine's range. */
export function gainPlan(clips: readonly Pick<ClipView, "id" | "volumeMb" | "volumeKeys">[], stepDb: number): GainPlan {
  const plan: GainPlan = { items: [], keyed: 0, atLimit: 0 };
  const step = Math.round(stepDb * 100);
  for (const c of clips) {
    if (c.volumeKeys?.length) {
      plan.keyed++;
      continue;
    }
    const now = c.volumeMb ?? 0;
    const mb = Math.max(GAIN_MIN_MB, Math.min(GAIN_MAX_MB, now + step));
    if (mb === now) plan.atLimit++;
    else plan.items.push({ clip: c.id, mb });
  }
  return plan;
}

/** "+3 dB", "-1.5 dB", "0 dB". */
export function dbText(mb: number): string {
  const db = Math.round(mb / 10) / 10;
  return `${db > 0 ? "+" : ""}${db} dB`;
}

/** The notice after a gain change: the new level when every changed clip shares it, otherwise how many moved. */
export function gainNotice(plan: GainPlan, stepDb: number): string {
  const skipped = plan.keyed ? ` (${plan.keyed} with volume keyframes left alone)` : "";
  if (!plan.items.length) {
    if (plan.atLimit) return `Already at ${stepDb > 0 ? "the loudest, +12 dB" : "the quietest, -60 dB"}${skipped}`;
    return `Volume keyframes set these clips' level: change it on the Audio page${skipped}`;
  }
  const levels = new Set(plan.items.map((i) => i.mb));
  const verb = stepDb > 0 ? "Raised" : "Lowered";
  const n = plan.items.length;
  const what = n === 1 ? "the clip" : `${n} clips`;
  return levels.size === 1 ? `${verb} ${what} to ${dbText(plan.items[0]!.mb)}${skipped}` : `${verb} ${what} by ${Math.abs(stepDb)} dB${skipped}`;
}

function selectedSoundClips(view: ProjectView): ClipView[] {
  const sel = useSelection.getState();
  return soundClipsOf(view, sel.clips.length ? sel.clips : sel.clip ? [sel.clip] : []);
}

/** Alt+Up / Alt+Down: raise or lower the selected clips' volume by `stepDb` (one undo step). */
export function nudgeSelectedGain(stepDb: number): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const clips = selectedSoundClips(session.view());
  if (!clips.length) {
    useProject.setState({ notice: "Select clips with sound, then press Alt+↑ or Alt+↓ to change their volume" });
    return false;
  }
  const plan = gainPlan(clips, stepDb);
  if (plan.items.length) session.setClipVolumes(plan.items, stepDb > 0 ? "Raise volume" : "Lower volume");
  useProject.setState({ notice: gainNotice(plan, stepDb) });
  return plan.items.length > 0;
}
