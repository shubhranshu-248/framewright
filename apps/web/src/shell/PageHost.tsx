import { memo, Suspense, type ComponentType } from "react";
import { PAGES, PAGE_COMPONENTS, type PageId } from "../pages/registry";
import { useView } from "../state/view";
import { ErrorBoundary } from "./ErrorBoundary";

/**
 * Every page that has been opened stays mounted. The active one is shown;
 * the rest carry the `hidden` attribute, so the browser skips their layout
 * and paint while React keeps their state (scroll, selection, open panels).
 */
export function PageHost() {
  const page = useView((s) => s.page);
  const mounted = useView((s) => s.mounted);
  return (
    <main className="pages">
      {PAGES.filter((p) => mounted.has(p.id)).map((p) => (
        <PageSlot key={p.id} id={p.id} active={p.id === page} />
      ))}
    </main>
  );
}

// memo: switching pages re-renders only the two slots whose `active` changed,
// never the page contents.
const PageSlot = memo(function PageSlot({ id, active }: { id: PageId; active: boolean }) {
  const Page = PAGE_COMPONENTS[id];
  return (
    <section
      id={`page-${id}`}
      role="tabpanel"
      aria-labelledby={`tab-${id}`}
      className={`page page--${id}`}
      hidden={!active}
    >
      <ErrorBoundary name={`The ${PAGES.find((p) => p.id === id)?.label ?? id} page`}>
        <Suspense fallback={null}>
          <PageBody Page={Page} />
        </Suspense>
      </ErrorBoundary>
    </section>
  );
});

const PageBody = memo(function PageBody({ Page }: { Page: ComponentType }) {
  return <Page />;
});
