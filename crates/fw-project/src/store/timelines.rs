//! More than one timeline in a project. An extra timeline is a sequence (the
//! same kind a compound clip plays) marked `timeline`, with a video and an
//! audio track to start with. Like a compound clip it has a media entry, so
//! it can be placed inside another timeline; placing a timeline inside
//! itself, directly or through others, is refused.

use std::collections::HashSet;

use loro::{LoroMap, LoroValue};

use super::compound::SEQUENCE_PREFIX;
use super::{Project, ProjectError, Result, TrackKind, as_map, corrupt, get_str};

impl Project {
    /// Add an empty timeline named `name` with tracks V1 and A1. One undo
    /// step. Returns its sequence id.
    pub fn new_sequence(&mut self, name: &str) -> Result<String> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 200 {
            return Err(ProjectError::InvalidMediaName);
        }
        let seq = self.new_id("s");
        let media = self.new_id("m");
        let info = self.doc.get_map("track_info");
        let mut tracks = Vec::with_capacity(2);
        for (kind, track_name) in [(TrackKind::Video, "V1"), (TrackKind::Audio, "A1")] {
            let id = self.new_id("t");
            let t = info
                .insert_container(&id, LoroMap::new())
                .map_err(corrupt)?;
            t.insert("kind", kind.as_str()).map_err(corrupt)?;
            t.insert("name", track_name).map_err(corrupt)?;
            t.insert("seq", seq.as_str()).map_err(corrupt)?;
            tracks.push(LoroValue::from(id.as_str()));
        }
        let m = self
            .doc
            .get_map("media")
            .insert_container(&media, LoroMap::new())
            .map_err(corrupt)?;
        m.insert("name", name).map_err(corrupt)?;
        m.insert("fingerprint", format!("{SEQUENCE_PREFIX}{seq}"))
            .map_err(corrupt)?;
        m.insert("duration", 0i64).map_err(corrupt)?;
        m.insert("has_video", true).map_err(corrupt)?;
        m.insert("has_audio", true).map_err(corrupt)?;
        let s = self
            .doc
            .get_map("sequences")
            .insert_container(&seq, LoroMap::new())
            .map_err(corrupt)?;
        s.insert("name", name).map_err(corrupt)?;
        s.insert("media", media.as_str()).map_err(corrupt)?;
        s.insert("tracks", LoroValue::List(tracks.into()))
            .map_err(corrupt)?;
        s.insert("timeline", true).map_err(corrupt)?;
        self.commit("New timeline");
        Ok(seq)
    }

    /// Remove a timeline (or a compound clip's sequence): its tracks and
    /// clips, every clip that plays it, and its media entry. One undo step.
    pub fn delete_sequence(&mut self, seq: &str) -> Result<()> {
        let s = match self.doc.get_map("sequences").get(seq) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => m,
            _ => return Err(ProjectError::UnknownSequence(seq.to_string())),
        };
        let s = as_map(&s.get_deep_value());
        let media = get_str(&s, "media");
        let tracks: HashSet<String> = match s.get("tracks") {
            Some(LoroValue::List(l)) => l
                .iter()
                .filter_map(|t| t.as_string().map(|x| x.to_string()))
                .collect(),
            _ => HashSet::new(),
        };
        let clips = self.doc.get_map("clips");
        let doomed: Vec<String> = match clips.get_deep_value() {
            LoroValue::Map(all) => all
                .iter()
                .filter(|(_, v)| {
                    let c = as_map(v);
                    tracks.contains(&get_str(&c, "track")) || get_str(&c, "media") == media
                })
                .map(|(id, _)| id.to_string())
                .collect(),
            _ => Vec::new(),
        };
        for id in doomed {
            clips.delete(&id).map_err(corrupt)?;
        }
        let info = self.doc.get_map("track_info");
        for t in &tracks {
            info.delete(t).map_err(corrupt)?;
        }
        self.doc.get_map("sequences").delete(seq).map_err(corrupt)?;
        if !media.is_empty() {
            self.doc.get_map("media").delete(&media).map_err(corrupt)?;
        }
        self.commit("Delete timeline");
        Ok(())
    }

    /// Would a clip of `media` on `track` make a timeline play inside
    /// itself? True when `media` is a sequence that is, or contains at any
    /// depth, the sequence `track` belongs to.
    pub(super) fn would_nest_itself(&self, track: &str, media: &str) -> bool {
        let LoroValue::Map(seqs) = self.doc.get_map("sequences").get_deep_value() else {
            return false;
        };
        if seqs.is_empty() {
            return false;
        }
        let host = match self.doc.get_map("track_info").get(track) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => {
                match m.get("seq").and_then(|v| v.into_value().ok()) {
                    Some(LoroValue::String(s)) => s.to_string(),
                    // The main timeline is never placed anywhere.
                    _ => return false,
                }
            }
            _ => return false,
        };
        let by_media = |m: &str| {
            seqs.iter()
                .find(|(_, v)| get_str(&as_map(v), "media") == m)
                .map(|(id, _)| id.to_string())
        };
        let Some(start) = by_media(media) else {
            return false;
        };
        let LoroValue::Map(clips) = self.doc.get_map("clips").get_deep_value() else {
            return start == host;
        };
        // Walk down from the sequence being placed through every sequence it plays.
        let mut todo = vec![start];
        let mut seen: HashSet<String> = HashSet::new();
        while let Some(s) = todo.pop() {
            if s == host {
                return true;
            }
            if !seen.insert(s.clone()) {
                continue;
            }
            let Some(v) = seqs.get(&s) else { continue };
            let tracks: HashSet<String> = match as_map(v).get("tracks") {
                Some(LoroValue::List(l)) => l
                    .iter()
                    .filter_map(|t| t.as_string().map(|x| x.to_string()))
                    .collect(),
                _ => continue,
            };
            for c in clips.values() {
                let c = as_map(c);
                if tracks.contains(&get_str(&c, "track"))
                    && let Some(inner) = by_media(&get_str(&c, "media"))
                {
                    todo.push(inner);
                }
            }
        }
        false
    }
}
