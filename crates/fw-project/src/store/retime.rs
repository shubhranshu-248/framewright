//! Retime: give several clips new places and lengths at once (cut to the beat).

use std::collections::HashMap;

use super::{Project, ProjectError, Result, corrupt};
use fw_core::Flicks;

impl Project {
    /// Give each listed clip a new start and length, keeping where its
    /// source starts. All clips change together as one undo step named
    /// `label`. Nothing changes if a clip is unknown, a length runs past its
    /// media, a track is locked, or any clip would overlap another.
    pub fn retime_clips(&mut self, items: &[(String, Flicks, Flicks)], label: &str) -> Result<()> {
        if items.is_empty() {
            return Ok(());
        }
        let view = self.view();
        let mut by_track: HashMap<String, Vec<(String, Flicks, Flicks)>> = HashMap::new();
        let mut seen: Vec<&str> = Vec::with_capacity(items.len());
        for (clip, start, duration) in items {
            if seen.contains(&clip.as_str()) {
                return Err(ProjectError::Overlap(clip.clone()));
            }
            seen.push(clip);
            let (t, c) = view
                .clip(clip)
                .ok_or_else(|| ProjectError::UnknownClip(clip.clone()))?;
            if t.flags.locked {
                return Err(ProjectError::TrackLocked(t.id.clone()));
            }
            if *start < Flicks::ZERO {
                return Err(ProjectError::NegativeStart);
            }
            self.check_span(&view, c, c.source_in, *duration)?;
            by_track
                .entry(t.id.clone())
                .or_default()
                .push((clip.clone(), *start, *duration));
        }
        for (track, moved) in &by_track {
            let t = view
                .tracks
                .iter()
                .find(|t| &t.id == track)
                .ok_or_else(|| ProjectError::UnknownTrack(track.clone()))?;
            let mut spans: Vec<(Flicks, Flicks, &str)> = t
                .clips
                .iter()
                .filter(|c| !moved.iter().any(|(id, _, _)| id == &c.id))
                .map(|c| (c.start, c.end(), c.id.as_str()))
                .collect();
            spans.extend(moved.iter().map(|(id, s, d)| (*s, *s + *d, id.as_str())));
            spans.sort_by_key(|s| s.0);
            for w in spans.windows(2) {
                if w[1].0 < w[0].1 {
                    return Err(ProjectError::Overlap(w[1].2.to_string()));
                }
            }
        }
        for (clip, start, duration) in items {
            let m = self.clip_map(clip)?;
            m.insert("start", start.raw()).map_err(corrupt)?;
            m.insert("duration", duration.raw()).map_err(corrupt)?;
        }
        self.commit(label);
        Ok(())
    }
}
