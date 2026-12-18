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

/**
 * Addresses that depend on the domain and hosting, which are not bought yet.
 * Each comes from one build-time variable, so wiring them in later is a
 * config change, not a code change.
 */
export const APP_URL = import.meta.env.PUBLIC_APP_URL || "https://framewright-test-rouge.vercel.app";
/** Where the Console's public endpoints live (review and contact forms). Empty until it is deployed. */
export const CONSOLE_URL: string = import.meta.env.PUBLIC_CONSOLE_URL || "";
export const DISCUSSIONS = `${REPO}/discussions`;
export const ISSUES = `${REPO}/issues`;
export const LICENSE_URL = `${REPO}/blob/main/LICENSE`;

export const NAV = [
  { href: "/features", label: "Features" },
  { href: "/learn", label: "Learn" },
  { href: "/releases", label: "Release notes" },
  { href: "/community", label: "Community" },
];

export const FOOTER: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "Product",
    links: [
      { href: "/features", label: "Features" },
      { href: "/download", label: "Download" },
      { href: "/download#requirements", label: "System requirements" },
      { href: "/releases", label: "Release notes" },
      { href: "/roadmap", label: "Roadmap" },
      { href: "/compare", label: "Compare" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/learn/getting-started", label: "Getting started" },
      { href: "/learn/shortcuts", label: "Keyboard shortcuts" },
      { href: "/learn/faq", label: "Questions" },
    ],
  },
  {
    title: "Community",
    links: [
      { href: "/showcase", label: "Showcase and reviews" },
      { href: "/community", label: "Contribute" },
      { href: REPO, label: "Source code" },
      { href: "/press", label: "Press kit" },
      { href: "/contact", label: "Contact" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms of use" },
      { href: "/licence", label: "Licence and notices" },
      { href: "/security", label: "Security" },
      { href: "/code-signing", label: "Code signing policy" },
      { href: "/accessibility", label: "Accessibility" },
    ],
  },
];
