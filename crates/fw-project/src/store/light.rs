//! Light reads for single edits: one media entry, one track's flags and the
//! spans of its clips, read straight from the document instead of building
//! the whole `ProjectView` (which grows with the project and made every
//! insert slower than the last).

use super::{Project, Result, as_map, get_bool, get_i64, get_str};
use crate::{Flicks, MediaInfo, ProjectError, TrackKind};
use loro::{LoroMap, LoroValue};

/// A clip's place on its track.
pub(super) struct Span {
    pub id: String,
    pub start: Flicks,
    pub end: Flicks,
}

fn int(m: &LoroMap, key: &str) -> i64 {
    match m.get(key).and_then(|v| v.into_value().ok()) {
        Some(LoroValue::I64(n)) => n,
        Some(LoroValue::Double(d)) => d as i64,
        _ => 0,
    }
}

impl Project {
    /// One media entry, as the view would show it.
    pub(super) fn media_one(&self, media: &str) -> Option<MediaInfo> {
        match self.doc.get_map("media").get(media) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => {
                let m = as_map(&m.get_deep_value());
                Some(MediaInfo {
                    name: get_str(&m, "name"),
                    fingerprint: get_str(&m, "fingerprint"),
                    duration: Flicks(get_i64(&m, "duration")),
                    has_video: get_bool(&m, "has_video"),
                    has_audio: get_bool(&m, "has_audio"),
                    still: get_bool(&m, "still"),
                })
            }
            _ => None,
        }
    }

    /// A track's kind and whether it is locked.
    pub(super) fn track_kind(&self, track: &str) -> Result<(TrackKind, bool)> {
        let unknown = || ProjectError::UnknownTrack(track.to_string());
        match self.doc.get_map("track_info").get(track) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => {
                let t = as_map(&m.get_deep_value());
                let kind = TrackKind::parse(&get_str(&t, "kind")).ok_or_else(unknown)?;
                Ok((kind, matches!(t.get("locked"), Some(LoroValue::Bool(true)))))
            }
            _ => Err(unknown()),
        }
    }

    /// Where the clips of `track` sit, read field by field.
    pub(super) fn track_spans(&self, track: &str) -> Result<Vec<Span>> {
        let clips = self.doc.get_map("clips");
        let mut out = Vec::new();
        for id in clips.keys() {
            let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) = clips.get(&id)
            else {
                continue;
            };
            match m.get("track").and_then(|v| v.into_value().ok()) {
                Some(LoroValue::String(s)) if s.as_str() == track => {}
                Some(_) | None => continue,
            }
            let start = Flicks(int(&m, "start"));
            out.push(Span {
                id: id.to_string(),
                start,
                end: start + Flicks(int(&m, "duration")),
            });
        }
        Ok(out)
    }

    /// [start, start + duration) must be free on `track` (and the track unlocked).
    pub(super) fn check_free_on(
        &self,
        track: &str,
        locked: bool,
        start: Flicks,
        duration: Flicks,
    ) -> Result<()> {
        if locked {
            return Err(ProjectError::TrackLocked(track.to_string()));
        }
        if start < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        let end = start + duration;
        for s in self.track_spans(track)? {
            if start < s.end && s.start < end {
                return Err(ProjectError::Overlap(s.id));
            }
        }
        Ok(())
    }
}
