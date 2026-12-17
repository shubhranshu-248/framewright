import { Children, useLayoutEffect, useRef, type ReactNode } from "react";
import { Blend, Film, Gauge, Sparkles, Volume2, type LucideIcon } from "lucide-react";
import { create } from "zustand";
import "../../styles/inspector-groups.css";

const KEY = "fw.inspectorTab";

/** The Inspector's tabs, in order, like the clip panels of other editors. */
export const INSPECTOR_TABS: readonly { id: string; label: string; icon: LucideIcon }[] = [
  { id: "picture", label: "Video", icon: Film },
  { id: "sound", label: "Audio", icon: Volume2 },
  { id: "speed", label: "Speed", icon: Gauge },
  { id: "fades", label: "Fades", icon: Blend },
  { id: "smart", label: "AI tools", icon: Sparkles },
];

function load(): string {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return v && INSPECTOR_TABS.some((t) => t.id === v) ? v : "picture";
  } catch {
    return "picture";
  }
}

/** Which Inspector tab is shown, remembered between sessions. */
export const useInspectorTab = create<{ tab: string; set: (tab: string) => void }>((set) => ({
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

/** One tab's settings; hidden when nothing in it applies to the clip, or another tab is shown. */
export function InspectorGroup({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const tab = useInspectorTab((s) => s.tab);
  if (Children.toArray(children).length === 0) return null;
  return (
    <section className="inspector__group" data-group={id} hidden={tab !== id} aria-label={title}>
      <div className="inspector__group-body">{children}</div>
    </section>
  );
}

/**
 * The tab bar. Tabs whose group has nothing for this clip (no Audio tab on
 * a title) are left out; when the shown tab disappears, the first one that
 * is there is shown instead.
 */
export function InspectorTabs() {
  const tab = useInspectorTab((s) => s.tab);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = bar.current?.parentElement;
    if (!root) return;
    const present = INSPECTOR_TABS.filter((t) => root.querySelector(`:scope > [data-group="${t.id}"]`));
    for (const t of INSPECTOR_TABS) {
      const b = bar.current!.querySelector<HTMLElement>(`[data-tab="${t.id}"]`);
      if (b) b.hidden = !present.includes(t);
    }
    if (present.length && !present.some((t) => t.id === tab)) useInspectorTab.setState({ tab: present[0]!.id });
  });
  return (
    <div ref={bar} className="inspector__tabs" role="group" aria-label="Clip settings">
      {INSPECTOR_TABS.map((t) => {
        const Icon = t.icon;
        return (
          <button
            key={t.id}
            type="button"
            data-tab={t.id}
            aria-pressed={tab === t.id}
            title={`${t.label} settings`}
            className="inspector__tab"
            onClick={() => useInspectorTab.getState().set(t.id)}
          >
            <Icon size={16} aria-hidden="true" />
            <span>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}
