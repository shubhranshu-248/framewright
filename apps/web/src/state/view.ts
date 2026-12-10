import { create } from "zustand";
import type { PageId } from "../pages/registry";

/**
 * View state only (CLAUDE.md 5.3): which page is showing and which pages
 * have been opened. The project itself lives in the engine, never here.
 */
interface ViewState {
  page: PageId;
  /** Pages that have been mounted at least once; they stay mounted. */
  mounted: ReadonlySet<PageId>;
  mode: "quick" | "pro";
  show: (page: PageId) => void;
  mount: (pages: readonly PageId[]) => void;
  setMode: (mode: "quick" | "pro") => void;
}

export const useView = create<ViewState>((set) => ({
  page: "edit",
  mounted: new Set<PageId>(["edit"]),
  mode: "pro",
  show: (page) =>
    set((s) =>
      s.page === page && s.mounted.has(page)
        ? s
        : { page, mounted: s.mounted.has(page) ? s.mounted : new Set([...s.mounted, page]) },
    ),
  mount: (pages) =>
    set((s) => {
      const missing = pages.filter((p) => !s.mounted.has(p));
      return missing.length === 0 ? s : { mounted: new Set([...s.mounted, ...missing]) };
    }),
  setMode: (mode) => set({ mode }),
}));
