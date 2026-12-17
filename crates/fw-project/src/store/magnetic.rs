//! Magnetic timeline edits: clips close up behind a clip that leaves and
//! make room for one that arrives, so a track never gains gaps or overlaps.

use std::collections::{HashMap, HashSet};

use fw_core::Flicks;

use super::{Project, ProjectError, Result, TrackKind, check_kind, corrupt};

/// Where a clip lands when dropped at `at` among `clips` (start, end): `at`
/// itself or, when it falls inside a clip, that clip's nearer edge. Never
/// before zero.
pub fn magnetic_slot(clips: &[(Flicks, Flicks)], at: Flicks) -> Flicks {
    let at = at.max(Flicks::ZERO);
    for &(s, e) in clips {
        if s < at && at < e {
            return if at - s < e - at { s } else { e };
        }
    }
    at
}

impl Project {
    /// Move a clip the magnetic way: its old place closes up (later clips on
    /// its track move left by its length), then it is inserted at `at` on
    /// `track` (snapped to the nearer edge of a clip it would land inside)
    /// and every clip from there on moves right to make room. One undo step.
    /// Returns where it landed.
    pub fn magnetic_move(&mut self, clip: &str, track: &str, at: Flicks) -> Result<Flicks> {
        let view = self.view();
        let (from, c) = view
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
        let len = c.duration;
        // Every other clip on the two tracks, placed as if the clip had left.
        let mut placed: HashMap<String, (String, Flicks, Flicks, Flicks)> = HashMap::new();
        for t in [from, to] {
            for o in &t.clips {
                if o.id == c.id {
                    continue;
                }
                let s = if t.id == from.id && o.start >= c.end() {
                    o.start - len
                } else {
                    o.start
                };
                placed.insert(o.id.clone(), (t.id.clone(), s, s + o.duration, o.start));
            }
        }
        let on_target: Vec<(Flicks, Flicks)> = placed
            .values()
            .filter(|(t, ..)| t == track)
            .map(|&(_, s, e, _)| (s, e))
            .collect();
        let p = magnetic_slot(&on_target, at);
        let moves: Vec<(String, Flicks)> = placed
            .iter()
            .filter_map(|(id, (t, s, _, old))| {
                let new = if t == track && *s >= p { *s + len } else { *s };
                (new != *old).then(|| (id.clone(), new))
            })
            .collect();
        // Look every map up first, so a locked track changes nothing.
        let m = self.clip_map(clip)?;
        let mut maps = Vec::with_capacity(moves.len());
        for (id, s) in &moves {
            maps.push((self.clip_map(id)?, *s));
        }
        for (om, s) in maps {
            om.insert("start", s.raw()).map_err(corrupt)?;
        }
        m.insert("track", track).map_err(corrupt)?;
        m.insert("start", p.raw()).map_err(corrupt)?;
        self.commit("Move clip");
        Ok(p)
    }

    /// Delete clips and close each gap: on every track, later clips move left
    /// by the length of the deleted clips before them. One undo step.
    pub fn ripple_delete_clips(&mut self, ids: &[String]) -> Result<()> {
        let view = self.view();
        if let Some(missing) = ids.iter().find(|id| view.clip(id).is_none()) {
            return Err(ProjectError::UnknownClip(missing.clone()));
        }
        let gone: HashSet<&str> = ids.iter().map(String::as_str).collect();
        let mut moves: Vec<(String, Flicks)> = Vec::new();
        for t in &view.tracks {
            let removed: Vec<(Flicks, Flicks)> = t
                .clips
                .iter()
                .filter(|o| gone.contains(o.id.as_str()))
                .map(|o| (o.end(), o.duration))
                .collect();
            if removed.is_empty() {
                continue;
            }
            for o in t.clips.iter().filter(|o| !gone.contains(o.id.as_str())) {
                let shift = removed
                    .iter()
                    .filter(|(end, _)| *end <= o.start)
                    .fold(Flicks::ZERO, |a, (_, d)| a + *d);
                if shift > Flicks::ZERO {
                    moves.push((o.id.clone(), o.start - shift));
                }
            }
        }
        for id in ids {
            self.clip_map(id)?;
        }
        let mut maps = Vec::with_capacity(moves.len());
        for (id, s) in &moves {
            maps.push((self.clip_map(id)?, *s));
        }
        let clips = self.doc.get_map("clips");
        for id in ids {
            clips.delete(id).map_err(corrupt)?;
        }
        for (m, s) in maps {
            m.insert("start", s.raw()).map_err(corrupt)?;
        }
        let shifts: Vec<(String, Flicks)> = moves
            .iter()
            .filter_map(|(id, s)| view.clip(id).map(|(_, c)| (id.clone(), *s - c.start)))
            .collect();
        self.follow_links(&view, &shifts, &gone)?;
        self.commit(if ids.len() == 1 {
            "Ripple delete"
        } else {
            "Ripple delete clips"
        });
        Ok(())
    }
}
