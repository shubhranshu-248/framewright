export type Stage = "done" | "now" | "next" | "later";

export interface Milestone {
  title: string;
  stage: Stage;
  when: string;
  items: string[];
}

/** The public roadmap. Dates are for what has happened; nothing ahead is promised by date. */
export const ROADMAP: Milestone[] = [
  { title: "Design and engine proof", stage: "done", when: "December 2026", items: ["Brand, design system and screen designs", "GPU compositing, decode and export measured on integrated and dedicated graphics"] },
  { title: "The editor", stage: "done", when: "December 2026", items: ["Six pages: Media, Edit, Color, Audio, Motion, Deliver", "Magnetic timeline, trims, multicam, compound clips", "Grading, keys, masks and scopes", "Mixer, loudness, voiceover", "Titles, shapes, particles and keyframes", "Export to every common format"] },
  { title: "AI on your machine", stage: "done", when: "December 2026", items: ["Captions, transcript editing and translation", "Background removal, face blur, object tracking", "Enhance speech, separate voice and music, AI voiceover", "Frame interpolation and upscaling"] },
  { title: "Public preview", stage: "now", when: "In progress", items: ["Windows installer with automatic updates", "This website and the owner console", "Opt-in crash reports and usage counts, off by default", "Screen-by-screen quality pass"] },
  { title: "Version 1.0", stage: "next", when: "Next", items: ["Code-signed installer on a Stable channel", "Asset and template library", "Legal pages reviewed", "Accessibility audit to WCAG 2.2 AA"] },
  { title: "Version 2.0", stage: "later", when: "Later", items: ["macOS and Linux desktop apps", "Native engine path for the desktop app", "ProRes and DNxHR, 8K and HDR", "Optional collaboration, only if it can keep media private"] },
];
