import { lazy, type ComponentType, type LazyExoticComponent } from "react";

export type PageId = "media" | "edit" | "color" | "audio" | "motion" | "deliver";

interface PageDef {
  id: PageId;
  label: string;
  /** Shift+N, like Resolve's page keys. */
  key: string;
  load: () => Promise<{ default: ComponentType }>;
}

export const PAGES: readonly PageDef[] = [
  { id: "media", label: "Media", key: "2", load: () => import("./MediaPage") },
  { id: "edit", label: "Edit", key: "3", load: () => import("./EditPage") },
  { id: "color", label: "Color", key: "4", load: () => import("./ColorPage") },
  { id: "audio", label: "Audio", key: "5", load: () => import("./AudioPage") },
  { id: "motion", label: "Motion", key: "6", load: () => import("./MotionPage") },
  { id: "deliver", label: "Deliver", key: "7", load: () => import("./DeliverPage") },
];

const cache = new Map<PageId, Promise<{ default: ComponentType }>>();

/** Start fetching a page's code; repeated calls share one request. */
export function preloadPage(id: PageId): Promise<{ default: ComponentType }> {
  let p = cache.get(id);
  if (!p) {
    const def = PAGES.find((d) => d.id === id);
    if (!def) throw new Error(`unknown page ${id}`);
    p = def.load();
    cache.set(id, p);
  }
  return p;
}

export const PAGE_COMPONENTS: Record<PageId, LazyExoticComponent<ComponentType>> = Object.fromEntries(
  PAGES.map((d) => [d.id, lazy(() => preloadPage(d.id))]),
) as Record<PageId, LazyExoticComponent<ComponentType>>;
