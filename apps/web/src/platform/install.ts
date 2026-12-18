import { useRenderQueue } from "../state/render-queue";
import { newlyFinished } from "../state/export-alerts";
import { installCrashReporter, setCrashContext } from "./crash";
import { loadPolicy } from "./policy";
import { refreshRemoteConfig } from "./remote-config";
import { checkForUpdate } from "./updates";
import { count, flushUsage } from "./usage";

/** The graphics card as WebGPU names it (vendor and family only), for crash reports. */
async function gpuContext(): Promise<{ gpu: string; driver: string } | null> {
  const nav = navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string; description?: string } } | null> } };
  try {
    const info = (await nav.gpu?.requestAdapter())?.info;
    if (!info) return null;
    return { gpu: [info.vendor, info.architecture].filter(Boolean).join(" ") || "unknown", driver: info.description ?? "" };
  } catch {
    return null;
  }
}

/**
 * Starts the optional platform pieces once the editor is up: reads the
 * organisation policy first (it can switch the others off), then crash
 * reports, remote config, the update check and usage counts. Every piece
 * does nothing unless its switch is on and a Console address is built in.
 */
export async function installPlatform(tier: string): Promise<void> {
  await loadPolicy();
  setCrashContext({ tier, ...(await gpuContext()) });
  installCrashReporter();
  count("sessions");
  useRenderQueue.subscribe((s, prev) => {
    for (const j of newlyFinished(prev.jobs, s.jobs)) count(j.state === "done" ? "exports" : "export_failures");
  });
  // Network work waits until the editor has settled.
  const later = (f: () => void) => setTimeout(f, 8000);
  later(() => {
    void refreshRemoteConfig();
    void checkForUpdate();
    void flushUsage(tier);
  });
}
