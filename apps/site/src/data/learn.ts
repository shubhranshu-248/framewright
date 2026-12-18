export const LEARN_LINKS = [
  { href: "/learn", label: "Overview" },
  { href: "/learn/getting-started", label: "Getting started" },
  { href: "/learn/shortcuts", label: "Keyboard shortcuts" },
  { href: "/learn/faq", label: "Questions" },
];

export const FAQ: { q: string; a: string }[] = [
  { q: "Is Framewright really free?", a: "Yes. There is no paid tier, no trial, no watermark and no account. Framewright is free software under the AGPL-3.0, so you can read, change and share the code." },
  { q: "Does it upload my videos anywhere?", a: "No. Framewright edits files on your own computer. Footage, projects, transcripts and exports never leave your device. The AI tools run on your own graphics card too." },
  { q: "What do I need to run it?", a: "Windows 10 or 11 with a graphics card that supports WebGPU, which covers most computers from the last six years, including Intel, AMD and NVIDIA graphics. The download page has a check that tells you in a few seconds." },
  { q: "Can I use it on a Mac or Linux?", a: "Today you can use the web version in Chrome or Edge on a Mac or Linux computer. Desktop apps for macOS and Linux are on the roadmap." },
  { q: "Which files can I import?", a: "MP4, MOV, WebM and MKV video in H.264, HEVC, VP9 and AV1 where your computer can decode them; most sound files; JPEG, PNG and WebP pictures; .srt and .vtt subtitles; and timelines from OpenTimelineIO, FCPXML and EDL files." },
  { q: "What can I export?", a: "MP4 and WebM video in H.264, HEVC, AV1 or VP9 (depending on your hardware), animated GIF and WebP, PNG sequences, WAV, FLAC, M4A and MP3 sound, subtitles as .srt and .vtt, and timelines for other editors." },
  { q: "Why do AI tools download something the first time?", a: "Each AI tool needs a model file. Framewright downloads it once, checks it, and keeps it on your computer so the tool works offline afterwards. Settings > Storage lists every model with its size and licence, and deletes any of them in one click." },
  { q: "Will I lose work if it crashes?", a: "Framewright saves your project every two seconds and keeps recent snapshots. If it closes unexpectedly, it offers to restore the last state when you open it again. You can also save named versions with Ctrl+Shift+S." },
  { q: "Windows says it protected my PC. Is the installer safe?", a: "Preview builds are not yet code-signed, so Windows SmartScreen may warn you. Every download lists its SHA-256 checksum, and the installer is built from the public source by GitHub Actions. Signed builds come before version 1.0; see the code signing policy." },
  { q: "Can I use Framewright for paid client work?", a: "Yes. The licence covers the software, not what you make with it. Your videos are yours." },
  { q: "How do I report a problem or ask for a feature?", a: "Open an issue on GitHub with what you did, what you expected and what happened. For security problems, follow the security page instead so the report stays private until it is fixed." },
];
