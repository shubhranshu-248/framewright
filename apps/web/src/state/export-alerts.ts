import { create } from "zustand";
import { useRenderQueue, type QueueJob } from "./render-queue";

/**
 * Knowing when an export is done without watching it: the tab's title shows
 * the progress ("42% Exporting · Framewright"), and when a job finishes or
 * fails while the page is in the background a desktop notification says so
 * (if the person turned that on) with a short chime.
 */

const KEY = "fw.exportNotify";

export const useExportAlerts = create<{ notify: boolean }>(() => ({ notify: readNotify() }));

function readNotify(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** Whether this browser can show desktop notifications at all. */
export function canNotify(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

/** Turn desktop notifications on (asking the browser, from a click) or off. */
export async function setExportNotify(on: boolean): Promise<boolean> {
  let ok = on;
  if (on && canNotify() && Notification.permission !== "granted") ok = (await Notification.requestPermission()) === "granted";
  useExportAlerts.setState({ notify: ok });
  try {
    localStorage.setItem(KEY, ok ? "1" : "0");
  } catch {
    // Private mode: lasts this session.
  }
  return ok;
}

/** The tab title while exporting, or `base` when nothing is running. */
export function exportTitle(jobs: readonly QueueJob[], base: string): string {
  const run = jobs.find((j) => j.state === "running");
  if (!run || run.state !== "running") return base;
  const waiting = jobs.filter((j) => j.state === "queued").length;
  return `${Math.floor(run.progress * 100)}% Exporting${waiting ? ` (+${waiting})` : ""} · ${base}`;
}

/** Jobs that finished (done or failed) between two snapshots of the queue. */
export function newlyFinished(before: readonly QueueJob[], after: readonly QueueJob[]): QueueJob[] {
  const was = new Map(before.map((j) => [j.id, j.state]));
  return after.filter((j) => (j.state === "done" || j.state === "failed") && was.get(j.id) === "running");
}

function chime(): void {
  try {
    const ctx = new AudioContext();
    const t = ctx.currentTime;
    for (const [i, f] of [660, 880].entries()) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.14);
      g.gain.exponentialRampToValueAtTime(0.15, t + i * 0.14 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.14 + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(t + i * 0.14);
      o.stop(t + i * 0.14 + 0.4);
    }
    setTimeout(() => void ctx.close(), 1000);
  } catch {
    // No sound output: the notification is enough.
  }
}

let installed = false;

/** Follow the render queue for the title and the notifications (once per page). */
export function installExportAlerts(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const base = document.title || "Framewright";
  useRenderQueue.subscribe((s, prev) => {
    document.title = exportTitle(s.jobs, base);
    const ended = newlyFinished(prev.jobs, s.jobs);
    if (!ended.length || !document.hidden) return;
    if (!useExportAlerts.getState().notify || !canNotify() || Notification.permission !== "granted") return;
    for (const j of ended) {
      const ok = j.state === "done";
      try {
        new Notification(ok ? "Export finished" : "Export failed", { body: ok ? j.name : `${j.name}: ${j.state === "failed" ? j.reason : ""}`, tag: `fw-export-${j.id}` });
      } catch {
        // Some browsers only allow notifications from a service worker.
      }
    }
    chime();
  });
}
