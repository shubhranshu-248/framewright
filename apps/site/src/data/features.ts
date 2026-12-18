/**
 * What the editor does today, page by page. Every item here exists in the
 * current build on main; anything planned lives on the roadmap instead.
 * The home page, the feature pages and the compare page all read this file.
 */

export type AreaSlug = "edit" | "media" | "color" | "audio" | "motion" | "ai" | "creator" | "deliver";

export interface FeatureGroup {
  title: string;
  items: string[];
}

export interface Area {
  slug: AreaSlug;
  name: string;
  /** One line for cards and the carousel. */
  line: string;
  /** Page heading. */
  headline: string;
  intro: string;
  shot: { src: string; alt: string };
  groups: FeatureGroup[];
  /** Honest note on what hardware a feature needs, shown at the end of the page. */
  tierNote: string;
}

export const AREAS: Area[] = [
  {
    slug: "edit",
    name: "Edit",
    line: "A GPU timeline that snaps, trims and splits the way your hands expect.",
    headline: "Cut fast. Trim to the frame.",
    intro:
      "Source and program viewers, a magnetic timeline and every trim a pro editor reaches for, all on the keyboard. Each change is one undo step, and the project saves itself every two seconds.",
    shot: { src: "/screens/edit.jpg", alt: "The Edit page: media pool, source and program viewers, inspector and a multi-track timeline." },
    groups: [
      {
        title: "Timeline",
        items: [
          "Magnetic timeline and snapping, each with its own switch",
          "Split, ripple trim, roll, extend edit and join through-edits",
          "Lift, extract, insert space and keep only between In and Out",
          "Box select, select forward, select by file, select In to Out",
          "Nudge, swap and move clips between tracks",
          "Compound clips you can open, edit and break apart",
          "Several timelines in one project",
          "Clip colour labels, names, off/on switch and duration",
        ],
      },
      {
        title: "Viewers and marks",
        items: [
          "Source viewer with In and Out, insert and overwrite",
          "J, K and L shuttle up to 8x, frame-accurate stepping",
          "Match frame back to the source",
          "Markers and range markers with review notes",
          "Beat markers from your music, edges snap to them",
          "Go to any time, find any clip",
        ],
      },
      {
        title: "Clips",
        items: [
          "Speed, reverse, freeze frame and speed ramps",
          "Frame blending for slow motion",
          "Transitions on any cut: dissolve, push, wipe, zoom",
          "Paste attributes and remove attributes",
          "Picture in picture presets, crop, flip and transform",
          "Multicam editing with sync by sound",
        ],
      },
    ],
    tierNote: "Editing runs on any computer that passes the check on the download page. Very long 4K timelines play smoothest with proxies, which Framewright makes for you in the background.",
  },
  {
    slug: "media",
    name: "Media",
    line: "Import from anywhere on your disk. Framewright keeps a link, never a copy.",
    headline: "Your files stay where they are.",
    intro:
      "Bring in video, sound and pictures from any folder. Framewright reads them in place, makes light proxies when a file is heavy, and checks every file by fingerprint so a moved drive relinks in one click.",
    shot: { src: "/screens/media.jpg", alt: "The Media page: a grid of clips, the source viewer and the selected clip's details, rating and notes." },
    groups: [
      {
        title: "Organise",
        items: [
          "Bins, favourites and a searchable, sortable pool",
          "Skim a clip by moving the pointer over it",
          "See which parts of a file are already used",
          "Replace media, relink moved files, remove unused media",
        ],
      },
      {
        title: "Import",
        items: [
          "Drop files anywhere in the window",
          "Subtitles from .srt and .vtt",
          "Timelines from other editors (OpenTimelineIO, FCPXML, EDL)",
          "Photo slideshows in one step",
          "Screen recording straight into the project",
        ],
      },
      {
        title: "Projects",
        items: [
          "Autosave every two seconds and crash recovery",
          "Named versions you can go back to",
          "Save a project with its media as one ZIP",
          "Copy a project in another shape (16:9, 9:16, 1:1)",
        ],
      },
    ],
    tierNote: "Media is never uploaded. In the browser, storage limits come from the browser; the Windows app has no such limit.",
  },
  {
    slug: "color",
    name: "Color",
    line: "Grade in linear light, so the viewer and the export always match.",
    headline: "Grade every shot. See it exactly.",
    intro:
      "Primaries, colour wheels, curves, qualifiers and masks, measured on real scopes. Corrections run on the graphics card before clips are blended, with the same maths in the viewer and the export.",
    shot: { src: "/screens/color.jpg", alt: "The Color page with colour wheels, scopes and a strip of the timeline's shots." },
    groups: [
      {
        title: "Correct",
        items: [
          "Exposure, contrast, saturation, temperature and tint",
          "Lift, gamma and gain wheels",
          "RGB and hue curves",
          "Auto colour and shot matching",
          "LUTs from .cube files",
        ],
      },
      {
        title: "Isolate",
        items: [
          "Qualifiers by hue, saturation and luma",
          "Shape masks that follow the subject",
          "Chroma and luma keys",
          "Colour pop and duotone looks",
        ],
      },
      {
        title: "Check",
        items: [
          "Waveform, parade, vectorscope and histogram",
          "Before and after compare",
          "Stills gallery to copy a grade from shot to shot",
          "Film looks, grain and vignette",
        ],
      },
    ],
    tierNote: "Grading runs on any supported graphics card. Tracked masks are faster on a dedicated GPU.",
  },
  {
    slug: "audio",
    name: "Audio",
    line: "A mixer with buses, meters and loudness targets for every platform.",
    headline: "Sound that holds up on every speaker.",
    intro:
      "A console with track and bus faders, pan, meters and loudness targets. Clean up voices, duck the music under speech and hit the right level for YouTube, podcasts or broadcast in one click.",
    shot: { src: "/screens/audio.jpg", alt: "The Audio page: a mixing console with level meters, EQ and a full-height master strip, beside the program viewer." },
    groups: [
      {
        title: "Mix",
        items: [
          "Track and bus faders, mute, solo and stereo pan",
          "Volume and pan keyframes",
          "Sound crossfades and soft cuts that never click",
          "Clipping shown in red on the waveform",
        ],
      },
      {
        title: "Fix",
        items: [
          "Voice clean-up per track",
          "Automatic ducking under speech",
          "Normalise loudness to a target (LUFS)",
          "Clip sound effects: EQ, reverb, echo, pitch",
        ],
      },
      {
        title: "Record",
        items: [
          "Voiceover recording with a teleprompter",
          "Sound effects and music library",
          "Audio visualiser for music videos and podcasts",
          "FLAC and WAV export",
        ],
      },
    ],
    tierNote: "Audio runs on the processor and works on every supported computer.",
  },
  {
    slug: "motion",
    name: "Motion",
    line: "Keyframes, curves, titles and shapes with real easing.",
    headline: "Move anything. Ease it properly.",
    intro:
      "Keyframe any property, shape the motion on a curve editor, and build titles, shapes and particles that render at full quality on the graphics card.",
    shot: { src: "/screens/motion.jpg", alt: "The Motion page with a curve editor and keyframed properties." },
    groups: [
      {
        title: "Animate",
        items: [
          "Keyframes on position, scale, rotation, opacity and effects",
          "Curve editor with easing presets",
          "Motion blur on moving titles and clips",
          "Adjustment layers",
        ],
      },
      {
        title: "Design",
        items: [
          "Titles in any script, Hindi included",
          "Gradient, letter-by-letter and text-on-path titles",
          "Live title tokens (time, chapter, counters)",
          "Shapes, banners, particles and lens flares",
          "Brand kit: your colours, fonts and logo in one place",
        ],
      },
    ],
    tierNote: "Motion runs on any supported graphics card.",
  },
  {
    slug: "ai",
    name: "AI tools",
    line: "Captions, cutouts and clean-up that run on your own machine.",
    headline: "AI that never sees the cloud.",
    intro:
      "Every AI tool in Framewright runs on your own graphics card. Models download once on first use, are listed in Storage and can be deleted at any time. Nothing you film is sent anywhere.",
    shot: { src: "/screens/ai.jpg", alt: "Automatic captions on the timeline, made on the computer itself." },
    groups: [
      {
        title: "Words",
        items: [
          "Automatic captions in many languages",
          "Edit the video by editing its transcript",
          "Remove filler words and long pauses",
          "Find retakes, bleep words, add emoji captions",
          "Translate captions into other languages",
          "Karaoke-style word captions",
        ],
      },
      {
        title: "Picture",
        items: [
          "Background removal without a green screen",
          "Pick an object and track it through the shot",
          "Blur faces automatically",
          "Reframe for vertical video, following faces",
          "Smooth slow motion with frame interpolation",
          "Upscaling and stabilising",
        ],
      },
      {
        title: "Sound",
        items: ["Enhance speech", "Separate voice from music", "AI voiceover from text"],
      },
    ],
    tierNote:
      "AI tools need a graphics card with WebGPU. They run on integrated graphics, more slowly; a dedicated GPU is recommended for long videos. Each model's licence is shown before it downloads.",
  },
  {
    slug: "creator",
    name: "Creator",
    line: "Shorts, thumbnails and chapters, ready for every platform.",
    headline: "Made for people who post.",
    intro:
      "Tools for YouTube, Instagram, X and LinkedIn: aspect versions from one edit, thumbnails from any frame, chapter bars, highlight reels and presets that warn you before a platform cuts your video short.",
    shot: { src: "/screens/creator.jpg", alt: "The start screen: pick landscape, vertical or square, then bring in your media." },
    groups: [
      {
        title: "Shape",
        items: [
          "Projects for 16:9, 9:16, 1:1 and 4:5 from the start screen",
          "Aspect versions of one edit",
          "Highlights and storyboard from your footage",
          "Scene cut detection",
        ],
      },
      {
        title: "Package",
        items: [
          "Thumbnail maker with YouTube sizes",
          "Chapter progress bar and chapter markers",
          "Burn-in captions and timecode",
          "Length warnings for each platform",
        ],
      },
    ],
    tierNote: "Creator tools run on every supported computer.",
  },
  {
    slug: "deliver",
    name: "Deliver",
    line: "Export from your originals at the speed of your hardware.",
    headline: "Export without a render farm.",
    intro:
      "Framewright renders every frame from your original files and uses the hardware video encoder when there is one. Queue several exports, keep editing while they run, and get a check list before anything is wasted.",
    shot: { src: "/screens/deliver.jpg", alt: "The Deliver page with preset cards, a render queue and export settings." },
    groups: [
      {
        title: "Formats",
        items: [
          "H.264, HEVC, VP9 and AV1 where your hardware supports them",
          "MP4 and WebM video, animated GIF and WebP, PNG sequences",
          "WAV, FLAC, M4A and MP3 sound",
          "Subtitles as .srt and .vtt",
          "Timelines out to other editors",
        ],
      },
      {
        title: "Workflow",
        items: [
          "Presets for YouTube, Shorts, Reels, X and LinkedIn",
          "Render queue that runs in the background",
          "Export In to Out or only the selected clips",
          "Preflight check: offline media, flash frames, loudness",
        ],
      },
    ],
    tierNote: "Export speed depends on your graphics card's video encoder. Nothing is uploaded, ever.",
  },
];

export function area(slug: AreaSlug): Area {
  const a = AREAS.find((x) => x.slug === slug);
  if (!a) throw new Error(`no feature area ${slug}`);
  return a;
}
