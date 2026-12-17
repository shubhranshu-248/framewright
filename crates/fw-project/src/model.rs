//! Plain read-side types: what the UI and the renderer see of a project.

use fw_core::Flicks;

/// Sequence settings chosen when the project is created.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectSettings {
    pub name: String,
    pub fps_num: u32,
    pub fps_den: u32,
    pub width: u32,
    pub height: u32,
    pub sample_rate: u32,
}

impl Default for ProjectSettings {
    fn default() -> Self {
        Self {
            name: "Untitled project".to_string(),
            fps_num: 30,
            fps_den: 1,
            width: 1920,
            height: 1080,
            sample_rate: 48_000,
        }
    }
}

/// A source file the project refers to. The file itself stays where it is.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MediaInfo {
    /// Display name, usually the file name.
    pub name: String,
    /// Content fingerprint used to relink moved files (ADR-004).
    pub fingerprint: String,
    pub duration: Flicks,
    pub has_video: bool,
    pub has_audio: bool,
    /// A still picture (photo, logo): its clips hold the one frame for any length.
    pub still: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum TrackKind {
    Video,
    Audio,
}

impl TrackKind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Video => "video",
            Self::Audio => "audio",
        }
    }

    pub(crate) fn parse(s: &str) -> Option<Self> {
        match s {
            "video" => Some(Self::Video),
            "audio" => Some(Self::Audio),
            _ => None,
        }
    }
}

/// Which end of a clip a trim moves.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TrimEdge {
    /// The in point: start and source-in move together.
    Head,
    /// The out point: only the duration changes.
    Tail,
}

/// How a video clip combines with what is below it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum BlendMode {
    #[default]
    Normal,
    Screen,
    Multiply,
    Add,
}

impl BlendMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Normal => "normal",
            Self::Screen => "screen",
            Self::Multiply => "multiply",
            Self::Add => "add",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "normal" => Some(Self::Normal),
            "screen" => Some(Self::Screen),
            "multiply" => Some(Self::Multiply),
            "add" => Some(Self::Add),
            _ => None,
        }
    }
}

/// Full opacity, in thousandths (integers keep views comparable and exact).
pub const OPACITY_FULL: u16 = 1000;

/// Clip volume range in millibels (hundredths of a decibel): -60 dB is
/// treated as silence, +12 dB is the most a clip can be boosted.
pub const VOLUME_MIN_MB: i32 = -6000;
pub const VOLUME_MAX_MB: i32 = 1200;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ClipView {
    pub id: String,
    pub media: String,
    /// Position on the timeline.
    pub start: Flicks,
    /// Where in the source file the clip begins.
    pub source_in: Flicks,
    pub duration: Flicks,
    /// 0..=1000 thousandths; 1000 when never set.
    pub opacity: u16,
    pub blend: BlendMode,
    /// Gain in millibels; 0 (unchanged) when never set.
    pub volume_mb: i32,
    /// Stereo position, PAN_MIN (left) ..= PAN_MAX (right); 0 is centre.
    pub pan: i16,
    /// The clip's own sound processing (EQ, clean-up, de-esser, compressor,
    /// reverb, limiter), before its track's; flat and off when never set.
    pub sound_fx: TrackFx,
    /// Colour label for sorting the timeline by eye (one of CLIP_LABELS);
    /// empty when none.
    pub label: String,
    /// The clip's own name on the timeline ("Interview A"); empty shows the
    /// media file's name (or the title text).
    pub name: String,
    /// Fade from black / silence at the start, and to it at the end. Picture
    /// and sound fade together. Never longer than the clip together.
    pub fade_in: Flicks,
    pub fade_out: Flicks,
    /// Cross-dissolve from the clip just before this one on the same track:
    /// over this long from the clip's start, the picture before the cut
    /// carries on underneath (from its media past the out point) while this
    /// clip fades up over it. Zero for a straight cut. Never longer than the
    /// clip.
    pub dissolve: Flicks,
    /// How the transition looks: one of `DISSOLVE_KINDS`. "cross" when
    /// never set.
    pub dissolve_kind: String,
    /// Primary colour correction; neutral when never set.
    pub grade: Grade,
    /// Position, size, rotation and crop of the picture in the frame;
    /// unchanged when never set.
    pub transform: Transform,
    /// Playback speed in thousandths (SPEED_MIN..=SPEED_MAX); 1000 when
    /// never set. A clip of `duration` on the timeline plays
    /// `source_span(duration)` of its media.
    pub speed: u32,
    /// At speeds other than normal, keep the sound's pitch (time-stretch)
    /// rather than letting it rise and fall like tape. True when never set.
    pub keep_pitch: bool,
    /// Slow motion mixes the two nearest frames instead of repeating one.
    pub frame_blend: bool,
    /// On export, sharpen a picture smaller than the frame with an AI
    /// upscaler instead of stretching it.
    pub upscale: bool,
    /// Slow motion makes the in-between frames with an AI frame
    /// interpolator on export (falls back to frame blending).
    pub interpolate: bool,
    /// Motion blur on moving pictures (keyframed or animated), as a shutter
    /// in thousandths of a frame (0 = off, 500 = the film look, 1000 = a full frame).
    pub motion_blur: u16,
    /// Voice effect on the clip's sound: "" (off) or one of `VOICES`.
    pub voice: String,
    /// Background removal: "" (off), "people", "subject" or "object" (which model
    /// finds what to keep). The mattes are worked out on the device and
    /// cached; the project only records the choice.
    pub cutout: String,
    /// For an "object" cutout: where it was picked, "x,y,flicks" (x and y in
    /// thousandths of the frame, media time); empty otherwise.
    pub cutout_at: String,
    /// Blur every face found in the picture, 0 (off) to 100 (strongest).
    /// The faces are found on the device and cached; the project only
    /// records the strength.
    pub face_blur: u16,
    /// How faces are hidden: "" (blurred), "pixelate" (large blocks) or
    /// "bar" (a solid black box).
    pub face_style: String,
    /// Rounded corners, a border and a drop shadow around the picture;
    /// `None` when never set.
    pub frame: Option<ClipFrame>,
    /// Fill the parts of the frame the picture does not cover with a
    /// blurred, enlarged copy of it (a wide clip in a tall video).
    pub blur_fill: bool,
    /// A title that moves with the tracked mask of this video clip (its
    /// id), or empty.
    pub follow: String,
    /// Stop motion: the clip moves in steps of this many pictures a
    /// second (one of STOP_MOTION_RATES), or 0 for smooth.
    pub stop_fps: u8,
    /// Mirrored: 1 left to right, 2 upside down, 3 both; 0 as shot.
    pub flip: u8,
    /// Switched off: kept on the timeline but not seen, heard or exported.
    pub disabled: bool,
    /// Clips with the same non-empty link id are selected and moved
    /// together (a video clip and its detached sound); empty = not linked.
    pub link: String,
    /// The clip's sound is muted by the user (the picture still plays);
    /// unlike `silent`, its sound was not moved anywhere else.
    pub muted: bool,
    /// A held frame: shows the picture at `source_in` for its whole length,
    /// silently.
    pub freeze: bool,
    /// The clip's own sound is off because it was detached to an audio
    /// track (or the user silenced it); the picture plays on.
    pub silent: bool,
    /// Plays backwards. `source_in` and the media-time keyframes then count
    /// from the end of the media (time in the media played in reverse), so
    /// trims, splits and speed changes work exactly as they do forwards.
    pub reversed: bool,
    /// Id of a LUT applied after the grade, or empty.
    pub lut: String,
    /// How much of the LUT, in thousandths (1000 = all of it).
    pub lut_mix: u16,
    /// Green or blue screen removal; `None` when never set.
    pub key: Option<ChromaKey>,
    /// Brightness key: keeps the picture between two brightness levels and
    /// makes the rest see-through; `None` when never set.
    pub luma_key: Option<LumaKey>,
    /// A shape that keeps part of the picture (or, inverted, cuts it out);
    /// `None` when never set.
    pub mask: Option<ClipMask>,
    /// Master and red, green, blue tone curves on display values; straight
    /// lines when never set.
    pub curves: ClipCurves,
    /// A secondary correction limited to one range of hue, saturation and
    /// brightness; `None` when never set.
    pub qualifier: Option<ClipQualifier>,
    /// Blur, sharpen and vignette; all zero when never set.
    pub effects: ClipEffects,
    /// Animated transform: keyframes at times in the clip's media (source
    /// time), sorted. Empty means the fixed `transform` applies. Keyed to
    /// media time so trims, splits and speed changes leave them on the same
    /// moments of the picture.
    pub transform_keys: Vec<TransformKey>,
    /// Animated opacity (thousandths) at times in the clip's media, sorted.
    /// Empty means the fixed `opacity` applies.
    pub opacity_keys: Vec<LevelKey>,
    /// Animated volume (millibels) at times in the clip's media, sorted.
    /// Empty means the fixed `volume_mb` applies.
    pub volume_keys: Vec<LevelKey>,
    /// Animated stereo position (PAN_MIN..=PAN_MAX) at times in the clip's
    /// media, sorted. Empty means the fixed `pan` applies.
    pub pan_keys: Vec<LevelKey>,
    /// Animated picture effects (thousandths) at times in the clip's media,
    /// sorted. An empty list means that effect's fixed amount applies.
    pub effect_keys: EffectKeys,
    /// Set for title clips (text drawn by the app, no media file).
    pub title: Option<TitleStyle>,
    /// An adjustment layer: no picture of its own; its grade, look and
    /// effects apply to everything on the tracks below it while it plays.
    pub adjustment: bool,
    /// Where a tracked mask's centre is at times in the clip's media,
    /// sorted. Empty means the mask stays where `mask` puts it.
    pub mask_path: Vec<MaskKey>,
}

/// A tracked mask centre (0..=1000 across and down) at a time in the media.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MaskKey {
    pub at: Flicks,
    pub x: u16,
    pub y: u16,
}

/// A text title. Position is the text's centre in thousandths of the frame
/// (500, 500 is the middle); size is in pixels of a 1080-line frame, so a
/// title looks the same at any project resolution.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TitleStyle {
    pub text: String,
    pub size: u16,
    /// "#rrggbb"
    pub color: String,
    pub x: u16,
    pub y: u16,
    /// A dark box behind the text for readability.
    pub backdrop: bool,
    /// "sans", "serif" or "mono".
    pub font: String,
    /// 300 to 900 in steps of 100.
    pub weight: u16,
    /// "left", "center" or "right": how lines line up, and which edge `x` is.
    pub align: String,
    /// Dark outline width in pixels of a 1080-line frame, 0 to 40.
    pub outline: u16,
    /// How the title comes on and goes off: "none", "fade", "rise", "pop"
    /// "type" (letters appear one by one, then it fades off), "words"
    /// (words appear one by one, paced over the clip like speech) or
    /// "karaoke" (all words shown, the one being spoken lit up) or
    /// "letters" (each letter rises and fades in after the one before).
    pub animation: String,
    /// "#rrggbb" the fill fades to at the bottom of the text, or "" for one colour.
    pub color2: String,
    /// "#rrggbb" of the outline.
    pub outline_color: String,
    /// Drop shadow strength under text without a backdrop, 0 (none) to 100.
    pub shadow: u16,
    /// Neon glow around the text in its own colour, 0 (none) to 100.
    pub glow: u16,
    /// A shape drawn behind the text, centred on the title's position:
    /// "none", "rect", "ellipse", "line", "arrow" (pointing right) or
    /// "progress" (a bar that fills over the clip, split at chapter markers).
    pub shape: String,
    /// Shape size in thousandths of the frame's width and height.
    pub shape_w: u16,
    pub shape_h: u16,
    /// "#rrggbb" fill, or "" for none.
    pub shape_fill: String,
    /// Edge width in pixels of a 1080-line frame, 0 to 40 (a line's thickness).
    pub shape_stroke: u16,
    /// "#rrggbb" of the edge.
    pub shape_stroke_color: String,
    /// Corner rounding of a rectangle, 0 (square) to 100 (fully round ends).
    pub radius: u16,
    /// Moving particles over the whole frame, behind the shape and text:
    /// "none", "snow", "confetti", "sparks", "bubbles" or "dust".
    pub particles: String,
    /// How many, 1 to 500.
    pub particle_count: u16,
    /// "#rrggbb" for every particle, or "" for the kind's own colours.
    pub particle_color: String,
    /// An audio visualiser moving to the timeline's sound, drawn in the
    /// shape box: "none", "bars", "mirror", "wave" or "ring".
    pub visual: String,
    /// "#rrggbb" for the visualiser, or "" for the text colour.
    pub visual_color: String,
    /// The line the text sits on: "none" (straight), "arc", "wave" or
    /// "circle" (round a ring centred on the title's position).
    pub path: String,
    /// How strongly the path bends, -100 to 100; for an arc, positive
    /// bulges up and negative sags like a smile.
    pub bend: i16,
    /// When each word is spoken, as (start, end) milliseconds from the
    /// clip's start, one pair per word of `text` in order (auto captions).
    /// Empty means word-by-word looks pace the words by their length.
    pub words: Vec<(u32, u32)>,
}

/// The kinds of transition a clip can start with: blends ("cross"), dips
/// through a colour ("black", "white"), and moves named by the direction the
/// new picture travels: wipes reveal it, slides bring it in over the old
/// one, pushes shove the old one out; "zoom" grows it from the centre.
/// Whips are fast pushes smeared by motion blur, "spin" turns the new
/// picture in, "blur" dissolves through a blur, "zoom-out" lands the new
/// picture from close up, "glitch" jumps between the two pictures and
/// "iris" opens a circle on the new picture; "flash" cuts under a burst of white; "pixelate" cuts
/// under growing then shrinking blocks; "door" opens a band from the middle
/// and "box" grows a rectangle from the middle; "diamond" and "heart" grow
/// those shapes from the middle.
pub const DISSOLVE_KINDS: [&str; 31] = [
    "cross",
    "black",
    "white",
    "wipe-left",
    "wipe-right",
    "wipe-up",
    "wipe-down",
    "slide-left",
    "slide-right",
    "slide-up",
    "slide-down",
    "push-left",
    "push-right",
    "push-up",
    "push-down",
    "zoom",
    "whip-left",
    "whip-right",
    "whip-up",
    "whip-down",
    "spin",
    "blur",
    "zoom-out",
    "glitch",
    "iris",
    "flash",
    "pixelate",
    "door",
    "box",
    "diamond",
    "heart",
];

impl TitleStyle {
    pub const FONTS: [&'static str; 3] = ["sans", "serif", "mono"];
    pub const ALIGNS: [&'static str; 3] = ["left", "center", "right"];
    pub const ANIMATIONS: [&'static str; 18] = [
        "none", "fade", "rise", "pop", "type", "words", "karaoke", "letters", "roll", "bounce",
        "wiggle", "slide", "marker", "scramble", "spin", "zoom", "flicker", "crawl",
    ];
    /// Shadow strength of titles made before it could be set.
    pub const SHADOW_DEFAULT: u16 = 60;
    pub const SHAPES: [&'static str; 7] = [
        "none", "rect", "ellipse", "line", "arrow", "progress", "bars",
    ];
    pub const VISUALS: [&'static str; 5] = ["none", "bars", "mirror", "wave", "ring"];
    pub const PARTICLES: [&'static str; 8] = [
        "none", "snow", "confetti", "sparks", "bubbles", "dust", "rain", "leaks",
    ];
    pub const PATHS: [&'static str; 4] = ["none", "arc", "wave", "circle"];
}

impl Default for TitleStyle {
    fn default() -> Self {
        Self {
            text: "Title".into(),
            size: 96,
            color: "#ffffff".into(),
            x: 500,
            y: 820,
            backdrop: false,
            font: "sans".into(),
            weight: 600,
            align: "center".into(),
            outline: 0,
            animation: "none".into(),
            color2: String::new(),
            outline_color: "#000000".into(),
            shadow: Self::SHADOW_DEFAULT,
            glow: 0,
            shape: "none".into(),
            shape_w: 400,
            shape_h: 120,
            shape_fill: "#f0a63a".into(),
            shape_stroke: 0,
            shape_stroke_color: "#ffffff".into(),
            radius: 0,
            particles: "none".into(),
            particle_count: 120,
            particle_color: String::new(),
            visual: "none".into(),
            visual_color: String::new(),
            path: "none".into(),
            bend: 0,
            words: Vec::new(),
        }
    }
}

/// A primary colour correction, applied to the clip's picture in linear
/// light before it is blended with the layers below. Every value is an
/// integer in thousandths so documents compare exactly; `Grade::default()`
/// changes nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Grade {
    /// Stops, -4000..=4000 (±4 stops).
    pub exposure: i32,
    /// Around mid-grey, 0..=2000; 1000 is unchanged.
    pub contrast: i32,
    /// 0 (black and white) ..=2000; 1000 is unchanged.
    pub saturation: i32,
    /// Cooler (negative) or warmer (positive), -1000..=1000.
    pub temperature: i32,
    /// Greener (negative) or more magenta (positive), -1000..=1000.
    pub tint: i32,
    /// Raises or lowers the blacks, -500..=500.
    pub lift: i32,
    /// Midtones, 200..=5000; 1000 is unchanged, higher is brighter.
    pub gamma: i32,
    /// Scales the whites, 0..=4000; 1000 is unchanged.
    pub gain: i32,
    /// Shifts every level by the same amount, -500..=500.
    pub offset: i32,
    /// Colour wheels: where each wheel's puck sits on its disc, x then y,
    /// -1000..=1000 each. Red is at 0 degrees, green at 120, blue at 240;
    /// the centre changes nothing.
    pub lift_x: i32,
    pub lift_y: i32,
    pub gamma_x: i32,
    pub gamma_y: i32,
    pub gain_x: i32,
    pub gain_y: i32,
    pub offset_x: i32,
    pub offset_y: i32,
}

impl Default for Grade {
    fn default() -> Self {
        Self {
            exposure: 0,
            contrast: 1000,
            saturation: 1000,
            temperature: 0,
            tint: 0,
            lift: 0,
            gamma: 1000,
            gain: 1000,
            offset: 0,
            lift_x: 0,
            lift_y: 0,
            gamma_x: 0,
            gamma_y: 0,
            gain_x: 0,
            gain_y: 0,
            offset_x: 0,
            offset_y: 0,
        }
    }
}

impl Grade {
    /// Allowed range of each field, in declaration order, with its key in
    /// the document.
    pub const FIELDS: [(&'static str, i32, i32); 17] = [
        ("grade_exposure", -4000, 4000),
        ("grade_contrast", 0, 2000),
        ("grade_saturation", 0, 2000),
        ("grade_temperature", -1000, 1000),
        ("grade_tint", -1000, 1000),
        ("grade_lift", -500, 500),
        ("grade_gamma", 200, 5000),
        ("grade_gain", 0, 4000),
        ("grade_offset", -500, 500),
        ("grade_lift_x", -1000, 1000),
        ("grade_lift_y", -1000, 1000),
        ("grade_gamma_x", -1000, 1000),
        ("grade_gamma_y", -1000, 1000),
        ("grade_gain_x", -1000, 1000),
        ("grade_gain_y", -1000, 1000),
        ("grade_offset_x", -1000, 1000),
        ("grade_offset_y", -1000, 1000),
    ];

    pub fn values(&self) -> [i32; 17] {
        [
            self.exposure,
            self.contrast,
            self.saturation,
            self.temperature,
            self.tint,
            self.lift,
            self.gamma,
            self.gain,
            self.offset,
            self.lift_x,
            self.lift_y,
            self.gamma_x,
            self.gamma_y,
            self.gain_x,
            self.gain_y,
            self.offset_x,
            self.offset_y,
        ]
    }

    pub fn from_values(v: [i32; 17]) -> Self {
        Self {
            exposure: v[0],
            contrast: v[1],
            saturation: v[2],
            temperature: v[3],
            tint: v[4],
            lift: v[5],
            gamma: v[6],
            gain: v[7],
            offset: v[8],
            lift_x: v[9],
            lift_y: v[10],
            gamma_x: v[11],
            gamma_y: v[12],
            gain_x: v[13],
            gain_y: v[14],
            offset_x: v[15],
            offset_y: v[16],
        }
    }

    pub fn is_valid(&self) -> bool {
        self.values()
            .iter()
            .zip(Self::FIELDS)
            .all(|(v, (_, lo, hi))| (lo..=hi).contains(v))
    }

    pub fn is_neutral(&self) -> bool {
        *self == Self::default()
    }
}

/// Where a clip's picture sits in the frame. Integers so documents compare
/// exactly; `Transform::default()` leaves the picture as it is. Crop is
/// applied first, then scale and rotation about the frame centre, then the
/// move.
/// Picture effects, each in thousandths (0 = off, 1000 = strongest).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ClipEffects {
    /// Blur radius: 1000 is 2% of the picture's width.
    pub blur: u16,
    /// Sharpen (unsharp mask) amount.
    pub sharpen: u16,
    /// Darkened corners.
    pub vignette: u16,
    /// Soft light spilling from the bright parts.
    pub glow: u16,
    /// Film grain that changes every frame.
    pub grain: u16,
    /// Smooths sensor noise while keeping edges (low-light phone footage).
    pub denoise: u16,
    /// Softens skin (skin-coloured areas only), keeping eyes, hair and edges.
    pub smooth_skin: u16,
    /// Red and blue pulled apart from green (chromatic aberration), for a
    /// glitchy or lens look; 1000 is 1.5% of the picture's width.
    pub rgb_split: u16,
    /// Handheld camera shake: the picture wobbles and turns slightly, a
    /// little differently every frame; 1000 is strong.
    pub shake: u16,
    /// Posterize: colours flattened into a few bold bands, for a poster or
    /// comic look; 1000 leaves three levels per channel.
    pub posterize: u16,
    /// VHS tape look: scanlines, rolling line wobble, colour bleed and tape noise; 1000 is a worn tape.
    pub vhs: u16,
    /// Kaleidoscope: the picture mirrored into wedges around its centre; more amount gives more wedges (4 up to 12).
    pub kaleidoscope: u16,
    /// Tilt-shift: everything above and below a sharp middle band blurred, with livelier colour, so the scene looks like a miniature model.
    pub tilt_shift: u16,
    /// Lens bulge: the middle of the picture swells towards the viewer like a fisheye or peephole, the edges stay put.
    pub bulge: u16,
    /// Glitch: now and then bands of the picture jump sideways and the colours split, like a broken digital signal; more amount, more often and stronger.
    pub glitch: u16,
    /// Halftone: comic-book dots, larger with more amount (0..1000).
    pub halftone: u16,
    /// Zoom blur: streaks out from the middle, like a fast zoom (0..1000).
    pub zoom_blur: u16,
    /// Cartoon: flat colours with ink outlines (0..1000).
    pub cartoon: u16,
    /// Pixelate: big square blocks, larger with more amount (0..1000).
    pub pixelate: u16,
    /// Sketch: a pencil drawing on paper (0..1000).
    pub sketch: u16,
    /// Ripple: the picture wobbles like heat haze or water (0..1000).
    pub ripple: u16,
    /// Neon edges: glowing coloured outlines on black (0..1000).
    pub neon_edges: u16,
    /// Swirl: the middle of the picture twists round (0..1000).
    pub swirl: u16,
    /// Outline: a white border round the see-through edges of a sticker, cut-out or logo (0..1000).
    pub outline: u16,
    /// Drop shadow: a soft shadow down and to the right of see-through pictures (0..1000).
    pub drop_shadow: u16,
    /// Lens flare: a warm light source with streak and ghosts (0..1000).
    pub lens_flare: u16,
}

impl ClipEffects {
    pub fn is_valid(&self) -> bool {
        [
            self.blur,
            self.sharpen,
            self.vignette,
            self.glow,
            self.grain,
            self.denoise,
            self.smooth_skin,
            self.rgb_split,
            self.shake,
            self.posterize,
            self.vhs,
            self.kaleidoscope,
            self.tilt_shift,
            self.bulge,
            self.glitch,
            self.halftone,
            self.zoom_blur,
            self.cartoon,
            self.pixelate,
            self.sketch,
            self.ripple,
            self.neon_edges,
            self.swirl,
            self.outline,
            self.drop_shadow,
            self.lens_flare,
        ]
        .iter()
        .all(|v| *v <= 1000)
    }
}

/// Chroma key: pixels near `color` become see-through.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ChromaKey {
    /// The screen colour as 0xRRGGBB (sRGB).
    pub color: u32,
    /// How far from the colour still counts as screen, thousandths (0..=1000).
    pub tolerance: u16,
    /// Width of the soft edge beyond the tolerance, thousandths (0..=1000).
    pub softness: u16,
    /// How much screen colour to take out of the edges, thousandths (0..=1000).
    pub spill: u16,
}

impl ChromaKey {
    /// A green screen with settings that suit most footage.
    pub const GREEN: Self = Self {
        color: 0x00_B1_40,
        tolerance: 200,
        softness: 100,
        spill: 500,
    };
}

/// A luma key: the picture stays where its brightness is from `low` to
/// `high` (thousandths) and fades to see-through over `softness` beyond
/// either end. Keying out black is `low` > 0 with `high` 1000.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LumaKey {
    pub low: u16,
    pub high: u16,
    pub softness: u16,
}

impl LumaKey {
    /// Keep the bright parts, drop near-black (light leaks, fire, sparks on black).
    pub const BLACK: Self = Self {
        low: 80,
        high: 1000,
        softness: 120,
    };

    pub fn is_valid(&self) -> bool {
        self.low <= self.high && self.high <= 1000 && self.softness <= 500
    }
}

/// Tone curves: each a list of (input, output) points in thousandths,
/// inputs strictly rising. An empty list is the straight line.
///
/// The hue-vs curves take the hue (0..1000 is once round the wheel, and the
/// curve wraps) and give a change where 500 is none: `hue_hue` turns the hue
/// up to half a turn either way, `hue_sat` and `hue_lum` scale saturation
/// and brightness from 0 to twice. An empty list is the flat line at 500.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ClipCurves {
    pub master: Vec<(u16, u16)>,
    pub red: Vec<(u16, u16)>,
    pub green: Vec<(u16, u16)>,
    pub blue: Vec<(u16, u16)>,
    pub hue_hue: Vec<(u16, u16)>,
    pub hue_sat: Vec<(u16, u16)>,
    pub hue_lum: Vec<(u16, u16)>,
}

impl ClipCurves {
    pub const MAX_POINTS: usize = 16;

    pub fn is_identity(&self) -> bool {
        self.all().iter().all(|c| c.is_empty())
    }

    pub fn all(&self) -> [&Vec<(u16, u16)>; 7] {
        [
            &self.master,
            &self.red,
            &self.green,
            &self.blue,
            &self.hue_hue,
            &self.hue_sat,
            &self.hue_lum,
        ]
    }

    pub fn is_valid(&self) -> bool {
        self.all().iter().all(|c| {
            c.is_empty()
                || ((2..=Self::MAX_POINTS).contains(&c.len())
                    && c.iter().all(|&(x, y)| x <= 1000 && y <= 1000)
                    && c.windows(2).all(|w| w[0].0 < w[1].0))
        })
    }
}

/// An HSL qualifier: picks the colours within a hue band (centre and
/// half-width in degrees), a saturation range and a brightness range
/// (thousandths), with a soft edge, and changes only those: hue shift in
/// degrees, saturation in thousandths (1000 unchanged) and brightness
/// offset in thousandths.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClipQualifier {
    pub hue: u16,
    pub hue_width: u16,
    pub sat_min: u16,
    pub sat_max: u16,
    pub luma_min: u16,
    pub luma_max: u16,
    pub soft: u16,
    pub hue_shift: i16,
    pub sat: u16,
    pub luma: i16,
}

impl ClipQualifier {
    pub fn is_valid(&self) -> bool {
        self.hue < 360
            && (1..=180).contains(&self.hue_width)
            && self.sat_min <= self.sat_max
            && self.sat_max <= 1000
            && self.luma_min <= self.luma_max
            && self.luma_max <= 1000
            && self.soft <= 500
            && (-180..=180).contains(&self.hue_shift)
            && self.sat <= 2000
            && (-500..=500).contains(&self.luma)
    }

    fn fields(&self) -> [i64; 10] {
        [
            self.hue.into(),
            self.hue_width.into(),
            self.sat_min.into(),
            self.sat_max.into(),
            self.luma_min.into(),
            self.luma_max.into(),
            self.soft.into(),
            self.hue_shift.into(),
            self.sat.into(),
            self.luma.into(),
        ]
    }

    /// Stored form: ten numbers joined by ':'.
    pub fn to_text(&self) -> String {
        self.fields().map(|v| v.to_string()).join(":")
    }

    pub fn from_text(s: &str) -> Option<Self> {
        let v: Vec<i64> = s
            .split(':')
            .map(|p| p.parse().ok())
            .collect::<Option<_>>()?;
        let [h, w, s0, s1, l0, l1, soft, shift, sat, luma] = v.try_into().ok()?;
        let q = Self {
            hue: u16::try_from(h).ok()?,
            hue_width: u16::try_from(w).ok()?,
            sat_min: u16::try_from(s0).ok()?,
            sat_max: u16::try_from(s1).ok()?,
            luma_min: u16::try_from(l0).ok()?,
            luma_max: u16::try_from(l1).ok()?,
            soft: u16::try_from(soft).ok()?,
            hue_shift: i16::try_from(shift).ok()?,
            sat: u16::try_from(sat).ok()?,
            luma: i16::try_from(luma).ok()?,
        };
        q.is_valid().then_some(q)
    }
}

/// A rectangle or ellipse over the clip's picture, in thousandths of the
/// A picture's frame: rounded corners, a border and a drop shadow, as
/// picture-in-picture and camera bubbles usually have. Sizes are
/// thousandths of the shorter side of the (cropped) picture.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ClipFrame {
    /// Corner roundness: 0 square, 1000 fully round (a square picture
    /// becomes a circle).
    pub radius: u16,
    /// Border width, 0 (none) to `FRAME_BORDER_MAX`.
    pub border: u16,
    /// Border colour, "#rrggbb".
    pub border_color: String,
    /// Drop shadow strength, 0 (none) to 1000.
    pub shadow: u16,
}

pub const FRAME_RADIUS_MAX: u16 = 1000;
pub const FRAME_BORDER_MAX: u16 = 100;
pub const FRAME_SHADOW_MAX: u16 = 1000;

impl ClipFrame {
    /// Nothing drawn: square, no border, no shadow.
    pub fn is_plain(&self) -> bool {
        self.radius == 0 && self.border == 0 && self.shadow == 0
    }

    /// "radius,border,shadow,rrggbb", as stored.
    pub fn encode(&self) -> String {
        format!(
            "{},{},{},{}",
            self.radius,
            self.border,
            self.shadow,
            self.border_color.trim_start_matches('#')
        )
    }

    /// Read a stored frame; `None` when it does not parse or is out of range.
    pub fn decode(s: &str) -> Option<Self> {
        let mut it = s.split(',');
        let radius: u16 = it.next()?.parse().ok()?;
        let border: u16 = it.next()?.parse().ok()?;
        let shadow: u16 = it.next()?.parse().ok()?;
        let hex = it.next()?;
        if it.next().is_some() {
            return None;
        }
        let f = Self {
            radius,
            border,
            border_color: format!("#{}", hex.to_ascii_lowercase()),
            shadow,
        };
        f.valid().then_some(f)
    }

    /// In range, with a "#rrggbb" colour.
    pub fn valid(&self) -> bool {
        let c = self.border_color.as_bytes();
        self.radius <= FRAME_RADIUS_MAX
            && self.border <= FRAME_BORDER_MAX
            && self.shadow <= FRAME_SHADOW_MAX
            && c.len() == 7
            && c[0] == b'#'
            && c[1..].iter().all(u8::is_ascii_hexdigit)
    }
}

/// picture (so it moves, turns and scales with the clip). Inside shows,
/// outside is see-through, unless inverted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ClipMask {
    pub ellipse: bool,
    /// Centre, 0..=1000 across and down.
    pub x: u16,
    pub y: u16,
    /// Size, 1..=1000 of the picture's width and height.
    pub width: u16,
    pub height: u16,
    /// Soft edge inward from the shape, 0..=500 thousandths of the width.
    pub feather: u16,
    pub invert: bool,
}

impl ClipMask {
    pub fn is_valid(&self) -> bool {
        self.x <= 1000
            && self.y <= 1000
            && (1..=1000).contains(&self.width)
            && (1..=1000).contains(&self.height)
            && self.feather <= 500
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Transform {
    /// Move right, in thousandths of the frame width, -2000..=2000.
    pub x: i32,
    /// Move up, in thousandths of the frame height, -2000..=2000.
    pub y: i32,
    /// Size in thousandths, 10..=8000; 1000 is unchanged.
    pub scale: i32,
    /// Anticlockwise, in tenths of a degree, -3600..=3600.
    pub rotation: i32,
    /// Crop from each side in thousandths of the picture, 0..=1000; left and
    /// right together (and top and bottom together) must leave some picture.
    pub crop_left: i32,
    pub crop_right: i32,
    pub crop_top: i32,
    pub crop_bottom: i32,
}

/// Hard left.
pub const PAN_MIN: i16 = -100;
/// Hard right.
pub const PAN_MAX: i16 = 100;

/// Which single-number property a level keyframe animates.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Level {
    /// Thousandths, 0..=OPACITY_FULL.
    Opacity,
    /// Millibels, VOLUME_MIN_MB..=VOLUME_MAX_MB.
    Volume,
    /// The picture effects, each in thousandths (0..=1000) like ClipEffects.
    Blur,
    Sharpen,
    Vignette,
    Glow,
    Grain,
    /// Stereo position, PAN_MIN..=PAN_MAX.
    Pan,
}

/// Animated picture effects: keys for each of ClipEffects' amounts.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct EffectKeys {
    pub blur: Vec<LevelKey>,
    pub sharpen: Vec<LevelKey>,
    pub vignette: Vec<LevelKey>,
    pub glow: Vec<LevelKey>,
    pub grain: Vec<LevelKey>,
}

impl EffectKeys {
    pub fn is_empty(&self) -> bool {
        [
            &self.blur,
            &self.sharpen,
            &self.vignette,
            &self.glow,
            &self.grain,
        ]
        .iter()
        .all(|k| k.is_empty())
    }
}

impl Level {
    /// Every keyable level, in a fixed order.
    pub const ALL: [Level; 8] = [
        Self::Opacity,
        Self::Volume,
        Self::Blur,
        Self::Sharpen,
        Self::Vignette,
        Self::Glow,
        Self::Grain,
        Self::Pan,
    ];

    pub fn parse(s: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|l| l.name() == s)
    }

    /// The name used in the app ("opacity", "blur"...).
    pub fn name(self) -> &'static str {
        match self {
            Self::Opacity => "opacity",
            Self::Volume => "volume",
            Self::Blur => "blur",
            Self::Sharpen => "sharpen",
            Self::Vignette => "vignette",
            Self::Glow => "glow",
            Self::Grain => "grain",
            Self::Pan => "pan",
        }
    }

    /// The stored field name.
    pub fn field(self) -> &'static str {
        match self {
            Self::Opacity => "op_keys",
            Self::Volume => "vol_keys",
            Self::Blur => "blur_keys",
            Self::Sharpen => "sharpen_keys",
            Self::Vignette => "vignette_keys",
            Self::Glow => "glow_keys",
            Self::Grain => "grain_keys",
            Self::Pan => "pan_keys",
        }
    }

    pub fn is_valid(self, value: i32) -> bool {
        match self {
            Self::Opacity => (0..=i32::from(OPACITY_FULL)).contains(&value),
            Self::Volume => (VOLUME_MIN_MB..=VOLUME_MAX_MB).contains(&value),
            Self::Pan => (i32::from(PAN_MIN)..=i32::from(PAN_MAX)).contains(&value),
            _ => (0..=1000).contains(&value),
        }
    }
}

/// How a value travels from one keyframe to the next. It belongs to the
/// earlier key of the pair; the last key's easing is unused.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Ease {
    /// A straight line.
    #[default]
    Linear,
    /// Starts slowly, arrives at speed.
    In,
    /// Leaves at speed, settles gently.
    Out,
    /// Slow at both ends.
    InOut,
    /// Overshoots the next key a little, then settles on it.
    Back,
    /// Bounces into the next key.
    Bounce,
    /// Holds the value until the next key, then jumps.
    Hold,
}

/// Easing names, in the order of [`Ease`].
pub const EASES: [&str; 7] = ["linear", "in", "out", "in-out", "back", "bounce", "hold"];

impl Ease {
    const ALL: [Self; 7] = [
        Self::Linear,
        Self::In,
        Self::Out,
        Self::InOut,
        Self::Back,
        Self::Bounce,
        Self::Hold,
    ];

    pub fn parse(s: &str) -> Option<Self> {
        EASES.iter().position(|n| *n == s).map(|i| Self::ALL[i])
    }

    pub fn name(self) -> &'static str {
        EASES[Self::ALL.iter().position(|e| *e == self).unwrap_or(0)]
    }

    /// The easing that looks the same played backwards.
    pub fn mirrored(self) -> Self {
        match self {
            Self::In => Self::Out,
            Self::Out => Self::In,
            e => e,
        }
    }
}

/// One keyframe of a single number, at a time in the clip's media.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LevelKey {
    pub at: Flicks,
    pub value: i32,
    /// How the value moves on to the next key.
    pub ease: Ease,
}

/// One transform keyframe, at a time in the clip's media.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TransformKey {
    pub at: Flicks,
    pub transform: Transform,
    /// How the transform moves on to the next key.
    pub ease: Ease,
}

impl Default for Transform {
    fn default() -> Self {
        Self {
            x: 0,
            y: 0,
            scale: 1000,
            rotation: 0,
            crop_left: 0,
            crop_right: 0,
            crop_top: 0,
            crop_bottom: 0,
        }
    }
}

impl Transform {
    /// Allowed range of each field, in declaration order, with its key in
    /// the document.
    pub const FIELDS: [(&'static str, i32, i32); 8] = [
        ("tf_x", -2000, 2000),
        ("tf_y", -2000, 2000),
        ("tf_scale", 10, 8000),
        ("tf_rotation", -3600, 3600),
        ("tf_crop_left", 0, 1000),
        ("tf_crop_right", 0, 1000),
        ("tf_crop_top", 0, 1000),
        ("tf_crop_bottom", 0, 1000),
    ];

    pub fn values(&self) -> [i32; 8] {
        [
            self.x,
            self.y,
            self.scale,
            self.rotation,
            self.crop_left,
            self.crop_right,
            self.crop_top,
            self.crop_bottom,
        ]
    }

    pub fn from_values(v: [i32; 8]) -> Self {
        Self {
            x: v[0],
            y: v[1],
            scale: v[2],
            rotation: v[3],
            crop_left: v[4],
            crop_right: v[5],
            crop_top: v[6],
            crop_bottom: v[7],
        }
    }

    pub fn is_valid(&self) -> bool {
        self.values()
            .iter()
            .zip(Self::FIELDS)
            .all(|(v, (_, lo, hi))| (lo..=hi).contains(v))
            && self.crop_left + self.crop_right < 1000
            && self.crop_top + self.crop_bottom < 1000
    }

    pub fn is_identity(&self) -> bool {
        *self == Self::default()
    }

    /// Straight-line blend from `self` (f = 0) to `to` (f = 1), rounded.
    pub fn lerp(&self, to: &Transform, f: f64) -> Transform {
        let a = self.values();
        let b = to.values();
        let mut v = [0; 8];
        for i in 0..8 {
            v[i] = (f64::from(a[i]) + (f64::from(b[i]) - f64::from(a[i])) * f).round() as i32;
        }
        Transform::from_values(v)
    }
}

/// Slowest and fastest clip speed, in thousandths (0.1x to 10x).
pub const SPEED_MIN: u32 = 100;
pub const SPEED_MAX: u32 = 10_000;
/// Normal speed.
pub const SPEED_NORMAL: u32 = 1000;
/// Most parts a speed ramp may cut a clip into.
pub const MAX_RAMP_STEPS: usize = 24;

impl ClipView {
    /// A clip the app draws itself (a title or an adjustment layer): no
    /// media file, so it can be any length and has no source to slip.
    pub fn generated(&self) -> bool {
        self.title.is_some() || self.adjustment
    }

    pub fn end(&self) -> Flicks {
        self.start + self.duration
    }

    /// How much media `timeline` of this clip plays through, at its speed.
    pub fn source_span(&self, timeline: Flicks) -> Flicks {
        if self.freeze {
            return Flicks::ZERO;
        }
        timeline * i64::from(self.speed) / i64::from(SPEED_NORMAL)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TrackView {
    pub id: String,
    pub kind: TrackKind,
    pub name: String,
    /// Sorted by start time.
    pub clips: Vec<ClipView>,
    /// Mixer state of the track; all off for a new track.
    pub flags: TrackFlags,
    /// Fader level in millibels (VOLUME_MIN_MB..=VOLUME_MAX_MB); 0 is unchanged.
    pub volume_mb: i32,
    /// Stereo position of the track, PAN_MIN ..= PAN_MAX; 0 is centre.
    pub pan: i16,
    /// Sound processing before the fader; flat and off for a new track.
    pub fx: TrackFx,
    /// Where the track's sound goes after its fader.
    pub routing: TrackRouting,
}

/// Where a track's sound goes: its output (a mix bus id, or "" for the
/// master) and one send, a copy of the sound after the fader at
/// `send_mb` millibels into another bus ("" for none).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TrackRouting {
    pub out: String,
    pub send: String,
    pub send_mb: i32,
}

/// A mix bus: tracks sent to it are summed, processed with its own EQ,
/// compressor, reverb and limiter, then go through its fader to the master.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MixBus {
    pub id: String,
    pub name: String,
    pub volume_mb: i32,
    pub muted: bool,
    pub fx: TrackFx,
}

/// Most mix buses a project can have.
pub const MIX_BUSES_MAX: usize = 16;

/// A track's EQ (low shelf, mid bell, high shelf; millibels of boost or
/// cut, EQ_RANGE_MB each), a voice compressor switch and a clean-up switch
/// (rumble cut plus a gate that lowers background noise between words),
/// a de-esser (tames sharp "s" sounds), a reverb send and a limiter (keeps
/// peaks under -1 dBFS).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TrackFx {
    pub eq_low: i32,
    pub eq_mid: i32,
    pub eq_high: i32,
    pub compressor: bool,
    pub clean: bool,
    pub de_ess: bool,
    pub reverb: bool,
    pub limiter: bool,
}

/// Most boost or cut each EQ band allows, millibels.
pub const EQ_RANGE_MB: i32 = 1500;

/// How a track plays. `muted` silences its sound (a video track's too),
/// `solo` plays only soloed tracks' sound while any track is soloed, and
/// `hidden` takes a video track's picture out of the viewer and export.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TrackFlags {
    pub muted: bool,
    pub solo: bool,
    pub hidden: bool,
    /// Clips on a locked track cannot be changed, moved or deleted, and
    /// nothing can be put on it.
    pub locked: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectView {
    pub settings: ProjectSettings,
    /// Media by id, sorted by id.
    pub media: Vec<(String, MediaInfo)>,
    /// Tracks in display order.
    pub tracks: Vec<TrackView>,
    /// Timeline markers, by time then id.
    pub markers: Vec<MarkerView>,
    /// Colour look-up tables stored in the project, by id (data not included;
    /// read it with `Project::lut_data`).
    pub luts: Vec<LutInfo>,
    /// Beats of the music, as timeline times, ascending: drawn on the ruler
    /// and snapped to. Empty when none were marked.
    pub beats: Vec<Flicks>,
    /// Mix buses, in the order they were added.
    pub mix_buses: Vec<MixBus>,
    /// Rating, tags and notes of media that has any, by media id.
    pub media_meta: Vec<(String, MediaMeta)>,
    /// Saved searches of the media pool, by name then id.
    pub bins: Vec<SmartBin>,
    /// Nested timelines (compound clips), by id. Their clips play where a
    /// clip of their media sits on the timeline.
    pub sequences: Vec<SequenceView>,
    /// Favourite parts of media files, by media then start.
    pub favourites: Vec<FavouriteView>,
}

/// A favourite part of a media file, marked in the source viewer, to put on
/// the timeline again without finding it twice.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FavouriteView {
    pub id: String,
    pub media: String,
    /// Start and end inside the file.
    pub from: Flicks,
    pub to: Flicks,
    pub name: String,
}

/// Longest favourite name, in characters.
pub const FAVOURITE_NAME_CHARS_MAX: usize = 80;

/// A nested timeline: tracks whose clips start at 0, played by every clip
/// of its media (fingerprint "seq:<id>").
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SequenceView {
    pub id: String,
    pub name: String,
    /// The media entry clips use to place it.
    pub media: String,
    pub tracks: Vec<TrackView>,
    /// A timeline of its own (made with New timeline), not a compound clip.
    pub timeline: bool,
}

/// Most beats a project keeps (an hour at 240 BPM).
pub const BEATS_MAX: usize = 14_400;

/// A 3D colour look-up table kept in the project.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LutInfo {
    pub id: String,
    pub name: String,
    /// Points per side (2 to 65).
    pub size: u16,
}

/// Points per side a LUT may have.
pub const LUT_SIZES: std::ops::RangeInclusive<u16> = 2..=65;

/// A named point on the timeline (chapters, notes, sync points).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MarkerView {
    pub id: String,
    pub at: Flicks,
    pub name: String,
    /// Colour (one of CLIP_LABELS), or None for the default.
    pub colour: Option<String>,
    /// A longer note (review comment); empty when none.
    pub note: String,
    /// A review note that has been dealt with.
    pub done: bool,
    /// How long the marker runs from `at`; zero for a plain point marker.
    pub length: Flicks,
}

/// Longest marker note, in characters.
pub const MARKER_NOTE_CHARS_MAX: usize = 2000;

/// Longest clip name, in characters.
pub const CLIP_NAME_CHARS_MAX: usize = 80;

impl ProjectView {
    /// The rating, tags and note of a piece of media (default when none).
    pub fn meta(&self, media: &str) -> MediaMeta {
        self.media_meta
            .iter()
            .find(|(id, _)| id == media)
            .map(|(_, m)| m.clone())
            .unwrap_or_default()
    }

    /// A track of the timeline or of a nested sequence.
    pub fn track(&self, id: &str) -> Option<&TrackView> {
        self.tracks
            .iter()
            .chain(self.sequences.iter().flat_map(|s| s.tracks.iter()))
            .find(|t| t.id == id)
    }

    /// The sequence a nested track belongs to.
    pub fn sequence_of_track(&self, track: &str) -> Option<&SequenceView> {
        self.sequences
            .iter()
            .find(|s| s.tracks.iter().any(|t| t.id == track))
    }

    pub fn clip(&self, id: &str) -> Option<(&TrackView, &ClipView)> {
        self.tracks
            .iter()
            .chain(self.sequences.iter().flat_map(|s| s.tracks.iter()))
            .find_map(|t| t.clips.iter().find(|c| c.id == id).map(|c| (t, c)))
    }

    pub fn sequence(&self, id: &str) -> Option<&SequenceView> {
        self.sequences.iter().find(|s| s.id == id)
    }

    pub fn media(&self, id: &str) -> Option<&MediaInfo> {
        self.media
            .iter()
            .find(|(m, _)| m == id)
            .map(|(_, info)| info)
    }
}

/// A clip read from another editor's timeline file (see `Project::import_timeline`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ImportClip {
    pub media: String,
    pub start: Flicks,
    pub source_in: Flicks,
    pub duration: Flicks,
    /// Thousandths, 1000 = normal.
    pub speed: u32,
    pub reversed: bool,
    pub dissolve: Flicks,
    /// Picture only: the clip's sound is left out (a multicam cut takes
    /// its sound from the angles).
    pub silent: bool,
}

/// A track read from another editor's timeline file; clips in time order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ImportTrack {
    pub kind: TrackKind,
    pub name: String,
    pub clips: Vec<ImportClip>,
}

/// A clip's whole colour look, as kept in the stills gallery: grade, curves,
/// effects, qualifier and LUT (`lut` empty = none).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Look {
    pub grade: Grade,
    pub curves: ClipCurves,
    pub effects: ClipEffects,
    pub qualifier: Option<ClipQualifier>,
    pub lut: String,
    pub lut_mix: u16,
}

/// What the editor notes about a piece of media: a 0 to 5 star rating,
/// tags and a free note. `MediaMeta::default()` is "nothing noted".
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct MediaMeta {
    pub rating: u8,
    pub tags: Vec<String>,
    pub note: String,
}

/// A saved media pool search (smart bin): the pool shows what matches `query`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SmartBin {
    pub id: String,
    pub name: String,
    pub query: String,
}

pub const RATING_MAX: u8 = 5;
pub const TAGS_MAX: usize = 20;
pub const TAG_CHARS_MAX: usize = 40;
pub const NOTE_CHARS_MAX: usize = 2000;
pub const BIN_NAME_CHARS_MAX: usize = 60;
pub const BIN_QUERY_CHARS_MAX: usize = 300;

impl MediaMeta {
    /// Tags trimmed, empty ones dropped and repeats (ignoring case) left out,
    /// keeping the first spelling; the note trimmed.
    pub fn normalised(&self) -> MediaMeta {
        let mut tags: Vec<String> = Vec::new();
        for t in &self.tags {
            let t = t.trim();
            if !t.is_empty() && !tags.iter().any(|k| k.to_lowercase() == t.to_lowercase()) {
                tags.push(t.to_string());
            }
        }
        MediaMeta {
            rating: self.rating,
            tags,
            note: self.note.trim().to_string(),
        }
    }

    /// Checked after `normalised`.
    pub fn is_valid(&self) -> bool {
        self.rating <= RATING_MAX
            && self.tags.len() <= TAGS_MAX
            && self
                .tags
                .iter()
                .all(|t| t.chars().count() <= TAG_CHARS_MAX && !t.contains(['\n', ',']))
            && self.note.chars().count() <= NOTE_CHARS_MAX
    }
}

/// Groups of clip settings that "Paste attributes" copies.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Attribute {
    /// Position, scale, rotation, crop, anchor and their keyframes.
    Motion,
    /// Opacity, blend mode and opacity keyframes.
    Opacity,
    /// Grade, curves, qualifier and LUT.
    Color,
    /// Blur, sharpen, vignette, glow, grain and their keyframes.
    Effects,
    /// Chroma key, luma key and shape mask.
    Keying,
    /// Volume, pan, clip sound and their keyframes.
    Audio,
}

impl Attribute {
    pub const ALL: [Attribute; 6] = [
        Self::Motion,
        Self::Opacity,
        Self::Color,
        Self::Effects,
        Self::Keying,
        Self::Audio,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::Motion => "motion",
            Self::Opacity => "opacity",
            Self::Color => "color",
            Self::Effects => "effects",
            Self::Keying => "keying",
            Self::Audio => "audio",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|a| a.name() == s)
    }
}

/// Colour labels a clip can carry, as the app names them.
pub const CLIP_LABELS: [&str; 8] = [
    "red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink",
];

/// Picture rates a clip can be stepped to for a stop-motion look.
pub const STOP_MOTION_RATES: [u8; 4] = [6, 8, 12, 15];

/// Voice effects a clip's sound can take (pitch shifts and character filters).
pub const VOICES: [&str; 11] = [
    "deep",
    "high",
    "chipmunk",
    "robot",
    "telephone",
    "radio",
    "megaphone",
    "underwater",
    "monster",
    "echo",
    "cave",
];
