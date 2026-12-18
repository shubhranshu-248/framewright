/** Honest comparison, as of December 2026. "yes" / "part" / "no" or a short text. */
export const EDITORS = ["Framewright", "DaVinci Resolve", "Filmora", "CapCut"] as const;

export type Cell = { v: "yes" | "part" | "no"; note?: string };

export const ROWS: { label: string; cells: Cell[] }[] = [
  { label: "Free to use", cells: [{ v: "yes", note: "Everything" }, { v: "yes", note: "Free version; Studio is paid" }, { v: "part", note: "Free version adds a watermark" }, { v: "part", note: "Free plan; Pro is a subscription" }] },
  { label: "No account needed", cells: [{ v: "yes" }, { v: "yes" }, { v: "part", note: "Needed for some features" }, { v: "part", note: "Needed for some features" }] },
  { label: "Open source", cells: [{ v: "yes", note: "AGPL-3.0" }, { v: "no" }, { v: "no" }, { v: "no" }] },
  { label: "AI runs on your own computer", cells: [{ v: "yes", note: "Every AI tool" }, { v: "yes", note: "Mostly in Studio" }, { v: "part", note: "Some tools use cloud credits" }, { v: "part", note: "Some tools use cloud credits" }] },
  { label: "Media never uploaded", cells: [{ v: "yes" }, { v: "yes" }, { v: "part", note: "Cloud AI tools upload" }, { v: "part", note: "Cloud AI tools upload" }] },
  { label: "Windows", cells: [{ v: "yes" }, { v: "yes" }, { v: "yes" }, { v: "yes" }] },
  { label: "macOS and Linux", cells: [{ v: "part", note: "Web version today" }, { v: "yes" }, { v: "part", note: "macOS only" }, { v: "part", note: "macOS only" }] },
  { label: "Colour wheels, curves, qualifiers, scopes", cells: [{ v: "yes" }, { v: "yes" }, { v: "part" }, { v: "part" }] },
  { label: "Automatic captions and transcript editing", cells: [{ v: "yes" }, { v: "yes", note: "Studio" }, { v: "yes" }, { v: "yes" }] },
  { label: "Runs in a browser too", cells: [{ v: "yes" }, { v: "no" }, { v: "no" }, { v: "yes" }] },
];

/** Where the others are ahead today. */
export const BEHIND: { who: string; what: string }[] = [
  { who: "DaVinci Resolve", what: "Node-based compositing (Fusion), a full audio post suite (Fairlight), camera RAW and ProRes, and multi-user collaboration. Resolve is the reference for colour; Framewright's grading is strong but younger." },
  { who: "Filmora", what: "A very large library of effects, templates and stock assets, and years of polish for beginners." },
  { who: "CapCut", what: "Huge template and trend libraries, mobile apps that sync with the desktop, and direct posting to social platforms." },
];
