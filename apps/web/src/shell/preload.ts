import { PAGES, preloadPage, type PageId } from "../pages/registry";
import { useView } from "../state/view";

type IdleCb = (cb: () => void) => void;
const idle: IdleCb =
  typeof requestIdleCallback === "function"
    ? (cb) => requestIdleCallback(() => cb(), { timeout: 1500 })
    : (cb) => setTimeout(cb, 200);

/**
 * After the first page has painted, fetch every other page's code and then
 * mount the pages hidden, one per idle slot. By the time anyone clicks a
 * tab, its page is already built and switching only flips visibility.
 */
export function warmAllPages(): void {
  const queue: PageId[] = PAGES.map((p) => p.id);
  const step = () => {
    const id = queue.shift();
    if (!id) return;
    void preloadPage(id).then(() => {
      useView.getState().mount([id]);
      idle(step);
    });
  };
  idle(step);
}
