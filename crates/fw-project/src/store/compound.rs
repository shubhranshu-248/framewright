//! Compound clips: a group of clips folded into one nested sequence that a
//! single clip plays. The sequence keeps the clips on tracks of their own
//! (starting at 0) and a media entry with fingerprint "seq:<id>", so the
//! compound clip trims, splits and moves like any other clip.

use std::collections::{HashMap, HashSet};

use fw_core::Flicks;
use loro::{LoroMap, LoroValue};

use super::{
    Project, ProjectError, Result, SPEED_NORMAL, SequenceView, TrackKind, TrackView, as_map,
    corrupt, get_i64, get_str,
};

/// Fingerprint prefix of the media entry a sequence is played through.
pub const SEQUENCE_PREFIX: &str = "seq:";

/// Track settings a nested track does not take from the track it came from.
const TRACK_SWITCHES: [&str; 4] = ["locked", "hidden", "solo", "muted"];

impl Project {
    /// Fold `clips` (on the timeline, not inside another compound) into a
    /// nested sequence named `name`, and put one clip that plays it where
    /// they were: on the first video track they used, or the first audio
    /// track when they are all sound. One undo step. Returns the new clip.
    pub fn make_compound(&mut self, clips: &[String], name: &str) -> Result<String> {
        let name = name.trim();
        if clips.is_empty() || name.is_empty() || name.chars().count() > 200 {
            return Err(ProjectError::CannotCompound);
        }
        let view = self.view();
        let picked: HashSet<&str> = clips.iter().map(String::as_str).collect();
        let mut used: Vec<&TrackView> = Vec::new();
        let (mut from, mut to) = (Flicks(i64::MAX), Flicks::ZERO);
        let (mut has_video, mut has_audio) = (false, false);
        for t in &view.tracks {
            let mine: Vec<_> = t
                .clips
                .iter()
                .filter(|c| picked.contains(c.id.as_str()))
                .collect();
            if mine.is_empty() {
                continue;
            }
            if t.flags.locked {
                return Err(ProjectError::TrackLocked(t.id.clone()));
            }
            for c in &mine {
                from = from.min(c.start);
                to = to.max(c.end());
                match t.kind {
                    TrackKind::Audio => has_audio = true,
                    TrackKind::Video => {
                        has_video = true;
                        let sound = view.media(&c.media).is_some_and(|m| m.has_audio);
                        has_audio |= sound && !c.silent && !c.freeze;
                    }
                }
            }
            used.push(t);
        }
        let found: usize = used
            .iter()
            .map(|t| {
                t.clips
                    .iter()
                    .filter(|c| picked.contains(c.id.as_str()))
                    .count()
            })
            .sum();
        if found != picked.len() {
            return Err(ProjectError::CannotCompound);
        }
        let host = used
            .iter()
            .find(|t| t.kind == TrackKind::Video)
            .or(used.first())
            .map(|t| t.id.clone())
            .ok_or(ProjectError::CannotCompound)?;
        let host_view = view.track(&host).ok_or(ProjectError::CannotCompound)?;
        if let Some(o) = host_view
            .clips
            .iter()
            .find(|c| !picked.contains(c.id.as_str()) && c.start < to && from < c.end())
        {
            return Err(ProjectError::Overlap(o.id.clone()));
        }

        let seq = self.new_id("s");
        let media = self.new_id("m");
        let info = self.doc.get_map("track_info");
        let mut nested = Vec::with_capacity(used.len());
        let mut moved_to: HashMap<String, String> = HashMap::new();
        for t in &used {
            let id = self.new_id("t");
            let LoroValue::Map(fields) = self.track_map(&t.id)?.get_deep_value() else {
                return Err(ProjectError::UnknownTrack(t.id.clone()));
            };
            let m = info
                .insert_container(&id, LoroMap::new())
                .map_err(corrupt)?;
            for (k, v) in fields.iter() {
                if !TRACK_SWITCHES.contains(&k.as_str()) {
                    m.insert(k, v.clone()).map_err(corrupt)?;
                }
            }
            m.insert("seq", seq.as_str()).map_err(corrupt)?;
            m.insert("from", t.id.as_str()).map_err(corrupt)?;
            moved_to.insert(t.id.clone(), id.clone());
            nested.push(LoroValue::from(id.as_str()));
        }
        for t in &used {
            let dest = &moved_to[&t.id];
            for c in t.clips.iter().filter(|c| picked.contains(c.id.as_str())) {
                let m = self.clip_map(&c.id)?;
                m.insert("track", dest.as_str()).map_err(corrupt)?;
                m.insert("start", (c.start - from).raw()).map_err(corrupt)?;
            }
        }
        let length = to - from;
        let mm = self
            .doc
            .get_map("media")
            .insert_container(&media, LoroMap::new())
            .map_err(corrupt)?;
        mm.insert("name", name).map_err(corrupt)?;
        mm.insert("fingerprint", format!("{SEQUENCE_PREFIX}{seq}"))
            .map_err(corrupt)?;
        mm.insert("duration", length.raw()).map_err(corrupt)?;
        mm.insert("has_video", has_video).map_err(corrupt)?;
        mm.insert("has_audio", has_audio).map_err(corrupt)?;
        let s = self
            .doc
            .get_map("sequences")
            .insert_container(&seq, LoroMap::new())
            .map_err(corrupt)?;
        s.insert("name", name).map_err(corrupt)?;
        s.insert("media", media.as_str()).map_err(corrupt)?;
        s.insert("tracks", LoroValue::List(nested.into()))
            .map_err(corrupt)?;

        let id = self.new_id("c");
        let c = self
            .doc
            .get_map("clips")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        c.insert("track", host.as_str()).map_err(corrupt)?;
        c.insert("media", media.as_str()).map_err(corrupt)?;
        c.insert("start", from.raw()).map_err(corrupt)?;
        c.insert("source_in", 0i64).map_err(corrupt)?;
        c.insert("duration", length.raw()).map_err(corrupt)?;
        self.commit("Make compound clip");
        Ok(id)
    }

    /// Put the clips a compound clip shows back on the timeline, cut to the
    /// part it shows, and remove the compound clip. Each nested track goes
    /// back to the track it came from when that is free there, else to a new
    /// track. The sequence is removed once no clip plays it. One undo step.
    /// Returns the clips now on the timeline.
    pub fn break_compound(&mut self, clip: &str) -> Result<Vec<String>> {
        let view = self.view();
        let (host, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let seq = view
            .sequences
            .iter()
            .find(|s| s.media == c.media)
            .ok_or(ProjectError::NotACompound)?;
        if c.speed != SPEED_NORMAL || c.reversed || c.freeze || host.flags.locked {
            return Err(ProjectError::NotACompound);
        }
        if view.sequence_of_track(&host.id).is_some() {
            return Err(ProjectError::NotACompound);
        }
        let (win_in, win_out) = (c.source_in, c.source_in + c.duration);
        let offset = c.start - c.source_in;
        let (start, end) = (c.start, c.end());

        // Where each nested track's clips go.
        let info = self.doc.get_map("track_info");
        let mut dest: Vec<(String, String)> = Vec::new();
        for t in &seq.tracks {
            let origin = match self.track_map(&t.id)?.get_deep_value() {
                v @ LoroValue::Map(_) => get_str(&as_map(&v), "from"),
                _ => String::new(),
            };
            let free = view.tracks.iter().find(|o| {
                o.id == origin
                    && o.kind == t.kind
                    && !o.flags.locked
                    && o.clips
                        .iter()
                        .all(|x| x.id == clip || x.end() <= start || end <= x.start)
            });
            let to = match free {
                Some(o) if !dest.iter().any(|(_, d)| *d == o.id) => o.id.clone(),
                _ => {
                    let id = self.new_id("t");
                    self.doc
                        .get_movable_list("tracks")
                        .push(id.as_str())
                        .map_err(corrupt)?;
                    let m = info
                        .insert_container(&id, LoroMap::new())
                        .map_err(corrupt)?;
                    m.insert("kind", t.kind.as_str()).map_err(corrupt)?;
                    m.insert("name", t.name.as_str()).map_err(corrupt)?;
                    id
                }
            };
            dest.push((t.id.clone(), to));
        }

        // Copy the clips that show, then cut them to the window.
        let clips = self.doc.get_map("clips");
        let mut out = Vec::new();
        for (t, to) in seq.tracks.iter().zip(dest.iter().map(|(_, d)| d)) {
            for n in t
                .clips
                .iter()
                .filter(|n| n.start < win_out && win_in < n.end())
            {
                let LoroValue::Map(fields) = self.clip_map_any(&n.id)?.get_deep_value() else {
                    return Err(ProjectError::UnknownClip(n.id.clone()));
                };
                let id = self.new_id("c");
                let m = clips
                    .insert_container(&id, LoroMap::new())
                    .map_err(corrupt)?;
                for (k, v) in fields.iter() {
                    if k != "track" && k != "start" {
                        m.insert(k, v.clone()).map_err(corrupt)?;
                    }
                }
                m.insert("track", to.as_str()).map_err(corrupt)?;
                m.insert("start", (n.start + offset).raw())
                    .map_err(corrupt)?;
                out.push((id, n.start + offset, n.end() + offset));
            }
        }
        clips.delete(clip).map_err(corrupt)?;
        let mut ids = Vec::with_capacity(out.len());
        for (id, s, e) in out {
            let mut keep = id;
            if s < start {
                let right = self.split_uncommitted(&keep, start)?;
                clips.delete(&keep).map_err(corrupt)?;
                keep = right;
            }
            if end < e {
                self.split_uncommitted(&keep, end)
                    .and_then(|right| clips.delete(&right).map_err(corrupt))?;
            }
            ids.push(keep);
        }

        // Drop the sequence once nothing plays it.
        let still_used = clips.get_deep_value().into_map().ok().is_some_and(|all| {
            all.values()
                .any(|v| get_str(&as_map(v), "media") == seq.media)
        });
        if !still_used {
            for t in &seq.tracks {
                for n in &t.clips {
                    clips.delete(&n.id).map_err(corrupt)?;
                }
                info.delete(&t.id).map_err(corrupt)?;
            }
            self.doc
                .get_map("sequences")
                .delete(&seq.id)
                .map_err(corrupt)?;
            self.doc
                .get_map("media")
                .delete(&seq.media)
                .map_err(corrupt)?;
        }
        self.commit("Break apart compound clip");
        Ok(ids)
    }

    /// Rename a nested sequence (and the media entry that plays it).
    pub fn rename_sequence(&mut self, seq: &str, name: &str) -> Result<()> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 200 {
            return Err(ProjectError::InvalidMediaName);
        }
        let s = match self.doc.get_map("sequences").get(seq) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => m,
            _ => return Err(ProjectError::NotACompound),
        };
        s.insert("name", name).map_err(corrupt)?;
        let media = match s.get("media").and_then(|v| v.into_value().ok()) {
            Some(LoroValue::String(m)) => m.to_string(),
            _ => String::new(),
        };
        if let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) =
            self.doc.get_map("media").get(&media)
        {
            m.insert("name", name).map_err(corrupt)?;
        }
        self.commit("Rename compound clip");
        Ok(())
    }

    /// Add a track to the end of a nested sequence (while editing inside a
    /// compound clip). Returns its id.
    pub fn add_sequence_track(&mut self, seq: &str, kind: TrackKind, name: &str) -> Result<String> {
        let s = match self.doc.get_map("sequences").get(seq) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => m,
            _ => return Err(ProjectError::NotACompound),
        };
        let mut list = match s.get("tracks").and_then(|v| v.into_value().ok()) {
            Some(LoroValue::List(l)) => l.to_vec(),
            _ => Vec::new(),
        };
        let id = self.new_id("t");
        let t = self
            .doc
            .get_map("track_info")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        t.insert("kind", kind.as_str()).map_err(corrupt)?;
        t.insert("name", name).map_err(corrupt)?;
        t.insert("seq", seq).map_err(corrupt)?;
        list.push(LoroValue::from(id.as_str()));
        s.insert("tracks", LoroValue::List(list.into()))
            .map_err(corrupt)?;
        self.commit(&format!("Add track {name}"));
        Ok(id)
    }

    /// Nested sequences, by id, with their tracks built by `build`.
    pub(super) fn sequence_views(
        &self,
        build: &mut impl FnMut(String) -> Option<TrackView>,
    ) -> Vec<SequenceView> {
        let LoroValue::Map(all) = self.doc.get_map("sequences").get_deep_value() else {
            return Vec::new();
        };
        let mut out: Vec<SequenceView> = all
            .iter()
            .map(|(id, v)| {
                let m = as_map(v);
                let tracks = match m.get("tracks") {
                    Some(LoroValue::List(l)) => l
                        .iter()
                        .filter_map(|t| t.as_string().map(|s| s.to_string()))
                        .filter_map(&mut *build)
                        .collect(),
                    _ => Vec::new(),
                };
                SequenceView {
                    id: id.clone(),
                    name: get_str(&m, "name"),
                    media: get_str(&m, "media"),
                    tracks,
                    timeline: matches!(m.get("timeline"), Some(LoroValue::Bool(true))),
                }
            })
            .collect();
        out.sort_by(|a, b| a.id.cmp(&b.id));
        out
    }

    /// Keep each sequence's media as long as its clips reach, so a clip
    /// playing it can be trimmed out to the end of what was added inside.
    pub(super) fn refresh_sequences(&mut self) {
        let LoroValue::Map(seqs) = self.doc.get_map("sequences").get_deep_value() else {
            return;
        };
        if seqs.is_empty() {
            return;
        }
        let LoroValue::Map(clips) = self.doc.get_map("clips").get_deep_value() else {
            return;
        };
        let mut reach: HashMap<String, i64> = HashMap::new();
        for c in clips.values() {
            let c = as_map(c);
            let end = get_i64(&c, "start") + get_i64(&c, "duration");
            let r = reach.entry(get_str(&c, "track")).or_default();
            *r = (*r).max(end);
        }
        let media = self.doc.get_map("media");
        for s in seqs.values() {
            let s = as_map(s);
            let longest = match s.get("tracks") {
                Some(LoroValue::List(l)) => l
                    .iter()
                    .filter_map(|t| t.as_string())
                    .filter_map(|t| reach.get(t.as_str()))
                    .copied()
                    .max()
                    .unwrap_or(0),
                _ => 0,
            };
            if let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) =
                media.get(&get_str(&s, "media"))
            {
                let now = m
                    .get("duration")
                    .and_then(|v| v.into_value().ok())
                    .and_then(|v| v.as_i64().copied())
                    .unwrap_or(0);
                if longest > 0 && longest != now {
                    let _ = m.insert("duration", longest);
                }
            }
        }
    }
}
