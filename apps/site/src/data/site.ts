import release from "./release.json";

export const REPO = "https://github.com/shubhranshu-248/framewright";
export const RELEASES = `${REPO}/releases`;

export interface WindowsBuild {
  file: string;
  url: string;
  sizeMb: number;
  sha256: string;
  signed: boolean;
}

export interface Release {
  version: string | null;
  date: string | null;
  channel: "nightly" | "beta" | "stable";
  windows: WindowsBuild | null;
  notes: string;
}

/** Written by the release workflow (and later the Console); empty until the first public build. */
export const latest = release as Release;

export const TAGLINE = "Every frame, exactly where you put it.";
export const DESCRIPTOR = "Studio-grade video editing. Free, open, and on your own machine.";
