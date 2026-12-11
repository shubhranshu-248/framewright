/**
 * Measures page-switch latency: from the pointer/key event that asked for a
 * page to the first frame painted with it (two animation frames later, so
 * the measurement includes style, layout and paint). Budget: 100 ms.
 */

export const PAGE_SWITCH_BUDGET_MS = 100;

export interface SwitchSample {
  page: string;
  ms: number;
}

const samples: SwitchSample[] = [];

export function markSwitchStart(page: string, startedAt = performance.now()): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const ms = performance.now() - startedAt;
      samples.push({ page, ms });
      if (samples.length > 200) samples.shift();
      performance.measure?.(`fw:page-switch:${page}`, { start: startedAt, end: startedAt + ms });
    });
  });
}

export function switchSamples(): readonly SwitchSample[] {
  return samples;
}

declare global {
  interface Window {
    /** Read by the E2E perf check and from the console. */
    __fwPageSwitchSamples?: () => readonly SwitchSample[];
  }
}

if (typeof window !== "undefined") {
  window.__fwPageSwitchSamples = switchSamples;
}
