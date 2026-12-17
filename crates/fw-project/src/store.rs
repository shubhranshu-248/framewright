//! The Loro-backed document and its checked edit operations.

use std::collections::HashMap;

use fw_core::Flicks;
use loro::{ExportMode, LoroDoc, LoroMap, LoroMovableList, LoroValue, UndoManager};

use crate::model::{
    BEATS_MAX, BIN_NAME_CHARS_MAX, BIN_QUERY_CHARS_MAX, BlendMode, CLIP_LABELS, ChromaKey,
    ClipCurves, ClipEffects, ClipFrame, ClipMask, ClipQualifier, ClipView, DISSOLVE_KINDS,
    EQ_RANGE_MB, Ease, EffectKeys, Grade, ImportTrack, LUT_SIZES, Level, LevelKey, Look, LumaKey,
    LutInfo, MAX_RAMP_STEPS, MIX_BUSES_MAX, MarkerView, MaskKey, MediaInfo, MediaMeta, MixBus,
    OPACITY_FULL, PAN_MAX, PAN_MIN, ProjectSettings, ProjectView, SPEED_MAX, SPEED_MIN,
    SPEED_NORMAL, SequenceView, SmartBin, TitleStyle, TrackFlags, TrackFx, TrackKind, TrackRouting,
    TrackView, Transform, TransformKey, TrimEdge, VOLUME_MAX_MB, VOLUME_MIN_MB,
};

mod arrange;
mod attributes;
mod behind;
mod bleep;
mod boomerang;
mod clip_names;
mod compound;
mod disable;
mod duplicate_track;
mod favourites;
mod fit_fill;
mod flip;
mod follow;
mod frame;
mod grades;
mod insert_space;
mod join;
mod light;
mod link;
mod magnetic;
mod many_fades;
mod marker_notes;
mod marker_range;
mod media_cleanup;
mod mute;
mod paste_insert;
mod range_edit;
mod remix;
mod repeat;
mod retime;
#[cfg(test)]
mod rollback_tests;
mod slideshow;
mod source_edit;
mod speed_up;
mod split_many;
mod stop_motion;
mod timelines;
mod titles;
mod transforms;
pub use magnetic::magnetic_slot;
pub use slideshow::{Slide, SlideMusic};

/// Version of the document layout. Older files are migrated on open; newer
/// ones are refused rather than silently downgraded (ADR-004).
pub const SCHEMA_VERSION: i64 = 1;

/// Bytes at the start of a saved project so a wrong file fails clearly.
const MAGIC: &[u8; 4] = b"FWPJ";
/// How many edits Undo can step back through (and History lists).
pub const MAX_UNDO_STEPS: usize = 10_000;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum ProjectError {
    #[error("no media with id {0}")]
    UnknownMedia(String),
    #[error("no track with id {0}")]
    UnknownTrack(String),
    #[error("no clip with id {0}")]
    UnknownClip(String),
    #[error("a clip must last at least one flick")]
    EmptyClip,
    #[error("clips cannot start before zero")]
    NegativeStart,
    #[error("the clip would reach outside its source media")]
    OutsideSource,
    #[error("the clip would overlap clip {0} on the same track")]
    Overlap(String),
    #[error("{0} media cannot go on a {1} track")]
    WrongTrackKind(&'static str, &'static str),
    #[error("volume must be between -60 dB and +12 dB, got {0} millibels")]
    InvalidVolume(i32),
    #[error("fades cannot be negative or longer than the clip together")]
    InvalidFade,
    #[error("a dissolve cannot be negative or longer than the clip")]
    InvalidDissolve,
    #[error("a colour correction value is out of range")]
    InvalidGrade,
    #[error("a position, size, rotation or crop value is out of range")]
    InvalidTransform,
    #[error("a track name must be 1 to 60 characters")]
    InvalidTrackName,
    #[error("a clip can have at most 512 keyframes")]
    TooManyKeys,
    #[error("media {0} is still used by clips on the timeline")]
    MediaInUse(String),
    #[error("a media name must be 1 to 200 characters")]
    InvalidMediaName,
    #[error(
        "a rating is 0 to 5 stars; up to 20 tags of up to 40 characters (no commas); notes up to 2000 characters"
    )]
    InvalidMediaMeta,
    #[error("slow motion frames must be repeat, blend or ai, got {0}")]
    InvalidSlowFrames(String),
    #[error("unknown voice effect {0}")]
    InvalidVoice(String),
    #[error("a smart bin needs a name (up to 60 characters) and a search (up to 300)")]
    InvalidBin,
    #[error("no smart bin with id {0}")]
    UnknownBin(String),
    #[error(
        "a freeze frame needs a video or audio clip (not a title or another freeze) and a time inside it"
    )]
    CannotFreeze,
    #[error("each EQ band must be between -15 dB and +15 dB")]
    InvalidEq,
    #[error("a LUT needs a name, 2 to 65 points per side and size³ × 3 values")]
    InvalidLut,
    #[error("a chroma key needs a colour 0xRRGGBB and settings from 0 to 1000")]
    InvalidKey,
    #[error("a mask needs a centre 0 to 1000, a size 1 to 1000 and a feather 0 to 500")]
    InvalidMask,
    #[error("each curve needs 2 to 16 points from 0 to 1000, inputs rising")]
    InvalidCurves,
    #[error(
        "a qualifier needs a hue 0 to 359, a width 1 to 180, ranges from 0 to 1000 and adjustments in range"
    )]
    InvalidQualifier,
    #[error("a luma key needs low at or under high, both 0 to 1000, and softness 0 to 500")]
    InvalidLumaKey,
    #[error("effect amounts must be from 0 to 1000")]
    InvalidEffect,
    #[error("unknown LUT {0}")]
    UnknownLut(String),
    #[error("LUT {0} is still used by clips")]
    LutInUse(String),
    #[error("pan {0} is outside -100 (left) to 100 (right)")]
    InvalidPan(i16),
    #[error("unknown clip colour label {0:?}")]
    InvalidLabel(String),
    #[error("a marker note can be at most {0} characters")]
    MarkerNoteTooLong(usize),
    #[error("a favourite must be a part of its file that lasts at least one flick")]
    InvalidFavourite,
    #[error("no favourite with id {0}")]
    UnknownFavourite(String),
    #[error("there is no keyframe at that time")]
    NoKey,
    #[error("keyframe value {0} is out of range")]
    InvalidKeyValue(i32),
    #[error("speed must be 0.1x to 10x (100 to 10000 thousandths), and titles have no speed")]
    InvalidSpeed,
    #[error(
        "project settings need a name, an even frame size from 16 to 8192 and a frame rate from 1 to 240 fps"
    )]
    InvalidSettings,
    #[error("there is no clip right after this one to roll into")]
    NoCut,
    #[error("titles have no media to slip")]
    CannotSlip,
    #[error("only a video clip with sound, not yet detached, can have its sound detached")]
    CannotDetach,
    #[error("track {0} is locked")]
    TrackLocked(String),
    #[error("only a clip of a moving picture or sound can play backwards")]
    CannotReverse,
    #[error("a boomerang needs a moving video clip and 1 to 4 bounces")]
    CannotBoomerang,
    #[error(
        "only two touching parts of one clip, cut apart and otherwise unchanged in speed and direction, can join"
    )]
    CannotJoin,
    #[error("linking needs two or more clips on unlocked tracks")]
    CannotLink,
    #[error("a range marker must end after it starts")]
    InvalidMarkerLength,
    #[error("that would take more than {0} copies; pick a shorter stretch")]
    TooManyRepeats(usize),
    #[error("only a title can follow, and only a video clip with a mask")]
    CannotFollow,
    #[error("stop motion steps at 6, 8, 12 or 15 pictures a second, got {0}")]
    InvalidStopMotion(u8),
    #[error("titles and adjustment layers have no media to replace")]
    CannotReplace,
    #[error("too many beats ({0}); the most is 14400")]
    TooManyBeats(usize),
    #[error("no marker with id {0}")]
    UnknownMarker(String),
    #[error("titles go on video tracks")]
    TitleNeedsVideoTrack,
    #[error("this clip is not a title")]
    NotATitle,
    #[error(
        "title size must be 8 to 400, position 0 to 1000, colour #rrggbb, font sans/serif/mono, weight 300 to 900, align left/center/right, outline 0 to 40, animation none/fade/rise/pop/type"
    )]
    InvalidTitle,
    #[error("a subtitle file needs at least one cue")]
    NoCues,
    #[error("background removal keeps \"people\" or the \"subject\", or \"\" for none")]
    InvalidCutout,
    #[error("face blur strength is 0 (off) to 100")]
    InvalidFaceBlur,
    #[error(
        "a frame has corners 0..1000, a border 0..100 in a #rrggbb colour and a shadow 0..1000"
    )]
    InvalidFrame,
    #[error("faces are hidden with \"blur\", \"pixelate\" or \"bar\"")]
    InvalidFaceStyle,
    #[error("no mix bus with id {0}")]
    UnknownBus(String),
    #[error("a project can have up to 16 mix buses, named in up to 40 characters")]
    InvalidBus,
    #[error("a track cannot send to the bus it already goes to")]
    SendToOwnBus,
    #[error("subtitle cues must be in order and must not overlap")]
    CuesOverlap,
    #[error("the timeline file has no clips this project can use")]
    NothingToImport,
    #[error("a layout needs 2 to 9 clips with a picture")]
    LayoutSize,
    #[error("bleeps need 1 to 500 stretches, in order and not overlapping")]
    InvalidBleeps,
    #[error("a slideshow needs 1 to 500 pictures, each on screen for a while")]
    InvalidSlideshow,
    #[error("the split point must be inside the clip")]
    SplitOutside,
    #[error("opacity must be between 0 and 1000 thousandths, got {0}")]
    InvalidOpacity(u32),
    #[error("this file is not a Framewright project")]
    NotAProject,
    #[error(
        "this project was saved by a newer Framewright (schema {0}); update the app to open it"
    )]
    NewerSchema(i64),
    #[error(
        "a J or L cut needs two neighbouring video clips with sound at normal speed, enough media beyond the cut, and an offset shorter than both clips"
    )]
    CannotSplitEdit,
    #[error("a compound clip needs one or more clips of the timeline, none on a locked track")]
    CannotCompound,
    #[error("this clip is not a compound clip, or it plays at another speed or backwards")]
    NotACompound,
    #[error("a timeline cannot play inside itself")]
    NestsItself,
    #[error("no timeline {0}")]
    UnknownSequence(String),
    #[error("the project file is damaged: {0}")]
    Corrupt(String),
}

type Result<T> = std::result::Result<T, ProjectError>;

fn corrupt(e: impl std::fmt::Display) -> ProjectError {
    ProjectError::Corrupt(e.to_string())
}

/// A project document plus its undo history.
pub struct Project {
    doc: LoroDoc,
    undo: UndoManager,
    undo_labels: Vec<String>,
    redo_labels: Vec<String>,
    next_id: u64,
}

impl Project {
    /// A new, empty project.
    pub fn new(settings: &ProjectSettings) -> Self {
        let doc = LoroDoc::new();
        let meta = doc.get_map("meta");
        // Setup is not an undoable step: it is committed before the undo
        // manager starts listening.
        let set = |k: &str, v: LoroValue| meta.insert(k, v).expect("insert into a fresh map");
        set("schema", SCHEMA_VERSION.into());
        set("name", settings.name.as_str().into());
        set("fps_num", i64::from(settings.fps_num).into());
        set("fps_den", i64::from(settings.fps_den).into());
        set("width", i64::from(settings.width).into());
        set("height", i64::from(settings.height).into());
        set("sample_rate", i64::from(settings.sample_rate).into());
        doc.commit();
        Self::wrap(doc)
    }

    fn wrap(doc: LoroDoc) -> Self {
        let mut undo = UndoManager::new(&doc);
        // Every commit is its own step; edits are already coarse-grained.
        undo.set_merge_interval(0);
        undo.set_max_undo_steps(MAX_UNDO_STEPS);
        let next_id = doc.get_map("clips").len() as u64
            + doc.get_map("media").len() as u64
            + doc.get_map("track_info").len() as u64;
        Self {
            doc,
            undo,
            undo_labels: Vec::new(),
            redo_labels: Vec::new(),
            next_id,
        }
    }

    // ---- ids and commits -------------------------------------------------

    fn new_id(&mut self, prefix: &str) -> String {
        self.next_id += 1;
        // The peer id keeps ids from two editors of one project apart.
        format!("{prefix}{:x}-{:x}", self.doc.peer_id(), self.next_id)
    }

    /// Throw away whatever a failed edit wrote before it failed, so the
    /// next edit does not carry it into its own undo step. Returns whether
    /// anything was undone. Not an undo step itself.
    pub fn rollback_pending(&mut self) -> bool {
        if self.doc.get_pending_txn_len() == 0 {
            return false;
        }
        // Make the partial writes one undo step, then undo it straight
        // away: the undo manager keeps later undo steps consistent, which
        // a hand-made revert would not. The left-over redo entry is never
        // reached because redo follows the History labels, cleared here
        // as after any edit.
        let before = self.undo.undo_count();
        self.doc.commit();
        if self.undo.undo_count() > before {
            let _ = self.undo.undo();
        }
        self.redo_labels.clear();
        true
    }

    fn commit(&mut self, label: &str) {
        self.refresh_sequences();
        let before = self.undo.undo_count();
        let pending = self.doc.get_pending_txn_len() > 0;
        self.doc.set_next_commit_message(label);
        self.doc.commit();
        // An edit that changes nothing (a move to where the clip already
        // is) makes no undo step, so it gets no History entry either. At
        // the cap the step count stays put (the oldest step is dropped), so
        // pending changes are what tell a new step apart.
        let stepped = self.undo.undo_count() > before || (before >= MAX_UNDO_STEPS && pending);
        if stepped {
            self.undo_labels.push(label.to_string());
            self.redo_labels.clear();
            // The undo manager forgets its oldest step past the cap; History
            // must forget the same one, or it lists steps that cannot be undone.
            if self.undo_labels.len() > MAX_UNDO_STEPS {
                let extra = self.undo_labels.len() - MAX_UNDO_STEPS;
                self.undo_labels.drain(..extra);
            }
        }
    }

    // ---- edits -----------------------------------------------------------

    /// Register a source file. Returns its media id.
    pub fn add_media(&mut self, info: &MediaInfo) -> Result<String> {
        if info.duration <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        let id = self.new_id("m");
        let m = self
            .doc
            .get_map("media")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        m.insert("name", info.name.as_str()).map_err(corrupt)?;
        m.insert("fingerprint", info.fingerprint.as_str())
            .map_err(corrupt)?;
        m.insert("duration", info.duration.raw()).map_err(corrupt)?;
        m.insert("has_video", info.has_video).map_err(corrupt)?;
        m.insert("has_audio", info.has_audio).map_err(corrupt)?;
        if info.still {
            m.insert("still", true).map_err(corrupt)?;
        }
        self.commit(&format!("Import {}", info.name));
        Ok(id)
    }

    /// Store a 3D LUT in the project: `size` points per side, values 0..65535
    /// in r, g, b order with red changing fastest (as in .cube files).
    pub fn add_lut(&mut self, name: &str, size: u16, data: &[u16]) -> Result<String> {
        let name = name.trim();
        let n = usize::from(size);
        if name.is_empty() || !LUT_SIZES.contains(&size) || data.len() != n * n * n * 3 {
            return Err(ProjectError::InvalidLut);
        }
        let bytes: Vec<u8> = data.iter().flat_map(|v| v.to_le_bytes()).collect();
        let id = self.new_id("l");
        let m = self
            .doc
            .get_map("luts")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        m.insert("name", name).map_err(corrupt)?;
        m.insert("size", i64::from(size)).map_err(corrupt)?;
        m.insert("data", bytes).map_err(corrupt)?;
        self.commit(&format!("Import LUT {name}"));
        Ok(id)
    }

    /// A stored LUT's points per side and values (see `add_lut`).
    pub fn lut_data(&self, id: &str) -> Option<(u16, Vec<u16>)> {
        let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) =
            self.doc.get_map("luts").get(id)
        else {
            return None;
        };
        let size = match m.get("size") {
            Some(loro::ValueOrContainer::Value(LoroValue::I64(v))) => u16::try_from(v).unwrap_or(0),
            _ => return None,
        };
        let Some(loro::ValueOrContainer::Value(LoroValue::Binary(b))) = m.get("data") else {
            return None;
        };
        let n = usize::from(size);
        if !LUT_SIZES.contains(&size) || b.len() != n * n * n * 6 {
            return None;
        }
        Some((
            size,
            b.as_chunks::<2>()
                .0
                .iter()
                .map(|p| u16::from_le_bytes(*p))
                .collect(),
        ))
    }

    /// Remove a LUT no clip uses.
    pub fn remove_lut(&mut self, id: &str) -> Result<()> {
        let view = self.view();
        let info = view
            .luts
            .iter()
            .find(|l| l.id == id)
            .ok_or_else(|| ProjectError::UnknownLut(id.to_string()))?;
        if view
            .tracks
            .iter()
            .any(|t| t.clips.iter().any(|c| c.lut == id))
        {
            return Err(ProjectError::LutInUse(info.name.clone()));
        }
        let name = info.name.clone();
        self.doc.get_map("luts").delete(id).map_err(corrupt)?;
        self.commit(&format!("Remove LUT {name}"));
        Ok(())
    }

    /// Apply a stored LUT to a clip after its grade (`None` takes it off),
    /// `mix` in thousandths.
    pub fn set_clip_lut(&mut self, clip: &str, lut: Option<&str>, mix: u16) -> Result<()> {
        if mix > 1000 {
            return Err(ProjectError::InvalidLut);
        }
        if let Some(id) = lut
            && !self.view().luts.iter().any(|l| l.id == id)
        {
            return Err(ProjectError::UnknownLut(id.to_string()));
        }
        let m = self.clip_map(clip)?;
        m.insert("lut", lut.unwrap_or("")).map_err(corrupt)?;
        m.insert("lut_mix", i64::from(mix)).map_err(corrupt)?;
        self.commit("LUT");
        Ok(())
    }

    /// Set a clip's tone curves (`ClipCurves::default()` straightens them).
    pub fn set_clip_curves(&mut self, clip: &str, curves: &ClipCurves) -> Result<()> {
        if !curves.is_valid() {
            return Err(ProjectError::InvalidCurves);
        }
        let m = self.clip_map(clip)?;
        write_curves(&m, curves)?;
        self.commit("Curves");
        Ok(())
    }

    /// Set a clip's HSL qualifier and its correction (`None` takes it off).
    pub fn set_clip_qualifier(&mut self, clip: &str, q: Option<ClipQualifier>) -> Result<()> {
        if q.is_some_and(|q| !q.is_valid()) {
            return Err(ProjectError::InvalidQualifier);
        }
        let m = self.clip_map(clip)?;
        write_qualifier(&m, q)?;
        self.commit(if q.is_some() {
            "Qualifier"
        } else {
            "Remove qualifier"
        });
        Ok(())
    }

    /// Set a clip's shape mask (`None` takes it off).
    pub fn set_clip_mask(&mut self, clip: &str, mask: Option<ClipMask>) -> Result<()> {
        if mask.is_some_and(|k| !k.is_valid()) {
            return Err(ProjectError::InvalidMask);
        }
        let m = self.clip_map(clip)?;
        write_mask(&m, mask)?;
        // Taking the mask off ends its tracking too.
        if mask.is_none() && m.get("mask_path").is_some() {
            m.delete("mask_path").map_err(corrupt)?;
        }
        self.commit(if mask.is_some() {
            "Mask"
        } else {
            "Remove mask"
        });
        Ok(())
    }

    /// Replace a clip's tracked mask path (empty stops tracking; the mask
    /// stays where it is set). One undo step.
    pub fn set_mask_path(&mut self, clip: &str, keys: &[MaskKey]) -> Result<()> {
        if keys
            .iter()
            .any(|k| k.at < Flicks::ZERO || k.x > 1000 || k.y > 1000)
        {
            return Err(ProjectError::InvalidMask);
        }
        let mut keys = keys.to_vec();
        keys.sort_by_key(|k| k.at);
        keys.dedup_by_key(|k| k.at);
        if keys.len() > MAX_KEYS {
            return Err(ProjectError::TooManyKeys);
        }
        let m = self.clip_map(clip)?;
        if keys.is_empty() {
            if m.get("mask_path").is_some() {
                m.delete("mask_path").map_err(corrupt)?;
            }
        } else {
            m.insert("mask_path", encode_mask_path(&keys).as_str())
                .map_err(corrupt)?;
        }
        self.commit(if keys.is_empty() {
            "Stop mask tracking"
        } else {
            "Track mask"
        });
        Ok(())
    }

    /// Set a clip's chroma key (`None` takes it off).
    pub fn set_clip_key(&mut self, clip: &str, key: Option<ChromaKey>) -> Result<()> {
        if let Some(k) = key
            && (k.color > 0xFF_FF_FF || k.tolerance > 1000 || k.softness > 1000 || k.spill > 1000)
        {
            return Err(ProjectError::InvalidKey);
        }
        let m = self.clip_map(clip)?;
        write_key(&m, key)?;
        self.commit(if key.is_some() {
            "Chroma key"
        } else {
            "Remove chroma key"
        });
        Ok(())
    }

    /// Set a clip's luma key (`None` takes it off).
    pub fn set_clip_luma_key(&mut self, clip: &str, key: Option<LumaKey>) -> Result<()> {
        if key.is_some_and(|k| !k.is_valid()) {
            return Err(ProjectError::InvalidLumaKey);
        }
        let m = self.clip_map(clip)?;
        write_luma_key(&m, key)?;
        self.commit(if key.is_some() {
            "Luma key"
        } else {
            "Remove luma key"
        });
        Ok(())
    }

    /// Set a clip's grade, curves and effects together, as one undo step
    /// named `label` (a ready-made look).
    pub fn apply_look(
        &mut self,
        clip: &str,
        grade: &Grade,
        curves: &ClipCurves,
        fx: ClipEffects,
        label: &str,
    ) -> Result<()> {
        if !grade.is_valid() {
            return Err(ProjectError::InvalidGrade);
        }
        if !curves.is_valid() {
            return Err(ProjectError::InvalidCurves);
        }
        if !fx.is_valid() {
            return Err(ProjectError::InvalidEffect);
        }
        let m = self.clip_map(clip)?;
        write_grade(&m, grade)?;
        write_curves(&m, curves)?;
        write_effects(&m, fx)?;
        self.commit(label);
        Ok(())
    }

    /// Put a whole look (grade, curves, effects, qualifier and LUT) on every
    /// clip in `clips`, as one undo step named `label`. Everything is checked
    /// before anything changes.
    pub fn apply_look_to(&mut self, clips: &[&str], look: &Look, label: &str) -> Result<()> {
        if !look.grade.is_valid() {
            return Err(ProjectError::InvalidGrade);
        }
        if !look.curves.is_valid() {
            return Err(ProjectError::InvalidCurves);
        }
        if !look.effects.is_valid() {
            return Err(ProjectError::InvalidEffect);
        }
        if look.qualifier.is_some_and(|q| !q.is_valid()) {
            return Err(ProjectError::InvalidQualifier);
        }
        if look.lut_mix > 1000 {
            return Err(ProjectError::InvalidLut);
        }
        let view = self.view();
        if !look.lut.is_empty() && !view.luts.iter().any(|l| l.id == look.lut) {
            return Err(ProjectError::UnknownLut(look.lut.clone()));
        }
        if let Some(c) = clips.iter().find(|c| view.clip(c).is_none()) {
            return Err(ProjectError::UnknownClip((*c).to_string()));
        }
        if clips.is_empty() {
            return Ok(());
        }
        for c in clips {
            let m = self.clip_map(c)?;
            write_grade(&m, &look.grade)?;
            write_curves(&m, &look.curves)?;
            write_effects(&m, look.effects)?;
            write_qualifier(&m, look.qualifier)?;
            m.insert("lut", look.lut.as_str()).map_err(corrupt)?;
            m.insert("lut_mix", i64::from(look.lut_mix))
                .map_err(corrupt)?;
        }
        self.commit(label);
        Ok(())
    }

    /// Set a clip's blur, sharpen, vignette, glow, grain and denoise.
    pub fn set_clip_effects(&mut self, clip: &str, fx: ClipEffects) -> Result<()> {
        if !fx.is_valid() {
            return Err(ProjectError::InvalidEffect);
        }
        let m = self.clip_map(clip)?;
        write_effects(&m, fx)?;
        self.commit("Effects");
        Ok(())
    }

    /// Remove media from the project. Refused while any clip uses it.
    pub fn remove_media(&mut self, media: &str) -> Result<()> {
        let view = self.view();
        let info = view
            .media(media)
            .ok_or_else(|| ProjectError::UnknownMedia(media.to_string()))?;
        if view
            .tracks
            .iter()
            .chain(view.sequences.iter().flat_map(|s| s.tracks.iter()))
            .any(|t| t.clips.iter().any(|c| c.media == media))
        {
            return Err(ProjectError::MediaInUse(info.name.clone()));
        }
        let name = info.name.clone();
        self.doc.get_map("media").delete(media).map_err(corrupt)?;
        self.commit(&format!("Remove {name}"));
        Ok(())
    }

    /// Swap the media every clip of `old` uses for `new` (a placeholder for
    /// the real file), as one undo step; see `replace_clip_media`. Returns
    /// how many clips changed.
    pub fn replace_media(&mut self, old: &str, new: &str) -> Result<usize> {
        let view = self.view();
        view.media(old)
            .ok_or_else(|| ProjectError::UnknownMedia(old.to_string()))?;
        let clips: Vec<String> = view
            .tracks
            .iter()
            .flat_map(|t| t.clips.iter())
            .filter(|c| c.media == old && !c.generated())
            .map(|c| c.id.clone())
            .collect();
        self.replace_clip_media(&clips, new, "Replace media")
    }

    /// Swap the media of `clips` for `media` as one undo step named
    /// `label`, keeping each clip's place, look, effects and keyframes. A
    /// clip plays from the same source time where the new media has it,
    /// else from as late as fits; a clip longer than the new media is
    /// shortened. A still makes the clips freeze frames; going from a still
    /// to a video plays it from the start. Everything is checked first.
    /// Returns how many clips changed.
    pub fn replace_clip_media(
        &mut self,
        clips: &[String],
        media: &str,
        label: &str,
    ) -> Result<usize> {
        let n = self.replace_clip_media_uncommitted(clips, media)?;
        if n > 0 {
            self.commit(label);
        }
        Ok(n)
    }

    /// Detach a video clip's sound onto an audio track and swap that sound
    /// clip's media for `media` (cleaned speech), as one undo step named
    /// `label`. Returns the sound clip.
    pub fn detach_and_replace_media(
        &mut self,
        clip: &str,
        media: &str,
        label: &str,
    ) -> Result<String> {
        let sound = self.detach_uncommitted(clip, None, None)?;
        self.replace_clip_media_uncommitted(std::slice::from_ref(&sound), media)?;
        self.commit(label);
        Ok(sound)
    }

    fn replace_clip_media_uncommitted(&mut self, clips: &[String], media: &str) -> Result<usize> {
        let view = self.view();
        let info = view
            .media(media)
            .ok_or_else(|| ProjectError::UnknownMedia(media.to_string()))?
            .clone();
        let mut plan = Vec::new();
        for id in clips {
            let (track, c) = view
                .clip(id)
                .ok_or_else(|| ProjectError::UnknownClip(id.clone()))?;
            if c.generated() {
                return Err(ProjectError::CannotReplace);
            }
            if c.media == media {
                continue;
            }
            check_kind(track.kind, &info)?;
            let m = self.clip_map(id)?;
            let was_still = view.media(&c.media).is_some_and(|i| i.still);
            let freeze = info.still || (c.freeze && !was_still);
            let speed = i64::from(c.speed);
            let normal = i64::from(SPEED_NORMAL);
            let (source_in, duration) = if info.still {
                (Flicks::ZERO, c.duration)
            } else if freeze {
                let at = if c.source_in < info.duration {
                    c.source_in
                } else {
                    Flicks::ZERO
                };
                (at, c.duration)
            } else {
                let span = if was_still {
                    c.duration * speed / normal
                } else {
                    c.source_span(c.duration)
                };
                if span > info.duration {
                    (Flicks::ZERO, Flicks(info.duration.raw() * normal / speed))
                } else if was_still {
                    (Flicks::ZERO, c.duration)
                } else {
                    (c.source_in.min(info.duration - span), c.duration)
                }
            };
            if duration <= Flicks::ZERO {
                return Err(ProjectError::EmptyClip);
            }
            plan.push((m, c.clone(), freeze, source_in, duration));
        }
        for (m, c, freeze, source_in, duration) in &plan {
            m.insert("media", media).map_err(corrupt)?;
            m.insert("source_in", source_in.raw()).map_err(corrupt)?;
            m.insert("duration", duration.raw()).map_err(corrupt)?;
            m.insert("freeze", *freeze).map_err(corrupt)?;
            if *duration < c.duration {
                let fi = c.fade_in.min(*duration);
                let fo = c.fade_out.min(*duration - fi);
                m.insert("fade_in", fi.raw()).map_err(corrupt)?;
                m.insert("fade_out", fo.raw()).map_err(corrupt)?;
            }
        }
        Ok(plan.len())
    }

    /// Rename media in the project (the file on disk keeps its name).
    pub fn rename_media(&mut self, media: &str, name: &str) -> Result<()> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 200 {
            return Err(ProjectError::InvalidMediaName);
        }
        if self.view().media(media).is_none() {
            return Err(ProjectError::UnknownMedia(media.to_string()));
        }
        let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) =
            self.doc.get_map("media").get(media)
        else {
            return Err(ProjectError::UnknownMedia(media.to_string()));
        };
        m.insert("name", name).map_err(corrupt)?;
        self.commit("Rename media");
        Ok(())
    }

    /// Set a piece of media's rating, tags and note (one undo step). Tags
    /// are trimmed and repeats left out.
    pub fn set_media_meta(&mut self, media: &str, meta: &MediaMeta) -> Result<()> {
        let meta = meta.normalised();
        if !meta.is_valid() {
            return Err(ProjectError::InvalidMediaMeta);
        }
        let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) =
            self.doc.get_map("media").get(media)
        else {
            return Err(ProjectError::UnknownMedia(media.to_string()));
        };
        m.insert("rating", i64::from(meta.rating))
            .map_err(corrupt)?;
        m.insert("tags", meta.tags.join("\n").as_str())
            .map_err(corrupt)?;
        m.insert("note", meta.note.as_str()).map_err(corrupt)?;
        self.commit("Media info");
        Ok(())
    }

    /// Save a media pool search as a smart bin; returns its id.
    pub fn add_bin(&mut self, name: &str, query: &str) -> Result<String> {
        let (name, query) = bin_ok(name, query)?;
        let id = self.new_id("b");
        let m = self
            .doc
            .get_map("bins")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        m.insert("name", name).map_err(corrupt)?;
        m.insert("query", query).map_err(corrupt)?;
        self.commit("Add smart bin");
        Ok(id)
    }

    /// Rename a smart bin or change its search.
    pub fn set_bin(&mut self, bin: &str, name: &str, query: &str) -> Result<()> {
        let (name, query) = bin_ok(name, query)?;
        let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) =
            self.doc.get_map("bins").get(bin)
        else {
            return Err(ProjectError::UnknownBin(bin.to_string()));
        };
        m.insert("name", name).map_err(corrupt)?;
        m.insert("query", query).map_err(corrupt)?;
        self.commit("Edit smart bin");
        Ok(())
    }

    /// Delete a smart bin (the media in it stays).
    pub fn delete_bin(&mut self, bin: &str) -> Result<()> {
        let bins = self.doc.get_map("bins");
        if bins.get(bin).is_none() {
            return Err(ProjectError::UnknownBin(bin.to_string()));
        }
        bins.delete(bin).map_err(corrupt)?;
        self.commit("Delete smart bin");
        Ok(())
    }

    /// Add a track at the bottom of the video or audio stack.
    pub fn add_track(&mut self, kind: TrackKind, name: &str) -> Result<String> {
        let id = self.new_id("t");
        let order: LoroMovableList = self.doc.get_movable_list("tracks");
        order.push(id.as_str()).map_err(corrupt)?;
        let t = self
            .doc
            .get_map("track_info")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        t.insert("kind", kind.as_str()).map_err(corrupt)?;
        t.insert("name", name).map_err(corrupt)?;
        self.commit(&format!("Add track {name}"));
        Ok(id)
    }

    /// Set a track's mute, solo and hide switches (one undo step).
    pub fn set_track_flags(&mut self, track: &str, flags: TrackFlags) -> Result<()> {
        let info = self.doc.get_map("track_info");
        let t = match info.get(track) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => m,
            _ => return Err(ProjectError::UnknownTrack(track.to_string())),
        };
        t.insert("muted", flags.muted).map_err(corrupt)?;
        t.insert("solo", flags.solo).map_err(corrupt)?;
        t.insert("hidden", flags.hidden).map_err(corrupt)?;
        t.insert("locked", flags.locked).map_err(corrupt)?;
        self.commit("Track switches");
        Ok(())
    }

    /// Add a marker at `at`; returns its id.
    pub fn add_marker(&mut self, at: Flicks, name: &str) -> Result<String> {
        if at < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        let id = self.new_id("k");
        let m = self
            .doc
            .get_map("markers")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        m.insert("at", at.raw()).map_err(corrupt)?;
        m.insert("name", name).map_err(corrupt)?;
        self.commit("Add marker");
        Ok(id)
    }

    /// Move or rename a marker.
    pub fn set_marker(&mut self, id: &str, at: Flicks, name: &str) -> Result<()> {
        if at < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        let m = match self.doc.get_map("markers").get(id) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => m,
            _ => return Err(ProjectError::UnknownMarker(id.to_string())),
        };
        m.insert("at", at.raw()).map_err(corrupt)?;
        m.insert("name", name).map_err(corrupt)?;
        self.commit("Edit marker");
        Ok(())
    }

    /// Replace the project's beats (timeline times; an empty list clears
    /// them). Sorted, repeats and negative times dropped. One undo step.
    pub fn set_beats(&mut self, beats: &[Flicks]) -> Result<()> {
        let mut b: Vec<Flicks> = beats
            .iter()
            .copied()
            .filter(|t| *t >= Flicks::ZERO)
            .collect();
        b.sort();
        b.dedup();
        if b.len() > BEATS_MAX {
            return Err(ProjectError::TooManyBeats(b.len()));
        }
        let text = b
            .iter()
            .map(|t| t.raw().to_string())
            .collect::<Vec<_>>()
            .join(",");
        self.doc
            .get_map("meta")
            .insert("beats", text.as_str())
            .map_err(corrupt)?;
        self.commit(if b.is_empty() {
            "Clear beats"
        } else {
            "Mark beats"
        });
        Ok(())
    }

    pub fn delete_marker(&mut self, id: &str) -> Result<()> {
        let markers = self.doc.get_map("markers");
        if markers.get(id).is_none() {
            return Err(ProjectError::UnknownMarker(id.to_string()));
        }
        markers.delete(id).map_err(corrupt)?;
        self.commit("Delete marker");
        Ok(())
    }

    /// Set a track's fader in millibels (-6000..=1200), applied after clip volumes.
    pub fn set_track_volume(&mut self, track: &str, millibels: i32) -> Result<()> {
        if !(VOLUME_MIN_MB..=VOLUME_MAX_MB).contains(&millibels) {
            return Err(ProjectError::InvalidVolume(millibels));
        }
        let info = self.doc.get_map("track_info");
        let t = match info.get(track) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => m,
            _ => return Err(ProjectError::UnknownTrack(track.to_string())),
        };
        t.insert("volume", i64::from(millibels)).map_err(corrupt)?;
        self.commit("Track volume");
        Ok(())
    }

    /// Place a track's sound between left (PAN_MIN) and right (PAN_MAX).
    pub fn set_track_pan(&mut self, track: &str, pan: i16) -> Result<()> {
        if !(PAN_MIN..=PAN_MAX).contains(&pan) {
            return Err(ProjectError::InvalidPan(pan));
        }
        let t = self.track_map(track)?;
        t.insert("pan", i64::from(pan)).map_err(corrupt)?;
        self.commit("Track pan");
        Ok(())
    }

    /// Set a track's EQ and compressor (one undo step).
    pub fn set_track_fx(&mut self, track: &str, fx: &TrackFx) -> Result<()> {
        check_fx(fx)?;
        let t = self.track_map(track)?;
        write_fx(&t, fx)?;
        self.commit("Track EQ");
        Ok(())
    }

    /// Add a mix bus (at 0 dB, nothing routed to it yet); returns its id.
    pub fn add_mix_bus(&mut self, name: &str) -> Result<String> {
        let name = name.trim();
        if name.is_empty()
            || name.chars().count() > 40
            || self.view().mix_buses.len() >= MIX_BUSES_MAX
        {
            return Err(ProjectError::InvalidBus);
        }
        let id = self.new_id("x");
        let order: LoroMovableList = self.doc.get_movable_list("mix_bus_order");
        order.push(id.as_str()).map_err(corrupt)?;
        let m = self
            .doc
            .get_map("mix_buses")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        m.insert("name", name).map_err(corrupt)?;
        self.commit("Add bus");
        Ok(id)
    }

    /// Rename a mix bus, move its fader or mute it.
    pub fn set_mix_bus(
        &mut self,
        bus: &str,
        name: &str,
        volume_mb: i32,
        muted: bool,
    ) -> Result<()> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 40 {
            return Err(ProjectError::InvalidBus);
        }
        if !(VOLUME_MIN_MB..=VOLUME_MAX_MB).contains(&volume_mb) {
            return Err(ProjectError::InvalidVolume(volume_mb));
        }
        let m = self.bus_map(bus)?;
        m.insert("name", name).map_err(corrupt)?;
        m.insert("volume", i64::from(volume_mb)).map_err(corrupt)?;
        m.insert("muted", muted).map_err(corrupt)?;
        self.commit("Bus");
        Ok(())
    }

    /// Set a mix bus's EQ and processing switches.
    pub fn set_mix_bus_fx(&mut self, bus: &str, fx: &TrackFx) -> Result<()> {
        check_fx(fx)?;
        let m = self.bus_map(bus)?;
        write_fx(&m, fx)?;
        self.commit("Bus EQ");
        Ok(())
    }

    /// Delete a mix bus; tracks that went to it go to the master, and sends to it stop.
    pub fn delete_mix_bus(&mut self, bus: &str) -> Result<()> {
        self.bus_map(bus)?;
        for t in self.view().tracks {
            let m = self.track_map(&t.id)?;
            if t.routing.out == bus {
                m.insert("out_bus", "").map_err(corrupt)?;
            }
            if t.routing.send == bus {
                m.insert("send_bus", "").map_err(corrupt)?;
            }
        }
        let order: LoroMovableList = self.doc.get_movable_list("mix_bus_order");
        let ids: Vec<String> = match order.get_deep_value() {
            LoroValue::List(l) => l
                .iter()
                .filter_map(|v| match v {
                    LoroValue::String(s) => Some(s.to_string()),
                    _ => None,
                })
                .collect(),
            _ => Vec::new(),
        };
        if let Some(i) = ids.iter().position(|id| id == bus) {
            order.delete(i, 1).map_err(corrupt)?;
        }
        self.doc.get_map("mix_buses").delete(bus).map_err(corrupt)?;
        self.commit("Delete bus");
        Ok(())
    }

    /// Route a track: its output (a bus id, or "" for the master) and its
    /// send (a bus id or "", at `send_mb` millibels).
    pub fn route_track(&mut self, track: &str, routing: &TrackRouting) -> Result<()> {
        let view = self.view();
        view.track(track)
            .ok_or_else(|| ProjectError::UnknownTrack(track.to_string()))?;
        for b in [&routing.out, &routing.send] {
            if !b.is_empty() && !view.mix_buses.iter().any(|x| &x.id == b) {
                return Err(ProjectError::UnknownBus(b.clone()));
            }
        }
        if !routing.send.is_empty() && routing.send == routing.out {
            return Err(ProjectError::SendToOwnBus);
        }
        if !(VOLUME_MIN_MB..=VOLUME_MAX_MB).contains(&routing.send_mb) {
            return Err(ProjectError::InvalidVolume(routing.send_mb));
        }
        let m = self.track_map(track)?;
        m.insert("out_bus", routing.out.as_str()).map_err(corrupt)?;
        m.insert("send_bus", routing.send.as_str())
            .map_err(corrupt)?;
        m.insert("send_mb", i64::from(routing.send_mb))
            .map_err(corrupt)?;
        self.commit("Track routing");
        Ok(())
    }

    fn bus_map(&self, bus: &str) -> Result<LoroMap> {
        match self.doc.get_map("mix_buses").get(bus) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => Ok(m),
            _ => Err(ProjectError::UnknownBus(bus.to_string())),
        }
    }

    /// Place `duration` of `media`, starting `source_in` into the file, at
    /// `start` on `track`.
    pub fn insert_clip(
        &mut self,
        track: &str,
        media: &str,
        start: Flicks,
        source_in: Flicks,
        duration: Flicks,
    ) -> Result<String> {
        let (id, name) = self.put_clip(track, media, start, source_in, duration)?;
        self.commit(&format!("Add {name}"));
        Ok(id)
    }

    /// `insert_clip` without the undo step: returns the clip id and the
    /// media's name, for edits that place several clips as one step.
    fn put_clip(
        &mut self,
        track: &str,
        media: &str,
        start: Flicks,
        source_in: Flicks,
        duration: Flicks,
    ) -> Result<(String, String)> {
        let (kind, locked) = self.track_kind(track)?;
        let info = self
            .media_one(media)
            .ok_or_else(|| ProjectError::UnknownMedia(media.to_string()))?;
        let info = &info;
        check_kind(kind, info)?;
        if self.would_nest_itself(track, media) {
            return Err(ProjectError::NestsItself);
        }
        // A still holds its one picture for as long as the clip lasts.
        let source_in = if info.still {
            if duration <= Flicks::ZERO {
                return Err(ProjectError::EmptyClip);
            }
            Flicks::ZERO
        } else {
            check_range(info, source_in, duration)?;
            source_in
        };
        self.check_free_on(track, locked, start, duration)?;

        let id = self.new_id("c");
        let c = self
            .doc
            .get_map("clips")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        c.insert("track", track).map_err(corrupt)?;
        c.insert("media", media).map_err(corrupt)?;
        c.insert("start", start.raw()).map_err(corrupt)?;
        c.insert("source_in", source_in.raw()).map_err(corrupt)?;
        c.insert("duration", duration.raw()).map_err(corrupt)?;
        if info.still {
            c.insert("freeze", true).map_err(corrupt)?;
        }
        Ok((id, info.name.clone()))
    }

    /// Put a title clip with `text` at `start` on a video track.
    pub fn insert_title(
        &mut self,
        track: &str,
        start: Flicks,
        duration: Flicks,
        text: &str,
    ) -> Result<String> {
        self.insert_styled_title(
            track,
            start,
            duration,
            &TitleStyle {
                text: text.to_string(),
                ..TitleStyle::default()
            },
            "Add title",
        )
    }

    /// Add a title with a whole look (a shape, a lower third), as one undo
    /// step named `label`.
    pub fn insert_styled_title(
        &mut self,
        track: &str,
        start: Flicks,
        duration: Flicks,
        style: &TitleStyle,
        label: &str,
    ) -> Result<String> {
        if !title_ok(style) {
            return Err(ProjectError::InvalidTitle);
        }
        let (kind, locked) = self.track_kind(track)?;
        if kind != TrackKind::Video {
            return Err(ProjectError::TitleNeedsVideoTrack);
        }
        if duration <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        self.check_free_on(track, locked, start, duration)?;
        let id = self.new_id("c");
        let c = self
            .doc
            .get_map("clips")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        c.insert("track", track).map_err(corrupt)?;
        c.insert("media", "").map_err(corrupt)?;
        c.insert("start", start.raw()).map_err(corrupt)?;
        c.insert("source_in", 0i64).map_err(corrupt)?;
        c.insert("duration", duration.raw()).map_err(corrupt)?;
        write_title(&c, style)?;
        self.commit(label);
        Ok(id)
    }

    /// Add an adjustment layer: an empty clip on a video track whose grade,
    /// look and effects apply to the picture of every track below it.
    pub fn insert_adjustment(
        &mut self,
        track: &str,
        start: Flicks,
        duration: Flicks,
    ) -> Result<String> {
        let (kind, locked) = self.track_kind(track)?;
        if kind != TrackKind::Video {
            return Err(ProjectError::TitleNeedsVideoTrack);
        }
        if duration <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        self.check_free_on(track, locked, start, duration)?;
        let id = self.new_id("c");
        let c = self
            .doc
            .get_map("clips")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        c.insert("track", track).map_err(corrupt)?;
        c.insert("media", "").map_err(corrupt)?;
        c.insert("start", start.raw()).map_err(corrupt)?;
        c.insert("source_in", 0i64).map_err(corrupt)?;
        c.insert("duration", duration.raw()).map_err(corrupt)?;
        c.insert("adjust", true).map_err(corrupt)?;
        self.commit("Add adjustment layer");
        Ok(id)
    }

    /// Change a title's text and look.
    pub fn set_title(&mut self, clip: &str, style: &TitleStyle) -> Result<()> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if c.title.is_none() {
            return Err(ProjectError::NotATitle);
        }
        if !title_ok(style) {
            return Err(ProjectError::InvalidTitle);
        }
        write_title(&self.clip_map(clip)?, style)?;
        self.commit("Edit title");
        Ok(())
    }

    /// Give every title on `clip`'s track the look of `style`, each keeping
    /// its own text (restyle a whole caption track), as one undo step.
    /// Returns how many titles changed.
    pub fn restyle_titles_like(&mut self, clip: &str, style: &TitleStyle) -> Result<usize> {
        if !title_ok(style) {
            return Err(ProjectError::InvalidTitle);
        }
        let view = self.view();
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if c.title.is_none() {
            return Err(ProjectError::NotATitle);
        }
        let mut n = 0;
        for other in &t.clips {
            if let Some(own) = &other.title {
                let next = TitleStyle {
                    text: own.text.clone(),
                    words: own.words.clone(),
                    ..style.clone()
                };
                if &next != own {
                    write_title(&self.clip_map(&other.id)?, &next)?;
                    n += 1;
                }
            }
        }
        if n > 0 {
            self.commit("Caption style");
        }
        Ok(n)
    }

    /// Put subtitle cues on a new video track at the top of the stack, one
    /// title clip per cue in `style` with the cue's text, as one undo step.
    /// Cues must be in order, not overlap and not be empty.
    pub fn import_subtitles(
        &mut self,
        name: &str,
        cues: &[(Flicks, Flicks, String)],
        style: &TitleStyle,
    ) -> Result<String> {
        let cues: Vec<Cue> = cues
            .iter()
            .map(|(s, d, t)| (*s, *d, t.clone(), Vec::new()))
            .collect();
        self.import_cues(name, &cues, style, "Import subtitles")
    }

    /// As `import_subtitles`, each cue also carrying when its words are
    /// spoken ((start, end) ms from the cue's start, one pair per word), so
    /// word-by-word looks follow the real speech. One undo step.
    pub fn import_captions(
        &mut self,
        name: &str,
        cues: &[Cue],
        style: &TitleStyle,
    ) -> Result<String> {
        self.import_cues(name, cues, style, "Auto captions")
    }

    /// Translated captions on a new track, with the track they came from
    /// (`source`, or "" for none) hidden so the two never show at once; one
    /// undo step ("Translate captions").
    pub fn import_translation(
        &mut self,
        name: &str,
        cues: &[Cue],
        style: &TitleStyle,
        source: &str,
    ) -> Result<String> {
        let hide = if source.is_empty() {
            None
        } else {
            match self.doc.get_map("track_info").get(source) {
                Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => Some(m),
                _ => return Err(ProjectError::UnknownTrack(source.to_string())),
            }
        };
        let track = self.import_cues_uncommitted(name, cues, style)?;
        if let Some(m) = hide {
            m.insert("hidden", true).map_err(corrupt)?;
        }
        self.commit("Translate captions");
        Ok(track)
    }

    fn import_cues(
        &mut self,
        name: &str,
        cues: &[Cue],
        style: &TitleStyle,
        label: &str,
    ) -> Result<String> {
        let track = self.import_cues_uncommitted(name, cues, style)?;
        self.commit(label);
        Ok(track)
    }

    fn import_cues_uncommitted(
        &mut self,
        name: &str,
        cues: &[Cue],
        style: &TitleStyle,
    ) -> Result<String> {
        if cues.is_empty() {
            return Err(ProjectError::NoCues);
        }
        if !title_ok(style) {
            return Err(ProjectError::InvalidTitle);
        }
        let mut end = Flicks::ZERO;
        for (start, duration, _, words) in cues {
            if !words_ok(words) {
                return Err(ProjectError::InvalidTitle);
            }
            if *start < Flicks::ZERO {
                return Err(ProjectError::NegativeStart);
            }
            if *duration <= Flicks::ZERO {
                return Err(ProjectError::EmptyClip);
            }
            if *start < end {
                return Err(ProjectError::CuesOverlap);
            }
            end = *start + *duration;
        }
        let track = self.new_id("t");
        let order: LoroMovableList = self.doc.get_movable_list("tracks");
        order.push(track.as_str()).map_err(corrupt)?;
        let t = self
            .doc
            .get_map("track_info")
            .insert_container(&track, LoroMap::new())
            .map_err(corrupt)?;
        t.insert("kind", TrackKind::Video.as_str())
            .map_err(corrupt)?;
        t.insert("name", name).map_err(corrupt)?;
        for (start, duration, text, words) in cues {
            let id = self.new_id("c");
            let c = self
                .doc
                .get_map("clips")
                .insert_container(&id, LoroMap::new())
                .map_err(corrupt)?;
            c.insert("track", track.as_str()).map_err(corrupt)?;
            c.insert("media", "").map_err(corrupt)?;
            c.insert("start", start.raw()).map_err(corrupt)?;
            c.insert("source_in", 0i64).map_err(corrupt)?;
            c.insert("duration", duration.raw()).map_err(corrupt)?;
            write_title(
                &c,
                &TitleStyle {
                    text: text.clone(),
                    words: words.clone(),
                    ..style.clone()
                },
            )?;
        }
        Ok(track)
    }

    /// Add a timeline read from another editor's file as new tracks (in the
    /// given order) with their clips, plus markers, as one undo step. A
    /// clip's `source_in` is stored as is (for a reversed clip it counts from
    /// the media's end, as `set_clip_reversed` stores it); its source span is
    /// `duration * speed / 1000`. Everything is checked before anything
    /// changes. Returns the new tracks' ids.
    pub fn import_timeline(
        &mut self,
        tracks: &[ImportTrack],
        markers: &[(Flicks, String)],
    ) -> Result<Vec<String>> {
        self.add_tracks(tracks, markers, "Import timeline")
    }

    /// As `import_timeline`, with the undo step named `label` (a multicam
    /// cut adds its program track this way).
    pub fn add_tracks(
        &mut self,
        tracks: &[ImportTrack],
        markers: &[(Flicks, String)],
        label: &str,
    ) -> Result<Vec<String>> {
        if tracks.iter().all(|t| t.clips.is_empty()) {
            return Err(ProjectError::NothingToImport);
        }
        let view = self.view();
        for t in tracks {
            let mut end = Flicks::ZERO;
            let mut first = true;
            for c in &t.clips {
                let info = view
                    .media(&c.media)
                    .ok_or_else(|| ProjectError::UnknownMedia(c.media.clone()))?;
                check_kind(t.kind, info)?;
                if c.start < Flicks::ZERO {
                    return Err(ProjectError::NegativeStart);
                }
                if !(SPEED_MIN..=SPEED_MAX).contains(&c.speed) {
                    return Err(ProjectError::InvalidSpeed);
                }
                if c.duration <= Flicks::ZERO {
                    return Err(ProjectError::EmptyClip);
                }
                if !info.still {
                    let span = c.duration * i64::from(c.speed) / i64::from(SPEED_NORMAL);
                    check_range(info, c.source_in, span)?;
                }
                if c.dissolve < Flicks::ZERO || c.dissolve > c.duration {
                    return Err(ProjectError::InvalidDissolve);
                }
                if !first && c.start < end {
                    return Err(ProjectError::Overlap(c.media.clone()));
                }
                first = false;
                end = c.start + c.duration;
            }
        }
        if markers.iter().any(|(at, _)| *at < Flicks::ZERO) {
            return Err(ProjectError::NegativeStart);
        }
        let order: LoroMovableList = self.doc.get_movable_list("tracks");
        let mut ids = Vec::with_capacity(tracks.len());
        for t in tracks {
            let track = self.new_id("t");
            order.push(track.as_str()).map_err(corrupt)?;
            let m = self
                .doc
                .get_map("track_info")
                .insert_container(&track, LoroMap::new())
                .map_err(corrupt)?;
            m.insert("kind", t.kind.as_str()).map_err(corrupt)?;
            m.insert("name", t.name.as_str()).map_err(corrupt)?;
            for c in &t.clips {
                let still = view.media(&c.media).is_some_and(|i| i.still);
                let id = self.new_id("c");
                let m = self
                    .doc
                    .get_map("clips")
                    .insert_container(&id, LoroMap::new())
                    .map_err(corrupt)?;
                m.insert("track", track.as_str()).map_err(corrupt)?;
                m.insert("media", c.media.as_str()).map_err(corrupt)?;
                m.insert("start", c.start.raw()).map_err(corrupt)?;
                let source_in = if still { Flicks::ZERO } else { c.source_in };
                m.insert("source_in", source_in.raw()).map_err(corrupt)?;
                m.insert("duration", c.duration.raw()).map_err(corrupt)?;
                if still {
                    m.insert("freeze", true).map_err(corrupt)?;
                } else {
                    if c.speed != SPEED_NORMAL {
                        m.insert("speed", i64::from(c.speed)).map_err(corrupt)?;
                    }
                    if c.reversed {
                        m.insert("reversed", true).map_err(corrupt)?;
                    }
                }
                if c.dissolve > Flicks::ZERO {
                    m.insert("dissolve", c.dissolve.raw()).map_err(corrupt)?;
                }
                if c.silent {
                    m.insert("silent", true).map_err(corrupt)?;
                }
            }
            ids.push(track);
        }
        for (at, name) in markers {
            let id = self.new_id("k");
            let m = self
                .doc
                .get_map("markers")
                .insert_container(&id, LoroMap::new())
                .map_err(corrupt)?;
            m.insert("at", at.raw()).map_err(corrupt)?;
            m.insert("name", name.as_str()).map_err(corrupt)?;
        }
        self.commit(label);
        Ok(ids)
    }

    /// Move a clip to `start` on `track` (which may be its own track).
    pub fn move_clip(&mut self, clip: &str, track: &str, start: Flicks) -> Result<()> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let to = view
            .track(track)
            .ok_or_else(|| ProjectError::UnknownTrack(track.to_string()))?;
        if c.generated() {
            if to.kind != TrackKind::Video {
                return Err(ProjectError::TitleNeedsVideoTrack);
            }
        } else {
            let info = view
                .media(&c.media)
                .ok_or_else(|| ProjectError::UnknownMedia(c.media.clone()))?;
            check_kind(to.kind, info)?;
        }
        check_free(to, Some(clip), start, c.duration)?;
        let m = self.clip_map(clip)?;
        m.insert("track", track).map_err(corrupt)?;
        m.insert("start", start.raw()).map_err(corrupt)?;
        self.commit("Move clip");
        Ok(())
    }

    /// Move one edge of a clip by `delta` (positive = later).
    pub fn trim_clip(&mut self, clip: &str, edge: TrimEdge, delta: Flicks) -> Result<()> {
        let view = self.view();
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let (start, source_in, duration) = match edge {
            TrimEdge::Head => (
                c.start + delta,
                c.source_in + c.source_span(delta),
                c.duration - delta,
            ),
            TrimEdge::Tail => (c.start, c.source_in, c.duration + delta),
        };
        // Titles have no source, so they can be any length.
        let source_in = if c.generated() {
            if duration <= Flicks::ZERO {
                return Err(ProjectError::EmptyClip);
            }
            Flicks::ZERO
        } else {
            let info = view
                .media(&c.media)
                .ok_or_else(|| ProjectError::UnknownMedia(c.media.clone()))?;
            check_clip_range(info, c, source_in, duration)?;
            source_in
        };
        check_free(t, Some(clip), start, duration)?;
        let m = self.clip_map(clip)?;
        m.insert("start", start.raw()).map_err(corrupt)?;
        m.insert("source_in", source_in.raw()).map_err(corrupt)?;
        m.insert("duration", duration.raw()).map_err(corrupt)?;
        self.commit(match edge {
            TrimEdge::Head => "Trim start",
            TrimEdge::Tail => "Trim end",
        });
        Ok(())
    }

    /// Ripple trim: move one edge of a clip by `delta` (positive = later) and
    /// shift every later clip on its track by the change in length, so no gap
    /// opens and nothing overlaps. A head ripple keeps the clip where it starts
    /// and changes which frame it opens on.
    pub fn ripple_trim(&mut self, clip: &str, edge: TrimEdge, delta: Flicks) -> Result<()> {
        let view = self.view();
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        // Linked clips of the same file in sync with it whose trimmed edge
        // lines up (its detached sound) are trimmed and rippled with it.
        let mut members: Vec<(&TrackView, &ClipView)> = vec![(t, c)];
        if !c.link.is_empty() {
            for t2 in &view.tracks {
                if t2.flags.locked || members.iter().any(|(mt, _)| mt.id == t2.id) {
                    continue;
                }
                let lined_up = t2.clips.iter().find(|o| {
                    o.link == c.link
                        && o.media == c.media
                        && o.speed == c.speed
                        && o.reversed == c.reversed
                        && o.source_in == c.source_in + c.source_span(o.start - c.start)
                        && match edge {
                            TrimEdge::Head => o.start == c.start,
                            TrimEdge::Tail => o.end() == c.end(),
                        }
                });
                if let Some(o) = lined_up {
                    members.push((t2, o));
                }
            }
        }
        let mut plans: Vec<(String, Flicks, Flicks)> = Vec::with_capacity(members.len());
        for (_, m) in &members {
            let (source_in, duration) = match edge {
                TrimEdge::Head => (m.source_in + m.source_span(delta), m.duration - delta),
                TrimEdge::Tail => (m.source_in, m.duration + delta),
            };
            let source_in = self.check_span(&view, m, source_in, duration)?;
            plans.push((m.id.clone(), source_in, duration));
        }
        let shift = plans[0].2 - c.duration;
        let mut later: Vec<(String, Flicks)> = Vec::new();
        for (mt, m) in &members {
            for o in &mt.clips {
                if o.id != m.id && o.start >= m.end() {
                    later.push((o.id.clone(), o.start));
                }
            }
        }
        for (id, source_in, duration) in &plans {
            let m = self.clip_map(id)?;
            m.insert("source_in", source_in.raw()).map_err(corrupt)?;
            m.insert("duration", duration.raw()).map_err(corrupt)?;
        }
        for (id, s) in &later {
            self.clip_map(id)?
                .insert("start", (*s + shift).raw())
                .map_err(corrupt)?;
        }
        let shifts: Vec<(String, Flicks)> = later.into_iter().map(|(id, _)| (id, shift)).collect();
        self.follow_links(&view, &shifts, &std::collections::HashSet::new())?;
        self.commit("Ripple trim");
        Ok(())
    }

    /// Roll edit: move the cut at the end of `clip` by `delta`. The clip and
    /// the one that starts where it ends both change length together, so the
    /// rest of the timeline stays put.
    pub fn roll_edit(&mut self, clip: &str, delta: Flicks) -> Result<()> {
        let view = self.view();
        let (t, left) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let right = t
            .clips
            .iter()
            .find(|o| o.start == left.end() && o.id != left.id)
            .ok_or(ProjectError::NoCut)?;
        let left_in = self.check_span(&view, left, left.source_in, left.duration + delta)?;
        let right_in = self.check_span(
            &view,
            right,
            right.source_in + right.source_span(delta),
            right.duration - delta,
        )?;
        let l = self.clip_map(&left.id)?;
        l.insert("source_in", left_in.raw()).map_err(corrupt)?;
        l.insert("duration", (left.duration + delta).raw())
            .map_err(corrupt)?;
        let r = self.clip_map(&right.id)?;
        r.insert("start", (right.start + delta).raw())
            .map_err(corrupt)?;
        r.insert("source_in", right_in.raw()).map_err(corrupt)?;
        r.insert("duration", (right.duration - delta).raw())
            .map_err(corrupt)?;
        self.commit("Roll edit");
        Ok(())
    }

    /// Slip edit: keep the clip where it is and as long as it is, but show a
    /// different part of its media, `delta` of timeline time later (positive)
    /// or earlier. Keyframes stay on their moments of the media.
    pub fn slip_clip(&mut self, clip: &str, delta: Flicks) -> Result<()> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if c.generated() {
            return Err(ProjectError::CannotSlip);
        }
        let shift = if c.freeze {
            delta
        } else {
            c.source_span(delta)
        };
        let source_in = self.check_span(&view, c, c.source_in + shift, c.duration)?;
        // Its detached sound (or picture) slips with it.
        let partners = Self::exact_partners(&view, c);
        let mut ins: Vec<(String, Flicks)> = vec![(clip.to_string(), source_in)];
        for (_, o) in partners {
            ins.push((
                o.id.clone(),
                self.check_span(&view, o, o.source_in + shift, o.duration)?,
            ));
        }
        for (id, s) in ins {
            self.clip_map(&id)?
                .insert("source_in", s.raw())
                .map_err(corrupt)?;
        }
        self.commit("Slip");
        Ok(())
    }

    /// Slide edit: move a clip by `delta` along its track without changing
    /// what it shows. A clip that ends where it starts grows or shrinks to
    /// meet it, and a clip that starts where it ends gives up or takes back
    /// its opening, so the cuts move but the rest of the track stays put.
    pub fn slide_clip(&mut self, clip: &str, delta: Flicks) -> Result<()> {
        let view = self.view();
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let prev = t.clips.iter().find(|o| o.id != c.id && o.end() == c.start);
        let next = t.clips.iter().find(|o| o.id != c.id && o.start == c.end());
        let start = c.start + delta;
        if start < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        let end = start + c.duration;
        // Clips that are not neighbours must stay clear.
        for o in &t.clips {
            let neighbour = Some(o.id.as_str()) == prev.map(|p| p.id.as_str())
                || Some(o.id.as_str()) == next.map(|n| n.id.as_str());
            if o.id != c.id && !neighbour && start < o.end() && o.start < end {
                return Err(ProjectError::Overlap(o.id.clone()));
            }
        }
        let prev_in = match prev {
            Some(p) => Some(self.check_span(&view, p, p.source_in, p.duration + delta)?),
            None => None,
        };
        let next_in = match next {
            Some(n) => Some(self.check_span(
                &view,
                n,
                n.source_in + n.source_span(delta),
                n.duration - delta,
            )?),
            None => None,
        };
        if let (Some(p), Some(src)) = (prev, prev_in) {
            let m = self.clip_map(&p.id)?;
            m.insert("source_in", src.raw()).map_err(corrupt)?;
            m.insert("duration", (p.duration + delta).raw())
                .map_err(corrupt)?;
        }
        if let (Some(n), Some(src)) = (next, next_in) {
            let m = self.clip_map(&n.id)?;
            m.insert("start", (n.start + delta).raw())
                .map_err(corrupt)?;
            m.insert("source_in", src.raw()).map_err(corrupt)?;
            m.insert("duration", (n.duration - delta).raw())
                .map_err(corrupt)?;
        }
        self.clip_map(clip)?
            .insert("start", start.raw())
            .map_err(corrupt)?;
        self.commit("Slide");
        Ok(())
    }

    /// Detach a video clip's sound: the clip goes silent and an audio clip of
    /// the same media, time, speed, volume and fades goes on the first audio
    /// track with room (a new one if none has). Returns the audio clip's id.
    /// One undo step; undo puts the sound back on the video clip.
    pub fn detach_audio(&mut self, clip: &str) -> Result<String> {
        let id = self.detach_uncommitted(clip, None, None)?;
        self.commit("Detach audio");
        Ok(id)
    }

    /// A split edit (J or L cut) at the cut between `left` and the clip right
    /// after it, `right`, on the same video track: both clips' sound is
    /// detached and the sound cut moves `offset` from the picture cut.
    /// Positive is an L cut (the left clip's sound runs on under the right
    /// clip's picture), negative a J cut (the right clip's sound starts
    /// under the left clip's picture). The two sound clips meet without a
    /// gap. One undo step. Returns the left and right sound clips' ids.
    pub fn split_edit(
        &mut self,
        left: &str,
        right: &str,
        offset: Flicks,
    ) -> Result<(String, String)> {
        let view = self.view();
        let (lt, l) = view
            .clip(left)
            .ok_or_else(|| ProjectError::UnknownClip(left.to_string()))?;
        let (rt, r) = view
            .clip(right)
            .ok_or_else(|| ProjectError::UnknownClip(right.to_string()))?;
        let d = offset.raw();
        let plain = |c: &ClipView| c.speed == SPEED_NORMAL && !c.reversed;
        let ok = lt.id == rt.id
            && lt.kind == TrackKind::Video
            && l.start + l.duration == r.start
            && d != 0
            && plain(l)
            && plain(r);
        if !ok {
            return Err(ProjectError::CannotSplitEdit);
        }
        let fits = if d > 0 {
            // The left clip's media must run on past its end; the right
            // clip's sound gets shorter.
            let len = view.media(&l.media).map_or(0, |m| m.duration.raw());
            len - (l.source_in + l.duration).raw() >= d && r.duration.raw() > d
        } else {
            r.source_in.raw() >= -d && l.duration.raw() > -d
        };
        if !fits {
            return Err(ProjectError::CannotSplitEdit);
        }
        // Both sound clips go on one audio track that is free across the
        // two clips together (a new one if none is).
        let span = Some((l.start, l.duration + r.duration));
        let la = self.detach_uncommitted(left, span, None)?;
        let track = self.view().clip(&la).map(|(t, _)| t.id.clone());
        let ra = self.detach_uncommitted(right, None, track)?;
        let lm = self.clip_map(&la)?;
        lm.insert("duration", l.duration.raw() + d)
            .map_err(corrupt)?;
        let rm = self.clip_map(&ra)?;
        rm.insert("start", r.start.raw() + d).map_err(corrupt)?;
        rm.insert("source_in", r.source_in.raw() + d)
            .map_err(corrupt)?;
        rm.insert("duration", r.duration.raw() - d)
            .map_err(corrupt)?;
        // A fade that no longer fits the shorter sound clip is shortened.
        for (m, len) in [(&lm, l.duration.raw() + d), (&rm, r.duration.raw() - d)] {
            let get = |k: &str| match m.get(k) {
                Some(loro::ValueOrContainer::Value(LoroValue::I64(v))) => v,
                _ => 0,
            };
            let (fi, fo) = (get("fade_in"), get("fade_out"));
            if fi + fo > len {
                m.insert("fade_in", fi.min(len / 2)).map_err(corrupt)?;
                m.insert("fade_out", fo.min(len / 2)).map_err(corrupt)?;
            }
        }
        self.commit(if d > 0 { "L cut" } else { "J cut" });
        Ok((la, ra))
    }

    /// The sound goes on `on`, or else the first audio track free over
    /// `span` (start, length; the clip's own when None), or a new one.
    fn detach_uncommitted(
        &mut self,
        clip: &str,
        span: Option<(Flicks, Flicks)>,
        on: Option<String>,
    ) -> Result<String> {
        let view = self.view();
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let info = view.media(&c.media);
        if t.kind != TrackKind::Video
            || c.generated()
            || c.freeze
            || c.silent
            || !info.is_some_and(|m| m.has_audio)
        {
            return Err(ProjectError::CannotDetach);
        }
        self.clip_map(clip)?;
        let (from, len) = span.unwrap_or((c.start, c.duration));
        let free = view
            .tracks
            .iter()
            .find(|a| a.kind == TrackKind::Audio && check_free(a, None, from, len).is_ok())
            .map(|a| a.id.clone());
        let track = match on.or(free) {
            Some(a) => a,
            None => {
                let n = view
                    .tracks
                    .iter()
                    .filter(|a| a.kind == TrackKind::Audio)
                    .count()
                    + 1;
                let id = self.new_id("t");
                let order: LoroMovableList = self.doc.get_movable_list("tracks");
                order.push(id.as_str()).map_err(corrupt)?;
                let info = self
                    .doc
                    .get_map("track_info")
                    .insert_container(&id, LoroMap::new())
                    .map_err(corrupt)?;
                info.insert("kind", TrackKind::Audio.as_str())
                    .map_err(corrupt)?;
                info.insert("name", format!("A{n}").as_str())
                    .map_err(corrupt)?;
                id
            }
        };
        let id = self.new_id("c");
        let m = self
            .doc
            .get_map("clips")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        m.insert("track", track.as_str()).map_err(corrupt)?;
        m.insert("media", c.media.as_str()).map_err(corrupt)?;
        m.insert("start", c.start.raw()).map_err(corrupt)?;
        m.insert("source_in", c.source_in.raw()).map_err(corrupt)?;
        m.insert("duration", c.duration.raw()).map_err(corrupt)?;
        m.insert("volume", i64::from(c.volume_mb))
            .map_err(corrupt)?;
        if c.pan != 0 {
            m.insert("pan", i64::from(c.pan)).map_err(corrupt)?;
        }
        if c.sound_fx != TrackFx::default() {
            m.insert("sound_fx", encode_sound_fx(&c.sound_fx).as_str())
                .map_err(corrupt)?;
        }
        if !c.label.is_empty() {
            m.insert("label", c.label.as_str()).map_err(corrupt)?;
        }
        if !c.name.is_empty() {
            m.insert("name", c.name.as_str()).map_err(corrupt)?;
        }
        m.insert("fade_in", c.fade_in.raw()).map_err(corrupt)?;
        m.insert("fade_out", c.fade_out.raw()).map_err(corrupt)?;
        if c.speed != SPEED_NORMAL {
            m.insert("speed", i64::from(c.speed)).map_err(corrupt)?;
        }
        if !c.keep_pitch {
            m.insert("keep_pitch", false).map_err(corrupt)?;
        }
        if c.stop_fps > 0 {
            m.insert("stop_fps", i64::from(c.stop_fps))
                .map_err(corrupt)?;
        }
        if c.flip > 0 {
            m.insert("flip", i64::from(c.flip)).map_err(corrupt)?;
        }
        if c.disabled {
            m.insert("disabled", true).map_err(corrupt)?;
        }
        if c.muted {
            m.insert("muted", true).map_err(corrupt)?;
        }
        if c.frame_blend {
            m.insert("frame_blend", true).map_err(corrupt)?;
        }
        if c.upscale {
            m.insert("upscale", true).map_err(corrupt)?;
        }
        if c.interpolate {
            m.insert("interpolate", true).map_err(corrupt)?;
        }
        if c.motion_blur > 0 {
            m.insert("mblur", i64::from(c.motion_blur))
                .map_err(corrupt)?;
        }
        if !c.voice.is_empty() {
            m.insert("voice", c.voice.as_str()).map_err(corrupt)?;
        }
        if !c.cutout.is_empty() {
            m.insert("cutout", c.cutout.as_str()).map_err(corrupt)?;
        }
        if !c.cutout_at.is_empty() {
            m.insert("cutout_at", c.cutout_at.as_str())
                .map_err(corrupt)?;
        }
        if c.face_blur > 0 {
            m.insert("face_blur", i64::from(c.face_blur))
                .map_err(corrupt)?;
        }
        if !c.face_style.is_empty() {
            m.insert("face_style", c.face_style.as_str())
                .map_err(corrupt)?;
        }
        if c.reversed {
            m.insert("reversed", true).map_err(corrupt)?;
        }
        let keys = level_keys(c, Level::Volume);
        if !keys.is_empty() {
            m.insert(Level::Volume.field(), encode_level_keys(keys).as_str())
                .map_err(corrupt)?;
        }
        // The sound stays linked to its picture, so they move together.
        let link = if c.link.is_empty() {
            self.new_id("lk")
        } else {
            c.link.clone()
        };
        m.insert("link", link.as_str()).map_err(corrupt)?;
        let v = self.clip_map(clip)?;
        v.insert("silent", true).map_err(corrupt)?;
        v.insert("link", link.as_str()).map_err(corrupt)?;
        Ok(id)
    }

    /// Check a clip's new source range; titles have no source, so any
    /// positive length will do. Returns the source-in to store.
    fn check_span(
        &self,
        view: &ProjectView,
        c: &ClipView,
        source_in: Flicks,
        duration: Flicks,
    ) -> Result<Flicks> {
        if c.generated() {
            if duration <= Flicks::ZERO {
                return Err(ProjectError::EmptyClip);
            }
            return Ok(Flicks::ZERO);
        }
        let info = view
            .media(&c.media)
            .ok_or_else(|| ProjectError::UnknownMedia(c.media.clone()))?;
        check_clip_range(info, c, source_in, duration)?;
        Ok(source_in)
    }

    /// Set a clip's opacity in thousandths (0 = invisible, 1000 = solid).
    pub fn set_clip_opacity(&mut self, clip: &str, opacity: u32) -> Result<()> {
        if opacity > u32::from(OPACITY_FULL) {
            return Err(ProjectError::InvalidOpacity(opacity));
        }
        let m = self.clip_map(clip)?;
        m.insert("opacity", i64::from(opacity)).map_err(corrupt)?;
        self.commit("Opacity");
        Ok(())
    }

    /// Set a clip's gain in millibels (-6000..=1200).
    pub fn set_clip_volume(&mut self, clip: &str, millibels: i32) -> Result<()> {
        if !(VOLUME_MIN_MB..=VOLUME_MAX_MB).contains(&millibels) {
            return Err(ProjectError::InvalidVolume(millibels));
        }
        let m = self.clip_map(clip)?;
        m.insert("volume", i64::from(millibels)).map_err(corrupt)?;
        self.commit("Volume");
        Ok(())
    }

    /// Set several clips' volumes (millibels each) in one undo step named
    /// `label`; nothing changes if any is out of range or locked.
    pub fn set_clip_volumes(&mut self, items: &[(String, i32)], label: &str) -> Result<()> {
        if let Some((_, mb)) = items
            .iter()
            .find(|(_, mb)| !(VOLUME_MIN_MB..=VOLUME_MAX_MB).contains(mb))
        {
            return Err(ProjectError::InvalidVolume(*mb));
        }
        let maps = items
            .iter()
            .map(|(c, mb)| Ok((self.clip_map(c)?, *mb)))
            .collect::<Result<Vec<_>>>()?;
        for (m, mb) in maps {
            m.insert("volume", i64::from(mb)).map_err(corrupt)?;
        }
        self.commit(label);
        Ok(())
    }

    /// Give clips their own sound processing (the same for each), in one
    /// undo step; flat and off clears it.
    pub fn set_clip_sound_fx(&mut self, clips: &[String], fx: &TrackFx) -> Result<()> {
        check_fx(fx)?;
        let maps = clips
            .iter()
            .map(|c| self.clip_map(c))
            .collect::<Result<Vec<_>>>()?;
        for m in maps {
            if *fx == TrackFx::default() {
                if m.get("sound_fx").is_some() {
                    m.delete("sound_fx").map_err(corrupt)?;
                }
            } else {
                m.insert("sound_fx", encode_sound_fx(fx).as_str())
                    .map_err(corrupt)?;
            }
        }
        self.commit("Clip sound");
        Ok(())
    }

    /// Place clips' sound between left (PAN_MIN) and right (PAN_MAX), in
    /// one undo step.
    pub fn set_clip_pan(&mut self, clips: &[String], pan: i16) -> Result<()> {
        if !(PAN_MIN..=PAN_MAX).contains(&pan) {
            return Err(ProjectError::InvalidPan(pan));
        }
        let maps = clips
            .iter()
            .map(|c| self.clip_map(c))
            .collect::<Result<Vec<_>>>()?;
        for m in maps {
            m.insert("pan", i64::from(pan)).map_err(corrupt)?;
        }
        self.commit("Pan");
        Ok(())
    }

    /// Give clips a colour label (one of CLIP_LABELS), or take it off with
    /// "". One undo step.
    pub fn set_clip_label(&mut self, clips: &[String], label: &str) -> Result<()> {
        if !label.is_empty() && !CLIP_LABELS.contains(&label) {
            return Err(ProjectError::InvalidLabel(label.to_string()));
        }
        let maps = clips
            .iter()
            .map(|c| self.clip_map(c))
            .collect::<Result<Vec<_>>>()?;
        for m in maps {
            if label.is_empty() {
                if m.get("label").is_some() {
                    m.delete("label").map_err(corrupt)?;
                }
            } else {
                m.insert("label", label).map_err(corrupt)?;
            }
        }
        self.commit("Clip colour");
        Ok(())
    }

    /// Set a clip's fade-in and fade-out lengths.
    pub fn set_clip_fades(&mut self, clip: &str, fade_in: Flicks, fade_out: Flicks) -> Result<()> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if fade_in < Flicks::ZERO || fade_out < Flicks::ZERO || fade_in + fade_out > c.duration {
            return Err(ProjectError::InvalidFade);
        }
        let m = self.clip_map(clip)?;
        m.insert("fade_in", fade_in.raw()).map_err(corrupt)?;
        m.insert("fade_out", fade_out.raw()).map_err(corrupt)?;
        self.commit("Fades");
        Ok(())
    }

    /// Set the cross-dissolve into a clip from the one before it (zero for a
    /// straight cut).
    pub fn set_clip_dissolve(&mut self, clip: &str, length: Flicks) -> Result<()> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if length < Flicks::ZERO || length > c.duration {
            return Err(ProjectError::InvalidDissolve);
        }
        let m = self.clip_map(clip)?;
        m.insert("dissolve", length.raw()).map_err(corrupt)?;
        self.commit(if length == Flicks::ZERO {
            "Remove dissolve"
        } else {
            "Dissolve"
        });
        Ok(())
    }

    /// Set many transitions at once (clip, length, look from
    /// `DISSOLVE_KINDS`), in one undo step; nothing changes if any is
    /// invalid.
    pub fn set_transitions(&mut self, items: &[(String, Flicks, String)]) -> Result<()> {
        let view = self.view();
        let mut maps = Vec::with_capacity(items.len());
        for (clip, length, kind) in items {
            let (_, c) = view
                .clip(clip)
                .ok_or_else(|| ProjectError::UnknownClip(clip.clone()))?;
            if *length < Flicks::ZERO
                || *length > c.duration
                || !DISSOLVE_KINDS.contains(&kind.as_str())
            {
                return Err(ProjectError::InvalidDissolve);
            }
            maps.push((self.clip_map(clip)?, *length, kind.as_str()));
        }
        for (m, length, kind) in maps {
            m.insert("dissolve", length.raw()).map_err(corrupt)?;
            m.insert("dissolve_kind", kind).map_err(corrupt)?;
        }
        self.commit("Transitions");
        Ok(())
    }

    /// Choose how a clip's transition looks: one of `DISSOLVE_KINDS`.
    pub fn set_dissolve_kind(&mut self, clip: &str, kind: &str) -> Result<()> {
        if !DISSOLVE_KINDS.contains(&kind) {
            return Err(ProjectError::InvalidDissolve);
        }
        if self.view().clip(clip).is_none() {
            return Err(ProjectError::UnknownClip(clip.to_string()));
        }
        self.clip_map(clip)?
            .insert("dissolve_kind", kind)
            .map_err(corrupt)?;
        self.commit("Transition");
        Ok(())
    }

    /// Set a clip's primary colour correction (`Grade::default()` resets it).
    pub fn set_clip_grade(&mut self, clip: &str, grade: &Grade) -> Result<()> {
        if !grade.is_valid() {
            return Err(ProjectError::InvalidGrade);
        }
        if self.view().clip(clip).is_none() {
            return Err(ProjectError::UnknownClip(clip.to_string()));
        }
        write_grade(&self.clip_map(clip)?, grade)?;
        self.commit("Colour");
        Ok(())
    }

    /// Set where a clip's picture sits in the frame (`Transform::default()`
    /// resets it).
    pub fn set_clip_transform(&mut self, clip: &str, t: &Transform) -> Result<()> {
        if !t.is_valid() {
            return Err(ProjectError::InvalidTransform);
        }
        if self.view().clip(clip).is_none() {
            return Err(ProjectError::UnknownClip(clip.to_string()));
        }
        write_transform(&self.clip_map(clip)?, t)?;
        self.commit("Transform");
        Ok(())
    }

    /// Choose whether a sped-up or slowed clip keeps its pitch.
    /// Blend neighbouring frames when a clip plays slower than its media
    /// (smoother slow motion), or show whole frames. One undo step.
    /// Remove the background of a video clip, keeping "people" or the main
    /// "subject", or "" to show the whole picture again. One undo step.
    pub fn set_clip_cutout(&mut self, clip: &str, kind: &str) -> Result<()> {
        if !CUTOUT_KINDS.contains(&kind) {
            return Err(ProjectError::InvalidCutout);
        }
        let m = self.clip_map(clip)?;
        m.insert("cutout", kind).map_err(corrupt)?;
        if kind != "object" {
            m.delete("cutout_at").map_err(corrupt)?;
        }
        self.commit(if kind.is_empty() {
            "Keep background"
        } else {
            "Remove background"
        });
        Ok(())
    }

    /// Keep only the object the user clicked: `x`, `y` in thousandths of the
    /// frame, at media time `at`. The object is followed through the clip
    /// from there. One undo step.
    pub fn set_clip_cutout_object(&mut self, clip: &str, x: u16, y: u16, at: Flicks) -> Result<()> {
        if x > 1000 || y > 1000 || at.raw() < 0 {
            return Err(ProjectError::InvalidCutout);
        }
        let m = self.clip_map(clip)?;
        m.insert("cutout", "object").map_err(corrupt)?;
        m.insert("cutout_at", format!("{x},{y},{}", at.raw()).as_str())
            .map_err(corrupt)?;
        self.commit("Keep the picked object");
        Ok(())
    }

    /// How a clip's faces are hidden: "" or "blur", "pixelate" or "bar". One undo step.
    pub fn set_clip_face_style(&mut self, clip: &str, style: &str) -> Result<()> {
        let style = if style == "blur" { "" } else { style };
        if !FACE_STYLES.contains(&style) {
            return Err(ProjectError::InvalidFaceStyle);
        }
        let m = self.clip_map(clip)?;
        if style.is_empty() {
            m.delete("face_style").map_err(corrupt)?;
        } else {
            m.insert("face_style", style).map_err(corrupt)?;
        }
        self.commit(match style {
            "pixelate" => "Pixelate faces",
            "bar" => "Cover faces",
            _ => "Blur faces",
        });
        Ok(())
    }

    /// Blur the faces in a video clip, 1 to 100, or 0 to show them. One undo step.
    pub fn set_clip_face_blur(&mut self, clip: &str, amount: u16) -> Result<()> {
        if amount > 100 {
            return Err(ProjectError::InvalidFaceBlur);
        }
        self.clip_map(clip)?
            .insert("face_blur", i64::from(amount))
            .map_err(corrupt)?;
        self.commit(if amount == 0 {
            "Show faces"
        } else {
            "Blur faces"
        });
        Ok(())
    }

    pub fn set_clip_frame_blend(&mut self, clip: &str, on: bool) -> Result<()> {
        self.clip_map(clip)?
            .insert("frame_blend", on)
            .map_err(corrupt)?;
        self.commit(if on { "Frame blending" } else { "Whole frames" });
        Ok(())
    }

    /// How slow motion fills the frames between source frames, as one step:
    /// "repeat" (whole frames), "blend" (mix the nearest two) or "ai"
    /// (in-between frames from the frame interpolator).
    pub fn set_clip_slow_frames(&mut self, clip: &str, mode: &str) -> Result<()> {
        let label = match mode {
            "repeat" => "Whole frames",
            "blend" => "Frame blending",
            "ai" => "Smooth slow motion",
            _ => return Err(ProjectError::InvalidSlowFrames(mode.to_string())),
        };
        let m = self.clip_map(clip)?;
        m.insert("frame_blend", mode == "blend").map_err(corrupt)?;
        m.insert("interpolate", mode == "ai").map_err(corrupt)?;
        self.commit(label);
        Ok(())
    }

    /// A voice effect on a clip's sound ("" turns it off).
    pub fn set_clip_voice(&mut self, clip: &str, voice: &str) -> Result<()> {
        if !voice.is_empty() && !crate::model::VOICES.contains(&voice) {
            return Err(ProjectError::InvalidVoice(voice.to_string()));
        }
        let m = self.clip_map(clip)?;
        if voice.is_empty() {
            if m.get("voice").is_some() {
                m.delete("voice").map_err(corrupt)?;
            }
        } else {
            m.insert("voice", voice).map_err(corrupt)?;
        }
        self.commit(if voice.is_empty() {
            "No voice effect"
        } else {
            "Voice effect"
        });
        Ok(())
    }

    /// Motion blur for a clip's movement: shutter in thousandths of a frame (0 = off).
    pub fn set_clip_motion_blur(&mut self, clip: &str, shutter: u16) -> Result<()> {
        if shutter > 1000 {
            return Err(ProjectError::InvalidEffect);
        }
        let m = self.clip_map(clip)?;
        if shutter > 0 {
            m.insert("mblur", i64::from(shutter)).map_err(corrupt)?;
        } else if m.get("mblur").is_some() {
            m.delete("mblur").map_err(corrupt)?;
        }
        self.commit(if shutter > 0 {
            "Motion blur"
        } else {
            "No motion blur"
        });
        Ok(())
    }

    pub fn set_clip_upscale(&mut self, clip: &str, on: bool) -> Result<()> {
        self.clip_map(clip)?
            .insert("upscale", on)
            .map_err(corrupt)?;
        self.commit(if on {
            "Upscale with AI"
        } else {
            "Stop upscaling"
        });
        Ok(())
    }

    pub fn set_clip_keep_pitch(&mut self, clip: &str, keep: bool) -> Result<()> {
        self.clip_map(clip)?
            .insert("keep_pitch", keep)
            .map_err(corrupt)?;
        self.commit(if keep { "Keep pitch" } else { "Tape pitch" });
        Ok(())
    }

    /// Play a clip backwards, or forwards again. The clip keeps its place
    /// and length and shows the same stretch of media; its keyframes stay on
    /// the same moments of the picture. One undo step.
    pub fn set_clip_reversed(&mut self, clip: &str, reversed: bool) -> Result<()> {
        // Its detached sound (or picture) turns round with it.
        let view = self.view();
        let partners: Vec<String> = view
            .clip(clip)
            .map(|(_, c)| {
                Self::exact_partners(&view, c)
                    .into_iter()
                    .map(|(_, o)| o.id.clone())
                    .collect()
            })
            .unwrap_or_default();
        if self.reverse_uncommitted(clip, reversed)? {
            for p in &partners {
                self.reverse_uncommitted(p, reversed)?;
            }
            self.commit(if reversed { "Reverse" } else { "Play forwards" });
        }
        Ok(())
    }

    /// `set_clip_reversed` without the undo step; false when nothing changed.
    pub(crate) fn reverse_uncommitted(&mut self, clip: &str, reversed: bool) -> Result<bool> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let info = view.media(&c.media);
        let Some(info) = info.filter(|m| !c.generated() && !c.freeze && !m.still) else {
            return Err(ProjectError::CannotReverse);
        };
        if c.reversed == reversed {
            return Ok(false);
        }
        // Times in the media mirror about its end: a moment `a` seconds in
        // is `duration - a` seconds into the media played backwards.
        let total = info.duration;
        let flip = |at: Flicks| Flicks((total - at).raw().max(0));
        let source_in = flip(c.source_in + c.source_span(c.duration));
        let m = self.clip_map(clip)?;
        m.insert("source_in", source_in.raw()).map_err(corrupt)?;
        m.insert("reversed", reversed).map_err(corrupt)?;
        if !c.transform_keys.is_empty() {
            let mut keys: Vec<TransformKey> = c
                .transform_keys
                .iter()
                .map(|k| TransformKey {
                    at: flip(k.at),
                    ..*k
                })
                .collect();
            keys.reverse();
            reverse_eases(&mut keys, |k| &mut k.ease);
            m.insert("tf_keys", encode_keys(&keys).as_str())
                .map_err(corrupt)?;
        }
        if !c.mask_path.is_empty() {
            let mut keys: Vec<MaskKey> = c
                .mask_path
                .iter()
                .map(|k| MaskKey {
                    at: flip(k.at),
                    ..*k
                })
                .collect();
            keys.reverse();
            m.insert("mask_path", encode_mask_path(&keys).as_str())
                .map_err(corrupt)?;
        }
        for level in Level::ALL {
            let old = level_keys(c, level);
            if old.is_empty() {
                continue;
            }
            let mut keys: Vec<LevelKey> = old
                .iter()
                .map(|k| LevelKey {
                    at: flip(k.at),
                    ..*k
                })
                .collect();
            keys.reverse();
            reverse_eases(&mut keys, |k| &mut k.ease);
            m.insert(level.field(), encode_level_keys(&keys).as_str())
                .map_err(corrupt)?;
        }
        Ok(true)
    }

    /// Play a clip faster or slower (thousandths, 1000 = normal). The clip
    /// keeps its start and the media it plays through, so it gets shorter
    /// or longer, and later clips on its track move by the change.
    pub fn set_clip_speed(&mut self, clip: &str, speed: u32) -> Result<()> {
        let view = self.view();
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if !(SPEED_MIN..=SPEED_MAX).contains(&speed) || c.generated() || c.freeze {
            return Err(ProjectError::InvalidSpeed);
        }
        let span = c.source_span(c.duration);
        let duration = span * i64::from(SPEED_NORMAL) / i64::from(speed);
        if duration <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        let shift = duration - c.duration;
        // Its detached sound (or picture) changes speed with it.
        let mut members: Vec<(&TrackView, &ClipView)> = vec![(t, c)];
        members.extend(Self::exact_partners(&view, c));
        let later: Vec<(String, Flicks)> = members
            .iter()
            .flat_map(|(mt, m)| {
                mt.clips
                    .iter()
                    .filter(|o| o.id != m.id && o.start >= m.end())
            })
            .map(|o| (o.id.clone(), o.start))
            .collect();
        for (_, mc) in &members {
            let m = self.clip_map(&mc.id)?;
            m.insert("speed", i64::from(speed)).map_err(corrupt)?;
            m.insert("duration", duration.raw()).map_err(corrupt)?;
        }
        for (id, s) in &later {
            self.clip_map(id)?
                .insert("start", (*s + shift).raw())
                .map_err(corrupt)?;
        }
        let shifts: Vec<(String, Flicks)> = later.into_iter().map(|(id, _)| (id, shift)).collect();
        self.follow_links(&view, &shifts, &std::collections::HashSet::new())?;
        self.commit("Speed");
        Ok(())
    }

    /// Ramp a clip's speed: it is cut into `speeds.len()` parts that each
    /// play an equal share of its media at their own speed (thousandths),
    /// so a run of speeds such as 1000, 2000, 4000, 2000, 1000 plays
    /// normal, fast, normal. The clip keeps its start and its media; later
    /// clips on its track move by the change in length. One undo step;
    /// returns the parts' ids in order (the first is the clip's own id).
    pub fn speed_ramp(&mut self, clip: &str, speeds: &[u32]) -> Result<Vec<String>> {
        let view = self.view();
        self.clip_map(clip)?;
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if !(2..=MAX_RAMP_STEPS).contains(&speeds.len())
            || speeds.iter().any(|s| !(SPEED_MIN..=SPEED_MAX).contains(s))
            || c.generated()
            || c.freeze
        {
            return Err(ProjectError::InvalidSpeed);
        }
        let n = speeds.len() as i64;
        let span = c.source_span(c.duration);
        let mut parts = Vec::with_capacity(speeds.len());
        let mut start = c.start;
        for (k, speed) in speeds.iter().enumerate() {
            let k = k as i64;
            let source_in = c.source_in + span * k / n;
            let piece = c.source_in + span * (k + 1) / n - source_in;
            let duration = piece * i64::from(SPEED_NORMAL) / i64::from(*speed);
            if duration <= Flicks::ZERO {
                return Err(ProjectError::EmptyClip);
            }
            parts.push((start, source_in, duration, *speed));
            start = start + duration;
        }
        let shift = start - c.end();
        let later: Vec<(String, Flicks)> = t
            .clips
            .iter()
            .filter(|o| o.id != c.id && o.start >= c.end())
            .map(|o| (o.id.clone(), o.start))
            .collect();
        let end = c.end();
        let first = c.start;
        let mut ids = vec![clip.to_string()];
        // Cut at equal timeline steps first (any point inside will do), then
        // give every part its own media range, speed and place.
        let step = (end - first) / n;
        if step <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        for k in 1..n {
            let right = self.split_uncommitted(ids.last().unwrap(), first + step * k)?;
            ids.push(right);
        }
        for (id, (start, source_in, duration, speed)) in ids.iter().zip(parts) {
            let m = self.clip_map(id)?;
            m.insert("start", start.raw()).map_err(corrupt)?;
            m.insert("source_in", source_in.raw()).map_err(corrupt)?;
            m.insert("duration", duration.raw()).map_err(corrupt)?;
            m.insert("speed", i64::from(speed)).map_err(corrupt)?;
        }
        for (id, s) in later {
            self.clip_map(&id)?
                .insert("start", (s + shift).raw())
                .map_err(corrupt)?;
        }
        self.commit("Speed ramp");
        Ok(ids)
    }

    /// Add a transform keyframe at media time `at` (replacing one already
    /// there). The first key turns animation on for the clip.
    pub fn set_transform_key(&mut self, clip: &str, at: Flicks, t: &Transform) -> Result<()> {
        if !t.is_valid() {
            return Err(ProjectError::InvalidTransform);
        }
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if at < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        let mut keys = c.transform_keys.clone();
        let ease = keys.iter().find(|k| k.at == at).map(|k| k.ease);
        keys.retain(|k| k.at != at);
        keys.push(TransformKey {
            at,
            transform: *t,
            ease: ease.unwrap_or_default(),
        });
        keys.sort_by_key(|k| k.at);
        if keys.len() > MAX_KEYS {
            return Err(ProjectError::TooManyKeys);
        }
        self.clip_map(clip)?
            .insert("tf_keys", encode_keys(&keys).as_str())
            .map_err(corrupt)?;
        self.commit("Keyframe");
        Ok(())
    }

    /// Replace all of a clip's transform keyframes (an empty list clears
    /// them; the fixed transform applies again). One undo step named `label`.
    pub fn set_transform_keys(
        &mut self,
        clip: &str,
        keys: &[TransformKey],
        label: &str,
    ) -> Result<()> {
        if keys.iter().any(|k| !k.transform.is_valid()) {
            return Err(ProjectError::InvalidTransform);
        }
        if keys.iter().any(|k| k.at < Flicks::ZERO) {
            return Err(ProjectError::NegativeStart);
        }
        let mut keys = keys.to_vec();
        keys.sort_by_key(|k| k.at);
        keys.dedup_by_key(|k| k.at);
        if keys.len() > MAX_KEYS {
            return Err(ProjectError::TooManyKeys);
        }
        let m = self.clip_map(clip)?;
        if keys.is_empty() {
            if m.get("tf_keys").is_some() {
                m.delete("tf_keys").map_err(corrupt)?;
            }
        } else {
            m.insert("tf_keys", encode_keys(&keys).as_str())
                .map_err(corrupt)?;
        }
        self.commit(label);
        Ok(())
    }

    /// Add an opacity or volume keyframe at media time `at` (replacing one
    /// already there). The first key turns animation on for that property.
    pub fn set_level_key(
        &mut self,
        clip: &str,
        level: Level,
        at: Flicks,
        value: i32,
    ) -> Result<()> {
        if !level.is_valid(value) {
            return Err(ProjectError::InvalidKeyValue(value));
        }
        if at < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let mut keys = level_keys(c, level).to_vec();
        let ease = keys.iter().find(|k| k.at == at).map(|k| k.ease);
        keys.retain(|k| k.at != at);
        keys.push(LevelKey {
            at,
            value,
            ease: ease.unwrap_or_default(),
        });
        keys.sort_by_key(|k| k.at);
        if keys.len() > MAX_KEYS {
            return Err(ProjectError::TooManyKeys);
        }
        self.clip_map(clip)?
            .insert(level.field(), encode_level_keys(&keys).as_str())
            .map_err(corrupt)?;
        self.commit("Keyframe");
        Ok(())
    }

    /// Replace the opacity or volume keyframes of several clips at once (an
    /// empty list clears a clip's keys). One undo step named `label`.
    pub fn set_level_keys(
        &mut self,
        level: Level,
        edits: &[(String, Vec<LevelKey>)],
        label: &str,
    ) -> Result<()> {
        let view = self.view();
        let mut planned = Vec::with_capacity(edits.len());
        for (clip, keys) in edits {
            view.clip(clip)
                .ok_or_else(|| ProjectError::UnknownClip(clip.clone()))?;
            let mut keys = keys.clone();
            if let Some(k) = keys.iter().find(|k| !level.is_valid(k.value)) {
                return Err(ProjectError::InvalidKeyValue(k.value));
            }
            if keys.iter().any(|k| k.at < Flicks::ZERO) {
                return Err(ProjectError::NegativeStart);
            }
            keys.sort_by_key(|k| k.at);
            keys.dedup_by_key(|k| k.at);
            if keys.len() > MAX_KEYS {
                return Err(ProjectError::TooManyKeys);
            }
            planned.push((self.clip_map(clip)?, keys));
        }
        for (m, keys) in planned {
            if keys.is_empty() {
                if m.get(level.field()).is_some() {
                    m.delete(level.field()).map_err(corrupt)?;
                }
            } else {
                m.insert(level.field(), encode_level_keys(&keys).as_str())
                    .map_err(corrupt)?;
            }
        }
        self.commit(label);
        Ok(())
    }

    /// Move the opacity or volume keyframe at `from` to media time `to`,
    /// replacing any key already there. One undo step.
    pub fn move_level_key(
        &mut self,
        clip: &str,
        level: Level,
        from: Flicks,
        to: Flicks,
    ) -> Result<()> {
        if to < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let mut keys = level_keys(c, level).to_vec();
        let Some(key) = keys.iter().find(|k| k.at == from).copied() else {
            return Err(ProjectError::NoKey);
        };
        if from == to {
            return Ok(());
        }
        keys.retain(|k| k.at != from && k.at != to);
        keys.push(LevelKey { at: to, ..key });
        keys.sort_by_key(|k| k.at);
        self.clip_map(clip)?
            .insert(level.field(), encode_level_keys(&keys).as_str())
            .map_err(corrupt)?;
        self.commit("Move keyframe");
        Ok(())
    }

    /// Move the transform keyframe at `from` to media time `to`, replacing
    /// any key already there. One undo step.
    pub fn move_transform_key(&mut self, clip: &str, from: Flicks, to: Flicks) -> Result<()> {
        if to < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let mut keys = c.transform_keys.clone();
        let Some(key) = keys.iter().find(|k| k.at == from).copied() else {
            return Err(ProjectError::NoKey);
        };
        if from == to {
            return Ok(());
        }
        keys.retain(|k| k.at != from && k.at != to);
        keys.push(TransformKey { at: to, ..key });
        keys.sort_by_key(|k| k.at);
        self.clip_map(clip)?
            .insert("tf_keys", encode_keys(&keys).as_str())
            .map_err(corrupt)?;
        self.commit("Move keyframe");
        Ok(())
    }

    /// Remove the opacity or volume keyframe at media time `at`, or every one
    /// when `at` is None.
    pub fn delete_level_key(&mut self, clip: &str, level: Level, at: Option<Flicks>) -> Result<()> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let before = level_keys(c, level);
        let mut keys = before.to_vec();
        match at {
            Some(at) => keys.retain(|k| k.at != at),
            None => keys.clear(),
        }
        if keys.len() == before.len() {
            return Ok(());
        }
        self.clip_map(clip)?
            .insert(level.field(), encode_level_keys(&keys).as_str())
            .map_err(corrupt)?;
        self.commit(if at.is_some() {
            "Delete keyframe"
        } else {
            "Delete keyframes"
        });
        Ok(())
    }

    /// Remove the transform keyframe at media time `at`, or every one when
    /// `at` is None. With none left, the clip's fixed transform applies.
    pub fn delete_transform_key(&mut self, clip: &str, at: Option<Flicks>) -> Result<()> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let mut keys = c.transform_keys.clone();
        match at {
            Some(at) => keys.retain(|k| k.at != at),
            None => keys.clear(),
        }
        if keys.len() == c.transform_keys.len() {
            return Ok(());
        }
        self.clip_map(clip)?
            .insert("tf_keys", encode_keys(&keys).as_str())
            .map_err(corrupt)?;
        self.commit(if at.is_some() {
            "Delete keyframe"
        } else {
            "Delete keyframes"
        });
        Ok(())
    }

    /// Set how the transform moves on from the key at media time `at`, or
    /// from every key when `at` is None. One undo step.
    pub fn set_transform_ease(&mut self, clip: &str, at: Option<Flicks>, ease: Ease) -> Result<()> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let mut keys = c.transform_keys.clone();
        if !ease_keys(&mut keys, at, ease, |k| (k.at, &mut k.ease))? {
            return Ok(());
        }
        self.clip_map(clip)?
            .insert("tf_keys", encode_keys(&keys).as_str())
            .map_err(corrupt)?;
        self.commit("Easing");
        Ok(())
    }

    /// Set how an opacity or volume moves on from the key at media time
    /// `at`, or from every key when `at` is None. One undo step.
    pub fn set_level_ease(
        &mut self,
        clip: &str,
        level: Level,
        at: Option<Flicks>,
        ease: Ease,
    ) -> Result<()> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let mut keys = level_keys(c, level).to_vec();
        if !ease_keys(&mut keys, at, ease, |k| (k.at, &mut k.ease))? {
            return Ok(());
        }
        self.clip_map(clip)?
            .insert(level.field(), encode_level_keys(&keys).as_str())
            .map_err(corrupt)?;
        self.commit("Easing");
        Ok(())
    }

    /// Copy clips, with every setting they have, to new places: each item is
    /// (clip to copy, track to put it on, start). All of them land or none
    /// do, as one undo step. Returns the new clips' ids in the same order.
    pub fn paste_clips(&mut self, items: &[(String, String, Flicks)]) -> Result<Vec<String>> {
        let ids = self.paste_uncommitted(items, true)?;
        self.commit(if items.len() == 1 {
            "Paste clip"
        } else {
            "Paste clips"
        });
        Ok(ids)
    }

    /// `paste_clips` without the commit, for edits that paste as one step
    /// of something larger. Without `check_space` the caller makes room
    /// itself (the pasted clips still may not overlap each other).
    pub(super) fn paste_uncommitted(
        &mut self,
        items: &[(String, String, Flicks)],
        check_space: bool,
    ) -> Result<Vec<String>> {
        let view = self.view();
        let mut planned: Vec<(String, Flicks, Flicks)> = Vec::new();
        for (clip, track, start) in items {
            let (_, c) = view
                .clip(clip)
                .ok_or_else(|| ProjectError::UnknownClip(clip.clone()))?;
            let to = view
                .track(track)
                .ok_or_else(|| ProjectError::UnknownTrack(track.clone()))?;
            if c.generated() {
                if to.kind != TrackKind::Video {
                    return Err(ProjectError::TitleNeedsVideoTrack);
                }
            } else {
                let info = view
                    .media(&c.media)
                    .ok_or_else(|| ProjectError::UnknownMedia(c.media.clone()))?;
                check_kind(to.kind, info)?;
                if self.would_nest_itself(track, &c.media) {
                    return Err(ProjectError::NestsItself);
                }
            }
            if check_space {
                check_free(to, None, *start, c.duration)?;
            }
            let end = *start + c.duration;
            if planned
                .iter()
                .any(|(t, s, e)| t == track && *start < *e && *s < end)
            {
                return Err(ProjectError::Overlap(clip.clone()));
            }
            planned.push((track.clone(), *start, end));
        }
        let mut ids = Vec::with_capacity(items.len());
        // Copies of clips linked to each other are linked to each other (in
        // a new group), never to the originals.
        let mut relink: Vec<(String, String)> = Vec::new();
        for (clip, track, start) in items {
            let LoroValue::Map(fields) = self.clip_map_any(clip)?.get_deep_value() else {
                return Err(ProjectError::UnknownClip(clip.clone()));
            };
            let id = self.new_id("c");
            let m = self
                .doc
                .get_map("clips")
                .insert_container(&id, LoroMap::new())
                .map_err(corrupt)?;
            for (k, v) in fields.iter() {
                if k != "track" && k != "start" && k != "link" {
                    m.insert(k, v.clone()).map_err(corrupt)?;
                }
            }
            m.insert("track", track.as_str()).map_err(corrupt)?;
            m.insert("start", start.raw()).map_err(corrupt)?;
            if let Some(LoroValue::String(l)) = fields.get("link") {
                relink.push((l.to_string(), id.clone()));
            }
            ids.push(id);
        }
        let mut groups: Vec<&str> = relink.iter().map(|(l, _)| l.as_str()).collect();
        groups.sort_unstable();
        groups.dedup();
        for old in groups {
            let copies: Vec<&String> = relink
                .iter()
                .filter(|(l, _)| l == old)
                .map(|(_, id)| id)
                .collect();
            if copies.len() < 2 {
                continue;
            }
            let fresh = self.new_id("lk");
            for id in copies {
                self.clip_map(id)?
                    .insert("link", fresh.as_str())
                    .map_err(corrupt)?;
            }
        }
        Ok(ids)
    }

    /// Move several clips at once (each to its own track and start), as one
    /// undo step. The moved clips may pass over each other's old places;
    /// they must not overlap anything that stays, or each other.
    pub fn move_clips(&mut self, items: &[(String, String, Flicks)]) -> Result<()> {
        let view = self.view();
        let moving: std::collections::HashSet<&str> =
            items.iter().map(|(c, _, _)| c.as_str()).collect();
        let mut planned: Vec<(String, Flicks, Flicks)> = Vec::new();
        for (clip, track, start) in items {
            let (_, c) = view
                .clip(clip)
                .ok_or_else(|| ProjectError::UnknownClip(clip.clone()))?;
            let to = view
                .track(track)
                .ok_or_else(|| ProjectError::UnknownTrack(track.clone()))?;
            self.clip_map(clip)?;
            if c.generated() {
                if to.kind != TrackKind::Video {
                    return Err(ProjectError::TitleNeedsVideoTrack);
                }
            } else {
                let info = view
                    .media(&c.media)
                    .ok_or_else(|| ProjectError::UnknownMedia(c.media.clone()))?;
                check_kind(to.kind, info)?;
            }
            if *start < Flicks::ZERO {
                return Err(ProjectError::NegativeStart);
            }
            let end = *start + c.duration;
            if let Some(o) = to
                .clips
                .iter()
                .find(|o| !moving.contains(o.id.as_str()) && *start < o.end() && o.start < end)
            {
                return Err(ProjectError::Overlap(o.id.clone()));
            }
            if planned
                .iter()
                .any(|(t, s, e)| t == track && *start < *e && *s < end)
            {
                return Err(ProjectError::Overlap(clip.clone()));
            }
            planned.push((track.clone(), *start, end));
        }
        for (clip, track, start) in items {
            let m = self.clip_map(clip)?;
            m.insert("track", track.as_str()).map_err(corrupt)?;
            m.insert("start", start.raw()).map_err(corrupt)?;
        }
        self.commit(if items.len() == 1 {
            "Move clip"
        } else {
            "Move clips"
        });
        Ok(())
    }

    /// Remove several clips as one undo step.
    pub fn delete_clips(&mut self, ids: &[String]) -> Result<()> {
        let view = self.view();
        if let Some(missing) = ids.iter().find(|id| view.clip(id).is_none()) {
            return Err(ProjectError::UnknownClip(missing.clone()));
        }
        for id in ids {
            self.clip_map(id)?;
        }
        let clips = self.doc.get_map("clips");
        for id in ids {
            clips.delete(id).map_err(corrupt)?;
        }
        self.commit(if ids.len() == 1 {
            "Delete clip"
        } else {
            "Delete clips"
        });
        Ok(())
    }

    /// Rename a track.
    pub fn rename_track(&mut self, track: &str, name: &str) -> Result<()> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 60 {
            return Err(ProjectError::InvalidTrackName);
        }
        let info = self.track_map(track)?;
        info.insert("name", name).map_err(corrupt)?;
        self.commit("Rename track");
        Ok(())
    }

    /// Remove a track and every clip on it, as one undo step.
    pub fn delete_track(&mut self, track: &str) -> Result<()> {
        let view = self.view();
        let t = view
            .track(track)
            .ok_or_else(|| ProjectError::UnknownTrack(track.to_string()))?;
        let clips = self.doc.get_map("clips");
        for c in &t.clips {
            clips.delete(&c.id).map_err(corrupt)?;
        }
        let order: LoroMovableList = self.doc.get_movable_list("tracks");
        if let Some(i) = self.track_index(track) {
            order.delete(i, 1).map_err(corrupt)?;
        }
        self.doc
            .get_map("track_info")
            .delete(track)
            .map_err(corrupt)?;
        self.commit("Delete track");
        Ok(())
    }

    /// Move a track to position `to` in the track order (0 = first).
    pub fn move_track(&mut self, track: &str, to: usize) -> Result<()> {
        let from = self
            .track_index(track)
            .ok_or_else(|| ProjectError::UnknownTrack(track.to_string()))?;
        let order: LoroMovableList = self.doc.get_movable_list("tracks");
        let to = to.min(order.len().saturating_sub(1));
        if from == to {
            return Ok(());
        }
        order.mov(from, to).map_err(corrupt)?;
        self.commit("Move track");
        Ok(())
    }

    fn track_index(&self, track: &str) -> Option<usize> {
        match self.doc.get_movable_list("tracks").get_deep_value() {
            LoroValue::List(l) => l
                .iter()
                .position(|v| v.as_string().is_some_and(|s| s.as_str() == track)),
            _ => None,
        }
    }

    fn track_map(&self, track: &str) -> Result<LoroMap> {
        match self.doc.get_map("track_info").get(track) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => Ok(m),
            _ => Err(ProjectError::UnknownTrack(track.to_string())),
        }
    }

    /// Set how a clip blends with the layers below it.
    pub fn set_clip_blend(&mut self, clip: &str, blend: BlendMode) -> Result<()> {
        let m = self.clip_map(clip)?;
        m.insert("blend", blend.as_str()).map_err(corrupt)?;
        self.commit("Blend mode");
        Ok(())
    }

    /// Cut a clip in two at timeline time `at`, which must fall strictly
    /// inside it. The left part keeps the clip's id; the right part is a new
    /// clip with the same media, opacity and blend. Returns the new id.
    pub fn split_clip(&mut self, clip: &str, at: Flicks) -> Result<String> {
        let id = self.split_uncommitted(clip, at)?;
        self.commit("Split clip");
        Ok(id)
    }

    /// Cut a clip at several timeline times at once (scene cuts, beats), as
    /// one undo step. Times outside the clip, or repeated, are skipped.
    /// Returns the new clips' ids, earliest first.
    pub fn split_clip_at(&mut self, clip: &str, times: &[Flicks]) -> Result<Vec<String>> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let mut cuts: Vec<Flicks> = times
            .iter()
            .copied()
            .filter(|&t| t > c.start && t < c.end())
            .collect();
        cuts.sort();
        cuts.dedup();
        if cuts.is_empty() {
            return Err(ProjectError::SplitOutside);
        }
        // Latest first: the left part keeps the clip's id each time.
        let mut ids = Vec::with_capacity(cuts.len());
        for &at in cuts.iter().rev() {
            ids.push(self.split_uncommitted(clip, at)?);
        }
        ids.reverse();
        self.commit(if ids.len() == 1 {
            "Split clip"
        } else {
            "Split at cuts"
        });
        Ok(ids)
    }

    /// Hold the frame of `clip` at timeline time `at` for `hold`: the clip is
    /// cut there, a still of that frame goes in, and the rest of the track
    /// moves later by `hold`. One undo step. Returns the still's id.
    pub fn freeze_frame(&mut self, clip: &str, at: Flicks, hold: Flicks) -> Result<String> {
        let view = self.view();
        self.clip_map(clip)?;
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if c.generated() || c.freeze || t.kind != TrackKind::Video || at < c.start || at >= c.end()
        {
            return Err(ProjectError::CannotFreeze);
        }
        if hold <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        let track = t.id.clone();
        let c = c.clone();
        let later: Vec<(String, Flicks)> = t
            .clips
            .iter()
            .filter(|o| o.id != c.id && o.start >= at)
            .map(|o| (o.id.clone(), o.start))
            .collect();
        // The part from `at` on, which moves later with the rest.
        let right = if at > c.start {
            self.split_uncommitted(clip, at)?
        } else {
            clip.to_string()
        };
        for (id, s) in later.into_iter().chain([(right, at)]) {
            self.clip_map(&id)?
                .insert("start", (s + hold).raw())
                .map_err(corrupt)?;
        }
        let id = self.new_id("c");
        let m = self
            .doc
            .get_map("clips")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        m.insert("track", track.as_str()).map_err(corrupt)?;
        m.insert("media", c.media.as_str()).map_err(corrupt)?;
        m.insert("start", at.raw()).map_err(corrupt)?;
        m.insert(
            "source_in",
            (c.source_in + c.source_span(at - c.start)).raw(),
        )
        .map_err(corrupt)?;
        m.insert("duration", hold.raw()).map_err(corrupt)?;
        m.insert("freeze", true).map_err(corrupt)?;
        if c.reversed {
            m.insert("reversed", true).map_err(corrupt)?;
        }
        m.insert("opacity", i64::from(c.opacity)).map_err(corrupt)?;
        m.insert("blend", c.blend.as_str()).map_err(corrupt)?;
        if !c.grade.is_neutral() {
            write_grade(&m, &c.grade)?;
        }
        if !c.transform.is_identity() {
            write_transform(&m, &c.transform)?;
        }
        if !c.transform_keys.is_empty() {
            m.insert("tf_keys", encode_keys(&c.transform_keys).as_str())
                .map_err(corrupt)?;
        }
        self.commit("Freeze frame");
        Ok(id)
    }

    fn split_uncommitted(&mut self, clip: &str, at: Flicks) -> Result<String> {
        // One clip's map, not the whole view: a silence cut makes hundreds
        // of splits in one step.
        let (track, c) = self.clip_one(clip)?;
        if at <= c.start || at >= c.end() {
            return Err(ProjectError::SplitOutside);
        }
        let left = at - c.start;
        self.clip_map(clip)?
            .insert("duration", left.raw())
            .map_err(corrupt)?;
        let id = self.new_id("c");
        let m = self
            .doc
            .get_map("clips")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        m.insert("track", track.as_str()).map_err(corrupt)?;
        m.insert("media", c.media.as_str()).map_err(corrupt)?;
        m.insert("start", at.raw()).map_err(corrupt)?;
        m.insert("source_in", (c.source_in + c.source_span(left)).raw())
            .map_err(corrupt)?;
        if c.speed != SPEED_NORMAL {
            m.insert("speed", i64::from(c.speed)).map_err(corrupt)?;
        }
        if !c.keep_pitch {
            m.insert("keep_pitch", false).map_err(corrupt)?;
        }
        if c.stop_fps > 0 {
            m.insert("stop_fps", i64::from(c.stop_fps))
                .map_err(corrupt)?;
        }
        if c.flip > 0 {
            m.insert("flip", i64::from(c.flip)).map_err(corrupt)?;
        }
        if c.disabled {
            m.insert("disabled", true).map_err(corrupt)?;
        }
        if c.muted {
            m.insert("muted", true).map_err(corrupt)?;
        }
        if c.frame_blend {
            m.insert("frame_blend", true).map_err(corrupt)?;
        }
        if c.upscale {
            m.insert("upscale", true).map_err(corrupt)?;
        }
        if c.interpolate {
            m.insert("interpolate", true).map_err(corrupt)?;
        }
        if c.motion_blur > 0 {
            m.insert("mblur", i64::from(c.motion_blur))
                .map_err(corrupt)?;
        }
        if !c.voice.is_empty() {
            m.insert("voice", c.voice.as_str()).map_err(corrupt)?;
        }
        if !c.cutout.is_empty() {
            m.insert("cutout", c.cutout.as_str()).map_err(corrupt)?;
        }
        if !c.cutout_at.is_empty() {
            m.insert("cutout_at", c.cutout_at.as_str())
                .map_err(corrupt)?;
        }
        if c.face_blur > 0 {
            m.insert("face_blur", i64::from(c.face_blur))
                .map_err(corrupt)?;
        }
        if !c.face_style.is_empty() {
            m.insert("face_style", c.face_style.as_str())
                .map_err(corrupt)?;
        }
        if let Some(f) = &c.frame {
            m.insert("frame", f.encode().as_str()).map_err(corrupt)?;
        }
        if c.blur_fill {
            m.insert("blur_fill", true).map_err(corrupt)?;
        }
        if !c.follow.is_empty() {
            m.insert("follow", c.follow.as_str()).map_err(corrupt)?;
        }
        if c.freeze {
            m.insert("freeze", true).map_err(corrupt)?;
        }
        if c.silent {
            m.insert("silent", true).map_err(corrupt)?;
        }
        if c.reversed {
            m.insert("reversed", true).map_err(corrupt)?;
        }
        if !c.lut.is_empty() {
            m.insert("lut", c.lut.as_str()).map_err(corrupt)?;
            m.insert("lut_mix", i64::from(c.lut_mix)).map_err(corrupt)?;
        }
        if c.luma_key.is_some() {
            write_luma_key(&m, c.luma_key)?;
        }
        if c.key.is_some() {
            write_key(&m, c.key)?;
        }
        if c.mask.is_some() {
            write_mask(&m, c.mask)?;
        }
        if !c.mask_path.is_empty() {
            m.insert("mask_path", encode_mask_path(&c.mask_path).as_str())
                .map_err(corrupt)?;
        }
        if !c.curves.is_identity() {
            write_curves(&m, &c.curves)?;
        }
        if c.qualifier.is_some() {
            write_qualifier(&m, c.qualifier)?;
        }
        if c.effects != ClipEffects::default() {
            write_effects(&m, c.effects)?;
        }
        m.insert("duration", (c.duration - left).raw())
            .map_err(corrupt)?;
        m.insert("opacity", i64::from(c.opacity)).map_err(corrupt)?;
        m.insert("blend", c.blend.as_str()).map_err(corrupt)?;
        m.insert("volume", i64::from(c.volume_mb))
            .map_err(corrupt)?;
        if c.pan != 0 {
            m.insert("pan", i64::from(c.pan)).map_err(corrupt)?;
        }
        if c.sound_fx != TrackFx::default() {
            m.insert("sound_fx", encode_sound_fx(&c.sound_fx).as_str())
                .map_err(corrupt)?;
        }
        if !c.label.is_empty() {
            m.insert("label", c.label.as_str()).map_err(corrupt)?;
        }
        if !c.name.is_empty() {
            m.insert("name", c.name.as_str()).map_err(corrupt)?;
        }
        // The fade-in stays on the left part, the fade-out moves to the right.
        m.insert("fade_out", c.fade_out.raw()).map_err(corrupt)?;
        if !c.grade.is_neutral() {
            write_grade(&m, &c.grade)?;
        }
        if !c.transform.is_identity() {
            write_transform(&m, &c.transform)?;
        }
        // Keys are in media time, so both halves keep the same motion.
        if !c.transform_keys.is_empty() {
            m.insert("tf_keys", encode_keys(&c.transform_keys).as_str())
                .map_err(corrupt)?;
        }
        for level in Level::ALL {
            let keys = level_keys(&c, level);
            if !keys.is_empty() {
                m.insert(level.field(), encode_level_keys(keys).as_str())
                    .map_err(corrupt)?;
            }
        }
        if let Some(title) = &c.title {
            write_title(&m, title)?;
            m.insert("source_in", 0i64).map_err(corrupt)?;
        }
        if c.adjustment {
            m.insert("adjust", true).map_err(corrupt)?;
            m.insert("source_in", 0i64).map_err(corrupt)?;
        }
        self.clip_map(clip)?
            .insert("fade_out", 0i64)
            .map_err(corrupt)?;
        Ok(id)
    }

    /// Remove a clip and leave a gap.
    pub fn delete_clip(&mut self, clip: &str) -> Result<()> {
        self.clip_map(clip)?;
        self.doc.get_map("clips").delete(clip).map_err(corrupt)?;
        self.commit("Delete clip");
        Ok(())
    }

    /// Remove a clip and pull every later clip on its track left to close
    /// the gap.
    pub fn ripple_delete(&mut self, clip: &str) -> Result<()> {
        let view = self.view();
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        self.clip_map(clip)?;
        let shift = c.duration;
        let later: Vec<(String, Flicks)> = t
            .clips
            .iter()
            .filter(|o| o.start >= c.end())
            .map(|o| (o.id.clone(), o.start))
            .collect();
        self.doc.get_map("clips").delete(clip).map_err(corrupt)?;
        for (id, s) in &later {
            self.clip_map(id)?
                .insert("start", (*s - shift).raw())
                .map_err(corrupt)?;
        }
        let shifts: Vec<(String, Flicks)> = later
            .into_iter()
            .map(|(id, _)| (id, Flicks::ZERO - shift))
            .collect();
        self.follow_links(&view, &shifts, &std::collections::HashSet::from([clip]))?;
        self.commit("Ripple delete");
        Ok(())
    }

    /// Cut stretches out of a clip and close each gap (pauses in speech,
    /// fluff): `ranges` are timeline times; parts outside the clip are
    /// ignored. Later clips on the track move left by the total removed.
    /// One undo step. Returns how much was removed.
    pub fn cut_ranges(&mut self, clip: &str, ranges: &[(Flicks, Flicks)]) -> Result<Flicks> {
        let view = self.view();
        let (_, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        self.clip_map(clip)?;
        let (start, end) = (c.start, c.end());
        // Clamp, drop empties, sort and merge overlaps.
        let mut cuts: Vec<(Flicks, Flicks)> = ranges
            .iter()
            .map(|&(a, b)| (a.max(start), b.min(end)))
            .filter(|(a, b)| a < b)
            .collect();
        cuts.sort();
        let mut merged: Vec<(Flicks, Flicks)> = Vec::with_capacity(cuts.len());
        for (a, b) in cuts {
            match merged.last_mut() {
                Some(last) if a <= last.1 => last.1 = last.1.max(b),
                _ => merged.push((a, b)),
            }
        }
        if merged.is_empty()
            || merged.iter().fold(Flicks::ZERO, |n, (a, b)| n + (*b - *a)) >= c.duration
        {
            return Err(ProjectError::SplitOutside);
        }
        // The clip's linked sound (or picture) covering exactly the same
        // stretch in sync with it is cut the same way, so the two stay in
        // sync and every later pair moves together.
        let mut members: Vec<String> = vec![clip.to_string()];
        let mut tracks: Vec<&TrackView> = vec![
            view.clip(clip)
                .map(|(t, _)| t)
                .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?,
        ];
        for (t, o) in Self::exact_partners(&view, c) {
            members.push(o.id.clone());
            tracks.push(t);
        }
        // Clips after the cut ones on their tracks, which move left with the cuts.
        let mut moving: Vec<(String, Flicks)> = tracks
            .iter()
            .flat_map(|t| t.clips.iter().filter(|o| o.start >= end))
            .map(|o| (o.id.clone(), o.start))
            .collect();
        let later = moving.clone();
        // Latest first, so the original id always holds the earliest piece
        // and earlier cut points do not move. Each cut is a split or two and
        // a delete; every piece moves once at the end, not once per cut, so
        // hundreds of pauses stay one quick step.
        let mut pieces: Vec<Vec<String>> = Vec::with_capacity(members.len());
        for m in &members {
            let mut mine = Vec::new();
            let mut piece_end = end;
            for &(a, b) in merged.iter().rev() {
                if b < piece_end {
                    let right = self.split_uncommitted(m, b)?;
                    moving.push((right.clone(), b));
                    mine.push(right);
                }
                let doomed = if a > start {
                    self.split_uncommitted(m, a)?
                } else {
                    m.clone()
                };
                self.doc.get_map("clips").delete(&doomed).map_err(corrupt)?;
                piece_end = a;
            }
            pieces.push(mine);
        }
        // Matching pieces of linked clips are linked to each other.
        if members.len() > 1 {
            for k in 0..pieces[0].len() {
                let fresh = self.new_id("lk");
                for mine in &pieces {
                    self.clip_map(&mine[k])?
                        .insert("link", fresh.as_str())
                        .map_err(corrupt)?;
                }
            }
        }
        let shift_of = |s: Flicks| {
            merged
                .iter()
                .filter(|(_, b)| *b <= s)
                .fold(Flicks::ZERO, |n, (a, b)| n + (*b - *a))
        };
        for (id, s) in moving {
            let shift = shift_of(s);
            if shift > Flicks::ZERO {
                self.clip_map(&id)?
                    .insert("start", (s - shift).raw())
                    .map_err(corrupt)?;
            }
        }
        let shifts: Vec<(String, Flicks)> = later
            .into_iter()
            .map(|(id, s)| (id, Flicks::ZERO - shift_of(s)))
            .filter(|(_, d)| *d != Flicks::ZERO)
            .collect();
        self.follow_links(&view, &shifts, &std::collections::HashSet::new())?;
        let removed = merged.iter().fold(Flicks::ZERO, |n, (a, b)| n + (*b - *a));
        self.commit("Remove pauses");
        Ok(removed)
    }

    // ---- history -----------------------------------------------------------

    /// Undo the last edit. Returns its label, or `None` if there is nothing
    /// to undo.
    pub fn undo(&mut self) -> Result<Option<String>> {
        if !self.undo.can_undo() {
            return Ok(None);
        }
        self.undo.undo().map_err(corrupt)?;
        let label = self.undo_labels.pop();
        if let Some(l) = &label {
            self.redo_labels.push(l.clone());
        }
        Ok(label)
    }

    /// Redo the last undone edit.
    pub fn redo(&mut self) -> Result<Option<String>> {
        if !self.undo.can_redo() || self.redo_labels.is_empty() {
            return Ok(None);
        }
        self.undo.redo().map_err(corrupt)?;
        let label = self.redo_labels.pop();
        if let Some(l) = &label {
            self.undo_labels.push(l.clone());
        }
        Ok(label)
    }

    /// Labels of the steps that can be undone, oldest first (History panel).
    pub fn history(&self) -> &[String] {
        &self.undo_labels
    }

    /// Labels of the steps that can be redone, the next one last.
    pub fn redo_history(&self) -> &[String] {
        &self.redo_labels
    }

    // ---- files -------------------------------------------------------------

    /// Serialise the whole project.
    pub fn to_bytes(&self) -> Result<Vec<u8>> {
        // Only the current state, not every edit that led to it: nothing
        // reads the history from a file (undo starts afresh on open), and
        // a long session's history would make every autosave bigger.
        let snapshot = self
            .doc
            .export(ExportMode::shallow_snapshot_owned(
                self.doc.oplog_frontiers(),
            ))
            .map_err(corrupt)?;
        let mut out = Vec::with_capacity(snapshot.len() + 12);
        out.extend_from_slice(MAGIC);
        out.extend_from_slice(&SCHEMA_VERSION.to_le_bytes());
        out.extend_from_slice(&snapshot);
        Ok(out)
    }

    /// Open a saved project. Undo history starts empty.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self> {
        if bytes.len() < 12 || &bytes[..4] != MAGIC {
            return Err(ProjectError::NotAProject);
        }
        let mut v = [0u8; 8];
        v.copy_from_slice(&bytes[4..12]);
        let schema = i64::from_le_bytes(v);
        if schema > SCHEMA_VERSION {
            return Err(ProjectError::NewerSchema(schema));
        }
        let doc = LoroDoc::from_snapshot(&bytes[12..]).map_err(corrupt)?;
        // Schema 1 is the first; later versions migrate here, forward only.
        Ok(Self::wrap(doc))
    }

    // ---- reading -----------------------------------------------------------

    /// A clip's map, for changing it: refused when its track is locked.
    fn clip_map(&self, clip: &str) -> Result<LoroMap> {
        let m = self.clip_map_any(clip)?;
        if let Some(LoroValue::String(track)) = m.get("track").and_then(|v| v.into_value().ok())
            && self.track_locked(&track)
        {
            return Err(ProjectError::TrackLocked(track.to_string()));
        }
        Ok(m)
    }

    /// One clip as the view would show it, with its track id, read from
    /// that clip's map alone.
    fn clip_one(&self, clip: &str) -> Result<(String, ClipView)> {
        let m = as_map(&self.clip_map_any(clip)?.get_deep_value());
        Ok((get_str(&m, "track"), read_clip(clip.to_string(), &m)))
    }

    /// A clip's map, locked track or not (for reading it).
    fn clip_map_any(&self, clip: &str) -> Result<LoroMap> {
        match self.doc.get_map("clips").get(clip) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => Ok(m),
            _ => Err(ProjectError::UnknownClip(clip.to_string())),
        }
    }

    fn track_locked(&self, track: &str) -> bool {
        match self.doc.get_map("track_info").get(track) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => {
                matches!(
                    m.get("locked").and_then(|v| v.into_value().ok()),
                    Some(LoroValue::Bool(true))
                )
            }
            _ => false,
        }
    }

    /// Change the project's name, frame size and frame rate (one undo step).
    /// The sample rate stays as it was. Clips keep their times: positions
    /// are in flicks, not frames.
    pub fn set_settings(&mut self, settings: &ProjectSettings) -> Result<()> {
        let name = settings.name.trim();
        let size_ok = |v: u32| (16..=8192).contains(&v) && v % 2 == 0;
        let fps_ok = settings.fps_den >= 1
            && settings.fps_den <= 1001
            && settings.fps_num >= settings.fps_den
            && u64::from(settings.fps_num) <= 240 * u64::from(settings.fps_den);
        if name.is_empty()
            || name.chars().count() > 120
            || !size_ok(settings.width)
            || !size_ok(settings.height)
            || !fps_ok
        {
            return Err(ProjectError::InvalidSettings);
        }
        let meta = self.doc.get_map("meta");
        meta.insert("name", name).map_err(corrupt)?;
        meta.insert("fps_num", i64::from(settings.fps_num))
            .map_err(corrupt)?;
        meta.insert("fps_den", i64::from(settings.fps_den))
            .map_err(corrupt)?;
        meta.insert("width", i64::from(settings.width))
            .map_err(corrupt)?;
        meta.insert("height", i64::from(settings.height))
            .map_err(corrupt)?;
        self.commit("Project settings");
        Ok(())
    }

    /// A plain snapshot of the project for the UI and renderer.
    pub fn view(&self) -> ProjectView {
        let meta = as_map(&self.doc.get_map("meta").get_deep_value());
        let settings = ProjectSettings {
            name: get_str(&meta, "name"),
            fps_num: get_i64(&meta, "fps_num") as u32,
            fps_den: get_i64(&meta, "fps_den") as u32,
            width: get_i64(&meta, "width") as u32,
            height: get_i64(&meta, "height") as u32,
            sample_rate: get_i64(&meta, "sample_rate") as u32,
        };

        let mut media_meta: Vec<(String, MediaMeta)> = Vec::new();
        let mut media: Vec<(String, MediaInfo)> =
            as_map(&self.doc.get_map("media").get_deep_value())
                .into_iter()
                .map(|(id, v)| {
                    let m = as_map(&v);
                    let meta = MediaMeta {
                        rating: get_i64(&m, "rating").clamp(0, 5) as u8,
                        tags: get_str(&m, "tags")
                            .split('\n')
                            .filter(|t| !t.is_empty())
                            .map(str::to_string)
                            .collect(),
                        note: get_str(&m, "note"),
                    };
                    if meta != MediaMeta::default() {
                        media_meta.push((id.clone(), meta));
                    }
                    let info = MediaInfo {
                        name: get_str(&m, "name"),
                        fingerprint: get_str(&m, "fingerprint"),
                        duration: Flicks(get_i64(&m, "duration")),
                        has_video: get_bool(&m, "has_video"),
                        has_audio: get_bool(&m, "has_audio"),
                        still: get_bool(&m, "still"),
                    };
                    (id, info)
                })
                .collect();
        media.sort_by(|a, b| a.0.cmp(&b.0));

        let info = as_map(&self.doc.get_map("track_info").get_deep_value());
        let mut by_track: HashMap<String, Vec<ClipView>> = HashMap::new();
        for (id, v) in as_map(&self.doc.get_map("clips").get_deep_value()) {
            let c = as_map(&v);
            by_track
                .entry(get_str(&c, "track"))
                .or_default()
                .push(read_clip(id, &c));
        }

        let order = match self.doc.get_movable_list("tracks").get_deep_value() {
            LoroValue::List(l) => l
                .iter()
                .filter_map(|v| v.as_string().map(|s| s.to_string()))
                .collect(),
            _ => Vec::new(),
        };
        let mut build = |id: String| -> Option<TrackView> {
            let t = as_map(info.get(&id)?);
            let mut clips = by_track.remove(&id).unwrap_or_default();
            clips.sort_by(|a, b| a.start.cmp(&b.start).then_with(|| a.id.cmp(&b.id)));
            Some(TrackView {
                kind: TrackKind::parse(&get_str(&t, "kind"))?,
                name: get_str(&t, "name"),
                clips,
                flags: TrackFlags {
                    muted: matches!(t.get("muted"), Some(LoroValue::Bool(true))),
                    solo: matches!(t.get("solo"), Some(LoroValue::Bool(true))),
                    hidden: matches!(t.get("hidden"), Some(LoroValue::Bool(true))),
                    locked: matches!(t.get("locked"), Some(LoroValue::Bool(true))),
                },
                volume_mb: get_i64(&t, "volume")
                    .clamp(i64::from(VOLUME_MIN_MB), i64::from(VOLUME_MAX_MB))
                    as i32,
                pan: get_i64(&t, "pan").clamp(i64::from(PAN_MIN), i64::from(PAN_MAX)) as i16,
                fx: read_fx(&t),
                routing: TrackRouting {
                    out: get_str(&t, "out_bus"),
                    send: get_str(&t, "send_bus"),
                    send_mb: get_i64(&t, "send_mb")
                        .clamp(i64::from(VOLUME_MIN_MB), i64::from(VOLUME_MAX_MB))
                        as i32,
                },
                id,
            })
        };
        let tracks: Vec<TrackView> = order.into_iter().filter_map(&mut build).collect();
        let sequences = self.sequence_views(&mut build);

        let mut markers: Vec<MarkerView> = as_map(&self.doc.get_map("markers").get_deep_value())
            .into_iter()
            .map(|(id, v)| {
                let m = as_map(&v);
                let colour = get_str(&m, "colour");
                MarkerView {
                    id,
                    at: Flicks(get_i64(&m, "at").max(0)),
                    name: get_str(&m, "name"),
                    colour: (!colour.is_empty()).then_some(colour),
                    note: get_str(&m, "note"),
                    done: get_bool(&m, "done"),
                    length: Flicks(get_i64(&m, "length").max(0)),
                }
            })
            .collect();
        markers.sort_by(|a, b| a.at.cmp(&b.at).then_with(|| a.id.cmp(&b.id)));

        let mut luts: Vec<LutInfo> = Vec::new();
        let lut_map = self.doc.get_map("luts");
        for id in lut_map.keys() {
            let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) = lut_map.get(&id)
            else {
                continue;
            };
            let name = match m.get("name") {
                Some(loro::ValueOrContainer::Value(LoroValue::String(s))) => s.to_string(),
                _ => String::new(),
            };
            let size = match m.get("size") {
                Some(loro::ValueOrContainer::Value(LoroValue::I64(v))) => {
                    u16::try_from(v).unwrap_or(0)
                }
                _ => 0,
            };
            if LUT_SIZES.contains(&size) {
                luts.push(LutInfo {
                    id: id.to_string(),
                    name,
                    size,
                });
            }
        }
        luts.sort_by(|a, b| a.id.cmp(&b.id));
        media_meta.sort_by(|a, b| a.0.cmp(&b.0));
        let mut bins: Vec<SmartBin> = as_map(&self.doc.get_map("bins").get_deep_value())
            .into_iter()
            .map(|(id, v)| {
                let m = as_map(&v);
                SmartBin {
                    id,
                    name: get_str(&m, "name"),
                    query: get_str(&m, "query"),
                }
            })
            .collect();
        bins.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.id.cmp(&b.id)));

        let bus_info = as_map(&self.doc.get_map("mix_buses").get_deep_value());
        let mix_buses: Vec<MixBus> =
            match self.doc.get_movable_list("mix_bus_order").get_deep_value() {
                LoroValue::List(l) => l
                    .iter()
                    .filter_map(|v| match v {
                        LoroValue::String(s) => Some(s.to_string()),
                        _ => None,
                    })
                    .filter_map(|id| {
                        let m = as_map(bus_info.get(&id)?);
                        Some(MixBus {
                            name: get_str(&m, "name"),
                            volume_mb: get_i64(&m, "volume")
                                .clamp(i64::from(VOLUME_MIN_MB), i64::from(VOLUME_MAX_MB))
                                as i32,
                            muted: matches!(m.get("muted"), Some(LoroValue::Bool(true))),
                            fx: read_fx(&m),
                            id,
                        })
                    })
                    .collect(),
                _ => Vec::new(),
            };
        // Routing to a bus that is gone reads as the master.
        let tracks: Vec<TrackView> = tracks
            .into_iter()
            .map(|mut t: TrackView| {
                let known = |b: &str| b.is_empty() || mix_buses.iter().any(|x| x.id == b);
                if !known(&t.routing.out) {
                    t.routing.out.clear();
                }
                if !known(&t.routing.send) || t.routing.send == t.routing.out {
                    t.routing.send.clear();
                }
                t
            })
            .collect();

        let favourites = self.favourite_views(&media);
        ProjectView {
            favourites,
            sequences,
            mix_buses,
            media_meta,
            bins,
            settings,
            media,
            tracks,
            markers,
            luts,
            beats: get_str(&meta, "beats")
                .split(',')
                .filter_map(|s| s.parse::<i64>().ok())
                .map(Flicks)
                .collect(),
        }
    }
}

// ---- checks ----------------------------------------------------------------

fn check_fx(fx: &TrackFx) -> Result<()> {
    let ok = |v: i32| (-EQ_RANGE_MB..=EQ_RANGE_MB).contains(&v);
    if !ok(fx.eq_low) || !ok(fx.eq_mid) || !ok(fx.eq_high) {
        return Err(ProjectError::InvalidEq);
    }
    Ok(())
}

fn write_fx(t: &LoroMap, fx: &TrackFx) -> Result<()> {
    t.insert("eq_low", i64::from(fx.eq_low)).map_err(corrupt)?;
    t.insert("eq_mid", i64::from(fx.eq_mid)).map_err(corrupt)?;
    t.insert("eq_high", i64::from(fx.eq_high))
        .map_err(corrupt)?;
    t.insert("comp", fx.compressor).map_err(corrupt)?;
    t.insert("clean", fx.clean).map_err(corrupt)?;
    t.insert("deess", fx.de_ess).map_err(corrupt)?;
    t.insert("reverb", fx.reverb).map_err(corrupt)?;
    t.insert("limit", fx.limiter).map_err(corrupt)?;
    Ok(())
}

/// A clip's sound processing as text: `low,mid,high,switches` where the
/// switches are bits (1 compressor, 2 clean, 4 de-ess, 8 reverb, 16 limiter).
fn encode_sound_fx(fx: &TrackFx) -> String {
    let bits = [fx.compressor, fx.clean, fx.de_ess, fx.reverb, fx.limiter]
        .iter()
        .enumerate()
        .fold(0u8, |b, (i, on)| if *on { b | (1 << i) } else { b });
    format!("{},{},{},{bits}", fx.eq_low, fx.eq_mid, fx.eq_high)
}

/// Sound processing from text; anything malformed or out of range is flat.
fn read_sound_fx(text: &str) -> TrackFx {
    let parts: Vec<&str> = text.split(',').collect();
    let [low, mid, high, bits] = parts.as_slice() else {
        return TrackFx::default();
    };
    let band = |s: &str| {
        s.trim()
            .parse::<i32>()
            .ok()
            .filter(|v| (-EQ_RANGE_MB..=EQ_RANGE_MB).contains(v))
    };
    let (Some(eq_low), Some(eq_mid), Some(eq_high), Ok(bits)) =
        (band(low), band(mid), band(high), bits.trim().parse::<u8>())
    else {
        return TrackFx::default();
    };
    TrackFx {
        eq_low,
        eq_mid,
        eq_high,
        compressor: bits & 1 != 0,
        clean: bits & 2 != 0,
        de_ess: bits & 4 != 0,
        reverb: bits & 8 != 0,
        limiter: bits & 16 != 0,
    }
}

fn read_fx(t: &HashMap<String, LoroValue>) -> TrackFx {
    TrackFx {
        eq_low: eq_band(t, "eq_low"),
        eq_mid: eq_band(t, "eq_mid"),
        eq_high: eq_band(t, "eq_high"),
        compressor: matches!(t.get("comp"), Some(LoroValue::Bool(true))),
        clean: matches!(t.get("clean"), Some(LoroValue::Bool(true))),
        de_ess: matches!(t.get("deess"), Some(LoroValue::Bool(true))),
        reverb: matches!(t.get("reverb"), Some(LoroValue::Bool(true))),
        limiter: matches!(t.get("limit"), Some(LoroValue::Bool(true))),
    }
}

/// A smart bin's name and search, trimmed and checked.
fn bin_ok<'a>(name: &'a str, query: &'a str) -> Result<(&'a str, &'a str)> {
    let (name, query) = (name.trim(), query.trim());
    if name.is_empty()
        || query.is_empty()
        || name.chars().count() > BIN_NAME_CHARS_MAX
        || query.chars().count() > BIN_QUERY_CHARS_MAX
    {
        return Err(ProjectError::InvalidBin);
    }
    Ok((name, query))
}

fn check_kind(kind: TrackKind, info: &MediaInfo) -> Result<()> {
    match kind {
        TrackKind::Video if !info.has_video => {
            Err(ProjectError::WrongTrackKind("audio-only", "video"))
        }
        TrackKind::Audio if !info.has_audio => Err(ProjectError::WrongTrackKind("silent", "audio")),
        _ => Ok(()),
    }
}

/// Like check_range for an existing clip of `duration` on the timeline. A
/// freeze frame (or still) only needs its one source frame to exist, so it
/// can be made any length.
fn check_clip_range(
    info: &MediaInfo,
    c: &ClipView,
    source_in: Flicks,
    duration: Flicks,
) -> Result<()> {
    if c.freeze {
        if duration <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        if source_in < Flicks::ZERO || source_in >= info.duration {
            return Err(ProjectError::OutsideSource);
        }
        return Ok(());
    }
    check_range(info, source_in, c.source_span(duration))
}

fn check_range(info: &MediaInfo, source_in: Flicks, duration: Flicks) -> Result<()> {
    if duration <= Flicks::ZERO {
        return Err(ProjectError::EmptyClip);
    }
    if source_in < Flicks::ZERO || source_in + duration > info.duration {
        return Err(ProjectError::OutsideSource);
    }
    Ok(())
}

/// The span [start, start + duration) must not touch another clip's span.
fn check_free(
    track: &TrackView,
    ignore: Option<&str>,
    start: Flicks,
    duration: Flicks,
) -> Result<()> {
    if track.flags.locked {
        return Err(ProjectError::TrackLocked(track.id.clone()));
    }
    if start < Flicks::ZERO {
        return Err(ProjectError::NegativeStart);
    }
    let end = start + duration;
    for c in &track.clips {
        if Some(c.id.as_str()) == ignore {
            continue;
        }
        if start < c.end() && c.start < end {
            return Err(ProjectError::Overlap(c.id.clone()));
        }
    }
    Ok(())
}

fn eq_band(t: &HashMap<String, LoroValue>, key: &str) -> i32 {
    get_i64(t, key).clamp(i64::from(-EQ_RANGE_MB), i64::from(EQ_RANGE_MB)) as i32
}

fn is_hex(c: &str) -> bool {
    c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|ch| ch.is_ascii_hexdigit())
}

fn title_ok(style: &TitleStyle) -> bool {
    is_hex(&style.color)
        && (style.color2.is_empty() || is_hex(&style.color2))
        && is_hex(&style.outline_color)
        && style.shadow <= 100
        && style.glow <= 100
        && TitleStyle::SHAPES.contains(&style.shape.as_str())
        && style.shape_w <= 1000
        && style.shape_h <= 1000
        && (style.shape_fill.is_empty() || is_hex(&style.shape_fill))
        && style.shape_stroke <= 40
        && is_hex(&style.shape_stroke_color)
        && style.radius <= 100
        && TitleStyle::PARTICLES.contains(&style.particles.as_str())
        && (1..=500).contains(&style.particle_count)
        && (style.particle_color.is_empty() || is_hex(&style.particle_color))
        && TitleStyle::VISUALS.contains(&style.visual.as_str())
        && (style.visual_color.is_empty() || is_hex(&style.visual_color))
        && TitleStyle::PATHS.contains(&style.path.as_str())
        && (-100..=100).contains(&style.bend)
        && words_ok(&style.words)
        && TitleStyle::FONTS.contains(&style.font.as_str())
        && TitleStyle::ALIGNS.contains(&style.align.as_str())
        && (300..=900).contains(&style.weight)
        && style.weight % 100 == 0
        && style.outline <= 40
        && TitleStyle::ANIMATIONS.contains(&style.animation.as_str())
        && (8..=400).contains(&style.size)
        && style.x <= 1000
        && style.y <= 1000
}

fn write_title(m: &LoroMap, t: &TitleStyle) -> Result<()> {
    m.insert("title_text", t.text.as_str()).map_err(corrupt)?;
    m.insert("title_size", i64::from(t.size)).map_err(corrupt)?;
    m.insert("title_color", t.color.as_str()).map_err(corrupt)?;
    m.insert("title_x", i64::from(t.x)).map_err(corrupt)?;
    m.insert("title_y", i64::from(t.y)).map_err(corrupt)?;
    m.insert("title_backdrop", t.backdrop).map_err(corrupt)?;
    m.insert("title_font", t.font.as_str()).map_err(corrupt)?;
    m.insert("title_weight", i64::from(t.weight))
        .map_err(corrupt)?;
    m.insert("title_align", t.align.as_str()).map_err(corrupt)?;
    m.insert("title_outline", i64::from(t.outline))
        .map_err(corrupt)?;
    m.insert("title_anim", t.animation.as_str())
        .map_err(corrupt)?;
    m.insert("title_color2", t.color2.as_str())
        .map_err(corrupt)?;
    m.insert("title_outline_color", t.outline_color.as_str())
        .map_err(corrupt)?;
    m.insert("title_shadow", i64::from(t.shadow))
        .map_err(corrupt)?;
    if t.glow > 0 {
        m.insert("title_glow", i64::from(t.glow)).map_err(corrupt)?;
    } else {
        m.delete("title_glow").map_err(corrupt)?;
    }
    m.insert("shape", t.shape.as_str()).map_err(corrupt)?;
    m.insert("shape_w", i64::from(t.shape_w)).map_err(corrupt)?;
    m.insert("shape_h", i64::from(t.shape_h)).map_err(corrupt)?;
    m.insert("shape_fill", t.shape_fill.as_str())
        .map_err(corrupt)?;
    m.insert("shape_stroke", i64::from(t.shape_stroke))
        .map_err(corrupt)?;
    m.insert("shape_stroke_color", t.shape_stroke_color.as_str())
        .map_err(corrupt)?;
    m.insert("shape_radius", i64::from(t.radius))
        .map_err(corrupt)?;
    m.insert("particles", t.particles.as_str())
        .map_err(corrupt)?;
    m.insert("particle_count", i64::from(t.particle_count))
        .map_err(corrupt)?;
    m.insert("particle_color", t.particle_color.as_str())
        .map_err(corrupt)?;
    m.insert("visual", t.visual.as_str()).map_err(corrupt)?;
    m.insert("visual_color", t.visual_color.as_str())
        .map_err(corrupt)?;
    m.insert("title_path", t.path.as_str()).map_err(corrupt)?;
    m.insert("title_bend", i64::from(t.bend)).map_err(corrupt)?;
    m.insert("title_words", words_to_str(&t.words).as_str())
        .map_err(corrupt)?;
    Ok(())
}

/// Word times as "start-end,start-end" milliseconds.
fn words_to_str(words: &[(u32, u32)]) -> String {
    words
        .iter()
        .map(|(s, e)| format!("{s}-{e}"))
        .collect::<Vec<_>>()
        .join(",")
}

/// Read word times back; anything malformed reads as none (paced by length).
fn words_from_str(s: &str) -> Vec<(u32, u32)> {
    if s.is_empty() {
        return Vec::new();
    }
    let parsed: Option<Vec<(u32, u32)>> = s
        .split(',')
        .map(|p| {
            let (a, b) = p.split_once('-')?;
            Some((a.parse().ok()?, b.parse().ok()?))
        })
        .collect();
    match parsed {
        Some(w) if words_ok(&w) => w,
        _ => Vec::new(),
    }
}

/// At most TITLE_WORDS_MAX words, each ending after it starts, in order.
fn words_ok(words: &[(u32, u32)]) -> bool {
    words.len() <= TITLE_WORDS_MAX
        && words.iter().all(|(s, e)| s <= e)
        && words.windows(2).all(|w| w[0].0 <= w[1].0)
}

/// A caption: start, duration, text and its words' (start, end) ms.
pub type Cue = (Flicks, Flicks, String, Vec<(u32, u32)>);

/// Background removal choices: none, people (portrait matting), any main
/// subject, or one object the user picked by clicking it.
pub const CUTOUT_KINDS: [&str; 4] = ["", "people", "subject", "object"];

/// The picked point of an "object" cutout: x and y in thousandths, media flicks.
pub fn parse_cutout_at(s: &str) -> Option<(u16, u16, i64)> {
    let mut it = s.split(',');
    let x: u16 = it.next()?.parse().ok()?;
    let y: u16 = it.next()?.parse().ok()?;
    let at: i64 = it.next()?.parse().ok()?;
    (it.next().is_none() && x <= 1000 && y <= 1000 && at >= 0).then_some((x, y, at))
}

/// The most timed words one title can carry.
pub const TITLE_WORDS_MAX: usize = 1000;

fn write_grade(m: &LoroMap, g: &Grade) -> Result<()> {
    for (v, (key, _, _)) in g.values().into_iter().zip(Grade::FIELDS) {
        m.insert(key, i64::from(v)).map_err(corrupt)?;
    }
    Ok(())
}

/// Colour correction; a missing or out-of-range value reads as neutral or
/// the nearest allowed value.
fn read_grade(c: &HashMap<String, LoroValue>) -> Grade {
    let neutral = Grade::default().values();
    let mut v = neutral;
    for (i, (key, lo, hi)) in Grade::FIELDS.into_iter().enumerate() {
        if let Some(LoroValue::I64(x)) = c.get(key) {
            v[i] = (*x).clamp(i64::from(lo), i64::from(hi)) as i32;
        }
    }
    Grade::from_values(v)
}

/// Most keyframes on one clip.
const MAX_KEYS: usize = 512;

/// Keys as text: `at:x,y,scale,rotation,cl,cr,ct,cb` joined by `;`.
fn encode_keys(keys: &[TransformKey]) -> String {
    keys.iter()
        .map(|k| {
            let v = k.transform.values().map(|n| n.to_string()).join(",");
            format!("{}:{v}{}", k.at.raw(), ease_suffix(k.ease))
        })
        .collect::<Vec<_>>()
        .join(";")
}

/// Keys from text; a malformed or out-of-range key is dropped.
fn read_keys(c: &HashMap<String, LoroValue>) -> Vec<TransformKey> {
    let mut keys: Vec<TransformKey> = get_str(c, "tf_keys")
        .split(';')
        .filter_map(|part| {
            let (at, vals) = part.split_once(':')?;
            let (vals, ease) = split_ease(vals)?;
            let at = Flicks(at.trim().parse::<i64>().ok()?);
            let nums: Vec<i32> = vals
                .split(',')
                .map(|n| n.trim().parse::<i32>())
                .collect::<std::result::Result<_, _>>()
                .ok()?;
            let arr: [i32; 8] = nums.try_into().ok()?;
            let transform = Transform::from_values(arr);
            (at >= Flicks::ZERO && transform.is_valid()).then_some(TransformKey {
                at,
                transform,
                ease,
            })
        })
        .collect();
    keys.sort_by_key(|k| k.at);
    keys.dedup_by_key(|k| k.at);
    keys.truncate(MAX_KEYS);
    keys
}

/// Mask path as text: `at:x,y` joined by `;`.
fn encode_mask_path(keys: &[MaskKey]) -> String {
    keys.iter()
        .map(|k| format!("{}:{},{}", k.at.raw(), k.x, k.y))
        .collect::<Vec<_>>()
        .join(";")
}

/// Mask path from text; a malformed or out-of-range key is dropped.
fn read_mask_path(c: &HashMap<String, LoroValue>) -> Vec<MaskKey> {
    let mut keys: Vec<MaskKey> = get_str(c, "mask_path")
        .split(';')
        .filter_map(|part| {
            let (at, xy) = part.split_once(':')?;
            let (x, y) = xy.split_once(',')?;
            let k = MaskKey {
                at: Flicks(at.trim().parse::<i64>().ok()?),
                x: x.trim().parse::<u16>().ok()?,
                y: y.trim().parse::<u16>().ok()?,
            };
            (k.at >= Flicks::ZERO && k.x <= 1000 && k.y <= 1000).then_some(k)
        })
        .collect();
    keys.sort_by_key(|k| k.at);
    keys.dedup_by_key(|k| k.at);
    keys.truncate(MAX_KEYS);
    keys
}

/// Set the easing of the key at `at` (or of every key). False when nothing
/// changes; an error when there is no such key.
fn ease_keys<K>(
    keys: &mut [K],
    at: Option<Flicks>,
    ease: Ease,
    part: impl Fn(&mut K) -> (Flicks, &mut Ease),
) -> Result<bool> {
    let mut found = false;
    let mut changed = false;
    for k in keys.iter_mut() {
        let (when, e) = part(k);
        if at.is_none_or(|a| a == when) {
            found = true;
            changed |= *e != ease;
            *e = ease;
        }
    }
    if !found {
        return Err(ProjectError::NoKey);
    }
    Ok(changed)
}

/// `~name` after a key's values when it eases other than in a straight line.
fn ease_suffix(ease: Ease) -> String {
    if ease == Ease::Linear {
        String::new()
    } else {
        format!("~{}", ease.name())
    }
}

/// A key's values and its easing; an unknown easing drops the key.
fn split_ease(text: &str) -> Option<(&str, Ease)> {
    match text.split_once('~') {
        Some((vals, name)) => Some((vals, Ease::parse(name.trim())?)),
        None => Some((text, Ease::Linear)),
    }
}

/// After keys are flipped in time and put back in order, each pair's easing
/// moves to its new earlier key and runs the other way round.
fn reverse_eases<K>(keys: &mut [K], ease: impl Fn(&mut K) -> &mut Ease) {
    let old: Vec<Ease> = keys.iter_mut().map(|k| *ease(k)).collect();
    let n = old.len();
    for (i, k) in keys.iter_mut().enumerate() {
        // Key i was key n-1-i; the pair it now starts was led by key n-2-i.
        *ease(k) = if i + 1 < n {
            old[i + 1].mirrored()
        } else {
            Ease::Linear
        };
    }
}

fn level_keys(c: &ClipView, level: Level) -> &[LevelKey] {
    match level {
        Level::Opacity => &c.opacity_keys,
        Level::Volume => &c.volume_keys,
        Level::Blur => &c.effect_keys.blur,
        Level::Sharpen => &c.effect_keys.sharpen,
        Level::Vignette => &c.effect_keys.vignette,
        Level::Glow => &c.effect_keys.glow,
        Level::Grain => &c.effect_keys.grain,
        Level::Pan => &c.pan_keys,
    }
}

/// Level keys as text: `at:value` joined by `;`.
fn encode_level_keys(keys: &[LevelKey]) -> String {
    keys.iter()
        .map(|k| format!("{}:{}{}", k.at.raw(), k.value, ease_suffix(k.ease)))
        .collect::<Vec<_>>()
        .join(";")
}

/// Level keys from text; a malformed or out-of-range key is dropped.
fn read_level_keys(c: &HashMap<String, LoroValue>, level: Level) -> Vec<LevelKey> {
    let mut keys: Vec<LevelKey> = get_str(c, level.field())
        .split(';')
        .filter_map(|part| {
            let (at, v) = part.split_once(':')?;
            let (v, ease) = split_ease(v)?;
            let at = Flicks(at.trim().parse::<i64>().ok()?);
            let value = v.trim().parse::<i32>().ok()?;
            (at >= Flicks::ZERO && level.is_valid(value)).then_some(LevelKey { at, value, ease })
        })
        .collect();
    keys.sort_by_key(|k| k.at);
    keys.dedup_by_key(|k| k.at);
    keys.truncate(MAX_KEYS);
    keys
}

fn write_transform(m: &LoroMap, t: &Transform) -> Result<()> {
    for (v, (key, _, _)) in t.values().into_iter().zip(Transform::FIELDS) {
        m.insert(key, i64::from(v)).map_err(corrupt)?;
    }
    Ok(())
}

/// Position, size, rotation and crop; a missing or out-of-range value reads
/// as unchanged or the nearest allowed value, and a crop that would leave
/// nothing reads as no crop on that axis.
fn read_transform(c: &HashMap<String, LoroValue>) -> Transform {
    let mut v = Transform::default().values();
    for (i, (key, lo, hi)) in Transform::FIELDS.into_iter().enumerate() {
        if let Some(LoroValue::I64(x)) = c.get(key) {
            v[i] = (*x).clamp(i64::from(lo), i64::from(hi)) as i32;
        }
    }
    let mut t = Transform::from_values(v);
    if t.crop_left + t.crop_right >= 1000 {
        (t.crop_left, t.crop_right) = (0, 0);
    }
    if t.crop_top + t.crop_bottom >= 1000 {
        (t.crop_top, t.crop_bottom) = (0, 0);
    }
    t
}

/// Title fields, present only on clips without media.
fn read_title(c: &HashMap<String, LoroValue>) -> Option<TitleStyle> {
    if !get_str(c, "media").is_empty() || matches!(c.get("adjust"), Some(LoroValue::Bool(true))) {
        return None;
    }
    let d = TitleStyle::default();
    let num = |k: &str, def: u16, max: i64| match c.get(k) {
        Some(LoroValue::I64(v)) => (*v).clamp(0, max) as u16,
        _ => def,
    };
    Some(TitleStyle {
        text: get_str(c, "title_text"),
        size: num("title_size", d.size, 400).max(8),
        color: match get_str(c, "title_color") {
            s if s.len() == 7 => s,
            _ => d.color,
        },
        x: num("title_x", d.x, 1000),
        y: num("title_y", d.y, 1000),
        backdrop: matches!(c.get("title_backdrop"), Some(LoroValue::Bool(true))),
        font: match get_str(c, "title_font") {
            f if TitleStyle::FONTS.contains(&f.as_str()) => f,
            _ => d.font,
        },
        weight: match c.get("title_weight") {
            Some(LoroValue::I64(v)) => ((*v).clamp(300, 900) / 100 * 100) as u16,
            _ => d.weight,
        },
        align: match get_str(c, "title_align") {
            a if TitleStyle::ALIGNS.contains(&a.as_str()) => a,
            _ => d.align,
        },
        outline: num("title_outline", d.outline, 40),
        animation: match get_str(c, "title_anim") {
            a if TitleStyle::ANIMATIONS.contains(&a.as_str()) => a,
            _ => d.animation,
        },
        color2: match get_str(c, "title_color2") {
            s if is_hex(&s) => s,
            _ => String::new(),
        },
        outline_color: match get_str(c, "title_outline_color") {
            s if is_hex(&s) => s,
            _ => d.outline_color,
        },
        shadow: num("title_shadow", d.shadow, 100),
        glow: num("title_glow", d.glow, 100),
        shape: match get_str(c, "shape") {
            p if TitleStyle::SHAPES.contains(&p.as_str()) => p,
            _ => d.shape,
        },
        shape_w: num("shape_w", d.shape_w, 1000),
        shape_h: num("shape_h", d.shape_h, 1000),
        shape_fill: match c.get("shape_fill") {
            Some(LoroValue::String(s)) if s.is_empty() || is_hex(s) => s.to_string(),
            _ => d.shape_fill,
        },
        shape_stroke: num("shape_stroke", d.shape_stroke, 40),
        shape_stroke_color: match get_str(c, "shape_stroke_color") {
            s if is_hex(&s) => s,
            _ => d.shape_stroke_color,
        },
        radius: num("shape_radius", d.radius, 100),
        particles: match get_str(c, "particles") {
            p if TitleStyle::PARTICLES.contains(&p.as_str()) => p,
            _ => d.particles,
        },
        particle_count: num("particle_count", d.particle_count, 500).max(1),
        particle_color: match get_str(c, "particle_color") {
            s if is_hex(&s) => s,
            _ => String::new(),
        },
        visual: match get_str(c, "visual") {
            v if TitleStyle::VISUALS.contains(&v.as_str()) => v,
            _ => d.visual,
        },
        visual_color: match get_str(c, "visual_color") {
            s if is_hex(&s) => s,
            _ => String::new(),
        },
        path: match get_str(c, "title_path") {
            p if TitleStyle::PATHS.contains(&p.as_str()) => p,
            _ => d.path,
        },
        bend: match c.get("title_bend") {
            Some(LoroValue::I64(v)) => (*v).clamp(-100, 100) as i16,
            _ => 0,
        },
        words: words_from_str(&get_str(c, "title_words")),
    })
}

/// One clip's fields, as the view shows them.
/// How faces can be hidden; "" is a blur.
const FACE_STYLES: [&str; 3] = ["", "pixelate", "bar"];

fn read_clip(id: String, c: &HashMap<String, LoroValue>) -> ClipView {
    fit_fades(ClipView {
        id,
        media: get_str(c, "media"),
        start: Flicks(get_i64(c, "start")),
        source_in: Flicks(get_i64(c, "source_in")),
        duration: Flicks(get_i64(c, "duration")),
        opacity: match c.get("opacity") {
            Some(LoroValue::I64(v)) => (*v).clamp(0, i64::from(OPACITY_FULL)) as u16,
            _ => OPACITY_FULL,
        },
        blend: BlendMode::parse(&get_str(c, "blend")).unwrap_or_default(),
        volume_mb: get_i64(c, "volume").clamp(i64::from(VOLUME_MIN_MB), i64::from(VOLUME_MAX_MB))
            as i32,
        pan: get_i64(c, "pan").clamp(i64::from(PAN_MIN), i64::from(PAN_MAX)) as i16,
        sound_fx: read_sound_fx(&get_str(c, "sound_fx")),
        label: match get_str(c, "label") {
            l if CLIP_LABELS.contains(&l.as_str()) => l,
            _ => String::new(),
        },
        name: get_str(c, "name"),
        fade_in: Flicks(get_i64(c, "fade_in").max(0)),
        fade_out: Flicks(get_i64(c, "fade_out").max(0)),
        dissolve: Flicks(get_i64(c, "dissolve").max(0)),
        dissolve_kind: match get_str(c, "dissolve_kind") {
            k if DISSOLVE_KINDS.contains(&k.as_str()) => k,
            _ => "cross".to_string(),
        },
        grade: read_grade(c),
        transform: read_transform(c),
        transform_keys: read_keys(c),
        opacity_keys: read_level_keys(c, Level::Opacity),
        volume_keys: read_level_keys(c, Level::Volume),
        pan_keys: read_level_keys(c, Level::Pan),
        effect_keys: EffectKeys {
            blur: read_level_keys(c, Level::Blur),
            sharpen: read_level_keys(c, Level::Sharpen),
            vignette: read_level_keys(c, Level::Vignette),
            glow: read_level_keys(c, Level::Glow),
            grain: read_level_keys(c, Level::Grain),
        },
        speed: match c.get("speed") {
            Some(LoroValue::I64(v)) => {
                (*v).clamp(i64::from(SPEED_MIN), i64::from(SPEED_MAX)) as u32
            }
            _ => SPEED_NORMAL,
        },
        freeze: matches!(c.get("freeze"), Some(LoroValue::Bool(true))),
        silent: matches!(c.get("silent"), Some(LoroValue::Bool(true))),
        reversed: matches!(c.get("reversed"), Some(LoroValue::Bool(true))),
        lut: get_str(c, "lut"),
        lut_mix: match c.get("lut_mix") {
            Some(LoroValue::I64(v)) => (*v).clamp(0, 1000) as u16,
            _ => 1000,
        },
        keep_pitch: !matches!(c.get("keep_pitch"), Some(LoroValue::Bool(false))),
        frame_blend: matches!(c.get("frame_blend"), Some(LoroValue::Bool(true))),
        upscale: matches!(c.get("upscale"), Some(LoroValue::Bool(true))),
        interpolate: matches!(c.get("interpolate"), Some(LoroValue::Bool(true))),
        motion_blur: read_amount(c, "mblur"),
        voice: match get_str(c, "voice") {
            v if crate::model::VOICES.contains(&v.as_str()) => v,
            _ => String::new(),
        },
        cutout: match get_str(c, "cutout") {
            k if CUTOUT_KINDS.contains(&k.as_str()) => k,
            _ => String::new(),
        },
        cutout_at: match get_str(c, "cutout_at") {
            at if parse_cutout_at(&at).is_some() => at,
            _ => String::new(),
        },
        face_blur: match c.get("face_blur") {
            Some(LoroValue::I64(v)) => (*v).clamp(0, 100) as u16,
            _ => 0,
        },
        frame: ClipFrame::decode(&get_str(c, "frame")),
        blur_fill: get_bool(c, "blur_fill"),
        follow: get_str(c, "follow"),
        disabled: get_bool(c, "disabled"),
        muted: get_bool(c, "muted"),
        link: get_str(c, "link"),
        flip: match u8::try_from(get_i64(c, "flip")) {
            Ok(n) if n <= 3 => n,
            _ => 0,
        },
        stop_fps: match u8::try_from(get_i64(c, "stop_fps")) {
            Ok(n) if crate::model::STOP_MOTION_RATES.contains(&n) => n,
            _ => 0,
        },
        face_style: match get_str(c, "face_style") {
            s if FACE_STYLES.contains(&s.as_str()) => s,
            _ => String::new(),
        },
        key: read_key(c),
        luma_key: read_luma_key(c),
        mask: read_mask(c),
        curves: read_curves(c),
        qualifier: c.get("qual").and_then(|v| match v {
            LoroValue::String(t) => ClipQualifier::from_text(t),
            _ => None,
        }),
        effects: ClipEffects {
            blur: read_amount(c, "fx_blur"),
            sharpen: read_amount(c, "fx_sharp"),
            vignette: read_amount(c, "fx_vig"),
            glow: read_amount(c, "fx_glow"),
            grain: read_amount(c, "fx_grain"),
            denoise: read_amount(c, "fx_denoise"),
            smooth_skin: read_amount(c, "fx_skin"),
            rgb_split: read_amount(c, "fx_split"),
            shake: read_amount(c, "fx_shake"),
            posterize: read_amount(c, "fx_poster"),
            vhs: read_amount(c, "fx_vhs"),
            kaleidoscope: read_amount(c, "fx_kaleido"),
            tilt_shift: read_amount(c, "fx_tilt"),
            bulge: read_amount(c, "fx_bulge"),
            glitch: read_amount(c, "fx_glitch"),
            halftone: read_amount(c, "fx_halftone"),
            zoom_blur: read_amount(c, "fx_zoom_blur"),
            cartoon: read_amount(c, "fx_cartoon"),
            pixelate: read_amount(c, "fx_pixelate"),
            sketch: read_amount(c, "fx_sketch"),
            ripple: read_amount(c, "fx_ripple"),
            neon_edges: read_amount(c, "fx_neon_edges"),
            swirl: read_amount(c, "fx_swirl"),
            outline: read_amount(c, "fx_outline"),
            drop_shadow: read_amount(c, "fx_drop_shadow"),
            lens_flare: read_amount(c, "fx_lens_flare"),
        },
        title: read_title(c),
        adjustment: matches!(c.get("adjust"), Some(LoroValue::Bool(true))),
        mask_path: read_mask_path(c),
    })
}

/// A trim can leave fades longer than the clip; shorten them to fit, the
/// fade-in first, so what plays always matches what the inspector shows.
fn fit_fades(mut c: ClipView) -> ClipView {
    c.fade_in = c.fade_in.min(c.duration);
    c.fade_out = c.fade_out.min(c.duration - c.fade_in);
    c.dissolve = c.dissolve.min(c.duration);
    c
}

// ---- value helpers -----------------------------------------------------------

fn as_map(v: &LoroValue) -> HashMap<String, LoroValue> {
    match v {
        LoroValue::Map(m) => m.iter().map(|(k, v)| (k.to_string(), v.clone())).collect(),
        _ => HashMap::new(),
    }
}

fn get_i64(m: &HashMap<String, LoroValue>, k: &str) -> i64 {
    match m.get(k) {
        Some(LoroValue::I64(v)) => *v,
        _ => 0,
    }
}

fn get_bool(m: &HashMap<String, LoroValue>, k: &str) -> bool {
    matches!(m.get(k), Some(LoroValue::Bool(true)))
}

const LUMA_KEY_FIELDS: [&str; 3] = ["lkey_lo", "lkey_hi", "lkey_soft"];

fn write_luma_key(m: &LoroMap, key: Option<LumaKey>) -> Result<()> {
    match key {
        Some(k) => {
            for (f, v) in LUMA_KEY_FIELDS.iter().zip([k.low, k.high, k.softness]) {
                m.insert(f, i64::from(v)).map_err(corrupt)?;
            }
        }
        None => {
            for f in LUMA_KEY_FIELDS {
                if m.get(f).is_some() {
                    m.delete(f).map_err(corrupt)?;
                }
            }
        }
    }
    Ok(())
}

fn read_luma_key(c: &HashMap<String, LoroValue>) -> Option<LumaKey> {
    let get = |f: &str| match c.get(f) {
        Some(LoroValue::I64(v)) => u16::try_from(*v).ok(),
        _ => None,
    };
    let k = LumaKey {
        low: get("lkey_lo")?,
        high: get("lkey_hi")?,
        softness: get("lkey_soft")?,
    };
    k.is_valid().then_some(k)
}

fn write_key(m: &LoroMap, key: Option<ChromaKey>) -> Result<()> {
    match key {
        Some(k) => {
            m.insert("key_color", i64::from(k.color)).map_err(corrupt)?;
            m.insert("key_tol", i64::from(k.tolerance))
                .map_err(corrupt)?;
            m.insert("key_soft", i64::from(k.softness))
                .map_err(corrupt)?;
            m.insert("key_spill", i64::from(k.spill)).map_err(corrupt)?;
        }
        None => {
            for f in ["key_color", "key_tol", "key_soft", "key_spill"] {
                if m.get(f).is_some() {
                    m.delete(f).map_err(corrupt)?;
                }
            }
        }
    }
    Ok(())
}

const CURVE_FIELDS: [&str; 7] = [
    "curve_m", "curve_r", "curve_g", "curve_b", "curve_hh", "curve_hs", "curve_hl",
];

fn write_curves(m: &LoroMap, c: &ClipCurves) -> Result<()> {
    for (f, pts) in CURVE_FIELDS.iter().zip(c.all()) {
        if pts.is_empty() {
            if m.get(f).is_some() {
                m.delete(f).map_err(corrupt)?;
            }
        } else {
            let text: Vec<String> = pts.iter().map(|(x, y)| format!("{x}:{y}")).collect();
            m.insert(f, text.join(";").as_str()).map_err(corrupt)?;
        }
    }
    Ok(())
}

fn read_curves(c: &HashMap<String, LoroValue>) -> ClipCurves {
    let read = |f: &str| -> Vec<(u16, u16)> {
        let pts: Vec<(u16, u16)> = get_str(c, f)
            .split(';')
            .filter_map(|p| {
                let (x, y) = p.split_once(':')?;
                Some((x.parse().ok()?, y.parse().ok()?))
            })
            .collect();
        let ok = ClipCurves {
            master: pts.clone(),
            ..ClipCurves::default()
        }
        .is_valid();
        if ok { pts } else { Vec::new() }
    };
    ClipCurves {
        master: read("curve_m"),
        red: read("curve_r"),
        green: read("curve_g"),
        blue: read("curve_b"),
        hue_hue: read("curve_hh"),
        hue_sat: read("curve_hs"),
        hue_lum: read("curve_hl"),
    }
}

const MASK_FIELDS: [&str; 7] = [
    "mask_ellipse",
    "mask_x",
    "mask_y",
    "mask_w",
    "mask_h",
    "mask_feather",
    "mask_invert",
];

fn write_qualifier(m: &LoroMap, q: Option<ClipQualifier>) -> Result<()> {
    match q {
        Some(q) => {
            m.insert("qual", q.to_text().as_str()).map_err(corrupt)?;
        }
        None => {
            if m.get("qual").is_some() {
                m.delete("qual").map_err(corrupt)?;
            }
        }
    }
    Ok(())
}

fn write_mask(m: &LoroMap, mask: Option<ClipMask>) -> Result<()> {
    match mask {
        Some(k) => {
            m.insert("mask_ellipse", k.ellipse).map_err(corrupt)?;
            for (f, v) in [
                ("mask_x", k.x),
                ("mask_y", k.y),
                ("mask_w", k.width),
                ("mask_h", k.height),
                ("mask_feather", k.feather),
            ] {
                m.insert(f, i64::from(v)).map_err(corrupt)?;
            }
            m.insert("mask_invert", k.invert).map_err(corrupt)?;
        }
        None => {
            for f in MASK_FIELDS {
                if m.get(f).is_some() {
                    m.delete(f).map_err(corrupt)?;
                }
            }
        }
    }
    Ok(())
}

fn read_mask(c: &HashMap<String, LoroValue>) -> Option<ClipMask> {
    let LoroValue::Bool(ellipse) = c.get("mask_ellipse")? else {
        return None;
    };
    let part = |f: &str, lo: i64, hi: i64| match c.get(f) {
        Some(LoroValue::I64(v)) => (*v).clamp(lo, hi) as u16,
        _ => lo as u16,
    };
    Some(ClipMask {
        ellipse: *ellipse,
        x: part("mask_x", 0, 1000),
        y: part("mask_y", 0, 1000),
        width: part("mask_w", 1, 1000),
        height: part("mask_h", 1, 1000),
        feather: part("mask_feather", 0, 500),
        invert: get_bool(c, "mask_invert"),
    })
}

fn write_effects(m: &LoroMap, fx: ClipEffects) -> Result<()> {
    for (f, v) in [
        ("fx_blur", fx.blur),
        ("fx_sharp", fx.sharpen),
        ("fx_vig", fx.vignette),
        ("fx_glow", fx.glow),
        ("fx_grain", fx.grain),
        ("fx_denoise", fx.denoise),
        ("fx_skin", fx.smooth_skin),
        ("fx_split", fx.rgb_split),
        ("fx_shake", fx.shake),
        ("fx_poster", fx.posterize),
        ("fx_vhs", fx.vhs),
        ("fx_kaleido", fx.kaleidoscope),
        ("fx_tilt", fx.tilt_shift),
        ("fx_bulge", fx.bulge),
        ("fx_glitch", fx.glitch),
        ("fx_halftone", fx.halftone),
        ("fx_zoom_blur", fx.zoom_blur),
        ("fx_cartoon", fx.cartoon),
        ("fx_pixelate", fx.pixelate),
        ("fx_sketch", fx.sketch),
        ("fx_ripple", fx.ripple),
        ("fx_neon_edges", fx.neon_edges),
        ("fx_swirl", fx.swirl),
        ("fx_outline", fx.outline),
        ("fx_drop_shadow", fx.drop_shadow),
        ("fx_lens_flare", fx.lens_flare),
    ] {
        if v > 0 {
            m.insert(f, i64::from(v)).map_err(corrupt)?;
        } else if m.get(f).is_some() {
            m.delete(f).map_err(corrupt)?;
        }
    }
    Ok(())
}

fn read_amount(c: &HashMap<String, LoroValue>, f: &str) -> u16 {
    match c.get(f) {
        Some(LoroValue::I64(v)) => (*v).clamp(0, 1000) as u16,
        _ => 0,
    }
}

fn read_key(c: &HashMap<String, LoroValue>) -> Option<ChromaKey> {
    let Some(LoroValue::I64(color)) = c.get("key_color") else {
        return None;
    };
    let part = |f: &str| read_amount(c, f);
    Some(ChromaKey {
        color: (*color).clamp(0, 0xFF_FF_FF) as u32,
        tolerance: part("key_tol"),
        softness: part("key_soft"),
        spill: part("key_spill"),
    })
}

fn get_str(m: &HashMap<String, LoroValue>, k: &str) -> String {
    match m.get(k) {
        Some(LoroValue::String(s)) => s.to_string(),
        _ => String::new(),
    }
}
