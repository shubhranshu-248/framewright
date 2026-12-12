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
    BlendMode, ChromaKey, ClipCurves, ClipEffects, ClipMask, ClipQualifier, ClipView,
    DISSOLVE_KINDS, EQ_RANGE_MB, Grade, ImportClip, ImportTrack, LUT_SIZES, Level, LevelKey, Look,
    LumaKey, LutInfo, MAX_RAMP_STEPS, MIX_BUSES_MAX, MarkerView, MaskKey, MediaInfo, MixBus,
    OPACITY_FULL, ProjectSettings, ProjectView, SPEED_MAX, SPEED_MIN, SPEED_NORMAL, TitleStyle,
    TrackFlags, TrackFx, TrackKind, TrackRouting, TrackView, Transform, TransformKey, TrimEdge,
    VOLUME_MAX_MB, VOLUME_MIN_MB,
};
pub use store::{Project, ProjectError, SCHEMA_VERSION};

pub use fw_core::Flicks;
