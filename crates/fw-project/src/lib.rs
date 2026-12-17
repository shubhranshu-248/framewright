//! fw-project: the Framewright project document.
//!
//! The project is a Loro CRDT document (ADR-004), so autosave, undo and,
//! later, real-time collaboration all come from the same operation log.
//! Every edit goes through [`Project`], which checks it first (no clip
//! overlaps another on its track, no clip reaches outside its media) and
//! then commits it as one named, undoable step. All times are integer
//! [`Flicks`], so edits are exact for every frame and sample rate.
//!
//! The document never contains media, only references to it (P-4).

#![deny(warnings)]

mod model;
mod store;

pub use model::{
    Attribute, BIN_NAME_CHARS_MAX, BIN_QUERY_CHARS_MAX, BlendMode, CLIP_LABELS,
    CLIP_NAME_CHARS_MAX, ChromaKey, ClipCurves, ClipEffects, ClipFrame, ClipMask, ClipQualifier,
    ClipView, DISSOLVE_KINDS, EASES, EQ_RANGE_MB, Ease, EffectKeys, FAVOURITE_NAME_CHARS_MAX,
    FavouriteView, Grade, ImportClip, ImportTrack, LUT_SIZES, Level, LevelKey, Look, LumaKey,
    LutInfo, MARKER_NOTE_CHARS_MAX, MAX_RAMP_STEPS, MIX_BUSES_MAX, MarkerView, MaskKey, MediaInfo,
    MediaMeta, MixBus, NOTE_CHARS_MAX, OPACITY_FULL, PAN_MAX, PAN_MIN, ProjectSettings,
    ProjectView, RATING_MAX, SPEED_MAX, SPEED_MIN, SPEED_NORMAL, SequenceView, SmartBin,
    TAG_CHARS_MAX, TAGS_MAX, TitleStyle, TrackFlags, TrackFx, TrackKind, TrackRouting, TrackView,
    Transform, TransformKey, TrimEdge, VOLUME_MAX_MB, VOLUME_MIN_MB,
};
pub use store::{
    Cue, MAX_UNDO_STEPS, Project, ProjectError, SCHEMA_VERSION, Slide, SlideMusic, TITLE_WORDS_MAX,
    magnetic_slot,
};

pub use fw_core::Flicks;
