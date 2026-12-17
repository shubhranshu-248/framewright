//! Insert and overwrite from the source viewer: the two classic ways to put
//! a marked part of a file at the playhead when something is already there.

use fw_core::Flicks;

use super::{Project, ProjectError, Result, check_kind, check_range, corrupt};

impl Project {
    /// Put `source_in..source_in + duration` of `media` on `track` at `at`.
    ///
    /// - Insert (`overwrite` false): everything from `at` on, on every
    ///   unlocked track, moves later by `duration` (clips under `at` are cut
    ///   there), so nothing is covered.
    /// - Overwrite: only `track` changes; whatever lies under the new clip
    ///   is cut away and replaced, and the rest of the edit stays put.
    ///
    /// One undo step. Returns the new clip's id.
    pub fn place_source(
        &mut self,
        track: &str,
        media: &str,
        at: Flicks,
        source_in: Flicks,
        duration: Flicks,
        overwrite: bool,
    ) -> Result<String> {
        if at < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        if duration <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        // Check everything before cutting anything.
        let (kind, locked) = self.track_kind(track)?;
        if locked {
            return Err(ProjectError::TrackLocked(track.to_string()));
        }
        let info = self
            .media_one(media)
            .ok_or_else(|| ProjectError::UnknownMedia(media.to_string()))?;
        check_kind(kind, &info)?;
        if !info.still {
            check_range(&info, source_in, duration)?;
        }
        if overwrite {
            self.clear_on_track(track, at, at + duration)?;
        } else {
            self.open_gap(at, duration, &std::collections::HashSet::new())?;
        }
        let (id, name) = self.put_clip(track, media, at, source_in, duration)?;
        self.commit(&format!(
            "{} {name}",
            if overwrite {
                "Overwrite with"
            } else {
                "Insert"
            }
        ));
        Ok(id)
    }

    /// Empty `from..to` on one track: clips crossing an edge are cut there
    /// and the pieces inside are deleted.
    fn clear_on_track(&mut self, track: &str, from: Flicks, to: Flicks) -> Result<()> {
        let crossing: Vec<(String, Flicks, Flicks)> = self
            .view()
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
        Ok(())
    }
}
