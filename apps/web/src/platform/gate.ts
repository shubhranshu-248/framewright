import { policy } from "./policy";
import { featureOn } from "./remote-config";
import { count } from "./usage";

export type AiTool = "captions" | "translate" | "voiceover" | "faces" | "cutout" | "stems";

/**
 * Checks before an AI tool starts: the organisation may block model
 * downloads, and the Console may switch a broken tool off for a while.
 * Returns a sentence for the person, or null when the tool may run.
 */
export function aiBlocked(tool: AiTool): string | null {
  if (policy().modelDownloads === "block") return "Your organisation has turned off AI tools that download models.";
  if (!featureOn(`ai.${tool}`)) return "This AI tool is switched off for now while a problem with it is fixed. Everything else works as usual.";
  return null;
}

/** aiBlocked, and when the tool may run, one AI run is counted (only if usage counts are on). */
export function aiStart(tool: AiTool): string | null {
  const blocked = aiBlocked(tool);
  if (!blocked) count("ai_runs");
  return blocked;
}
