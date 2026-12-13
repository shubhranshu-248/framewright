import { Children, type ReactNode } from "react";
import { create } from "zustand";
import "../../styles/inspector-groups.css";

const KEY = "fw.inspectorGroups";
/** Open until the user closes them: the settings most edits need. */
const OPEN_BY_DEFAULT = new Set(["picture", "sound"]);

function load(): Record<string, boolean> {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/** Which Inspector groups are open, remembered between sessions. */
export const useInspectorGroups = create<{ open: Record<string, boolean>; set: (id: string, open: boolean) => void }>((set) => ({
  open: load(),
  set: (id, open) =>
    set((s) => {
      const next = { ...s.open, [id]: open };
      try {
        globalThis.localStorage?.setItem(KEY, JSON.stringify(next));
      } catch {
        /* private mode: remembered for this session only */
      }
      return { open: next };
    }),
}));

/** A collapsible section of the Inspector; hidden when nothing in it applies to the clip. */
export function InspectorGroup({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const open = useInspectorGroups((s) => s.open[id] ?? OPEN_BY_DEFAULT.has(id));
  const setOpen = useInspectorGroups((s) => s.set);
  if (Children.toArray(children).length === 0) return null;
  return (
    <details className="inspector__group" open={open} onToggle={(e) => (e.currentTarget.open !== open ? setOpen(id, e.currentTarget.open) : undefined)}>
      <summary className="inspector__group-title">{title}</summary>
      <div className="inspector__group-body">{children}</div>
    </details>
  );
}
