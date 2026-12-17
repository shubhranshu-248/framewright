import type { ReactNode } from "react";
import { CircleDot, KeyRound, Layers, Pipette, Sparkles, Spline, SquareDashed, type LucideIcon } from "lucide-react";
import { create } from "zustand";
import "../styles/color-polish.css";

const KEY = "fw.colorTab";

/** The grading tools, one at a time, like the palettes along the bottom of a grading suite. */
export const COLOR_TABS: readonly { id: string; label: string; title: string; icon: LucideIcon }[] = [
  { id: "primaries", label: "Primaries", title: "Colour wheels, exposure, contrast and white balance", icon: CircleDot },
  { id: "curves", label: "Curves", title: "Tone curves and hue curves", icon: Spline },
  { id: "qualifier", label: "Qualify", title: "Pick one colour range and correct only that", icon: Pipette },
  { id: "lut", label: "LUT", title: "Apply a 3D LUT (.cube) to the clip", icon: Layers },
  { id: "keys", label: "Keys", title: "Chroma key and luma key", icon: KeyRound },
  { id: "mask", label: "Mask", title: "Limit the grade to a shape", icon: SquareDashed },
  { id: "effects", label: "Effects", title: "Blur, sharpen, vignette, glow and grain", icon: Sparkles },
];

function load(): string {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return v && COLOR_TABS.some((t) => t.id === v) ? v : "primaries";
  } catch {
    return "primaries";
  }
}

/** Which grading tool is shown, remembered between sessions. */
export const useColorTab = create<{ tab: string; set: (tab: string) => void }>((set) => ({
  tab: load(),
  set: (tab) => {
    try {
      globalThis.localStorage?.setItem(KEY, tab);
    } catch {
      /* private mode: remembered for this session only */
    }
    set({ tab });
  },
}));

/** The tool bar at the top of the grade panel. `active` marks tools that change this clip. */
export function ColorTabs({ active }: { active: ReadonlySet<string> }) {
  const tab = useColorTab((s) => s.tab);
  return (
    <div className="inspector__tabs color__tabs" role="group" aria-label="Grading tools">
      {COLOR_TABS.map((t) => {
        const Icon = t.icon;
        const on = active.has(t.id);
        return (
          <button
            key={t.id}
            type="button"
            data-tab={t.id}
            aria-pressed={tab === t.id}
            title={on ? `${t.title} (in use on this clip)` : t.title}
            className="inspector__tab"
            onClick={() => useColorTab.getState().set(t.id)}
          >
            <span className="color__tab-icon">
              <Icon size={16} aria-hidden="true" />
              {on ? <i className="color__tab-dot" aria-label="in use" /> : null}
            </span>
            <span>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** One tool's controls; kept mounted while hidden so drafts survive a tab switch. */
export function ColorTab({ id, children }: { id: string; children: ReactNode }) {
  const tab = useColorTab((s) => s.tab);
  return (
    <section className="color__tool" data-ctab={id} hidden={tab !== id} aria-label={COLOR_TABS.find((t) => t.id === id)?.label}>
      {children}
    </section>
  );
}
