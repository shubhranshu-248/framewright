//! Lift and extract: take a stretch of time out of every unlocked track.

use fw_core::Flicks;

use super::{Project, ProjectError, Result, corrupt};

impl Project {
    /// Remove everything between timeline times `from` and `to` on every
    /// unlocked track, cutting clips that cross either edge. A lift leaves
    /// the gap; an extract (`close_gap`) moves everything after it left by
    /// its length. One undo step. Returns how many clips were touched.
    pub fn remove_range(&mut self, from: Flicks, to: Flicks, close_gap: bool) -> Result<usize> {
        if from < Flicks::ZERO || to <= from {
            return Err(ProjectError::EmptyClip);
        }
        let view = self.view();
        let tracks: Vec<String> = view
            .tracks
            .iter()
            .filter(|t| !t.flags.locked)
            .map(|t| t.id.clone())
            .collect();
        let mut touched = 0;
        for track in &tracks {
            let crossing: Vec<(String, Flicks, Flicks)> = view
                .track(track)
                .map(|t| {
                    t.clips
                        .iter()
                        .filter(|c| c.start < to && c.end() > from)
                        .map(|c| (c.id.clone(), c.start, c.end()))
                        .collect()
                })
                .unwrap_or_default();
            for (id, start, end) in crossing {
                touched += 1;
                // Cut off what runs past the range, then what comes before it;
                // the piece left in the middle goes.
                if start < to && to < end {
                    self.split_uncommitted(&id, to)?;
                }
                let middle = if start < from && from < end {
                    self.split_uncommitted(&id, from)?
                } else {
                    id
                };
                self.doc.get_map("clips").delete(&middle).map_err(corrupt)?;
            }
            if close_gap {
                let len = to - from;
                let later: Vec<(String, Flicks)> = self
                    .view()
                    .track(track)
                    .map(|t| {
                        t.clips
                            .iter()
                            .filter(|c| c.start >= to)
                            .map(|c| (c.id.clone(), c.start - len))
                            .collect()
                    })
                    .unwrap_or_default();
                for (id, s) in later {
                    self.clip_map(&id)?
                        .insert("start", s.raw())
                        .map_err(corrupt)?;
                }
            }
        }
        self.commit(if close_gap { "Extract" } else { "Lift" });
        Ok(touched)
    }
}
