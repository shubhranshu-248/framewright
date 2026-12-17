//! Paste insert: paste clips at a time and push everything after it later,
//! instead of needing an empty stretch to paste into.

use fw_core::Flicks;

use super::{Project, ProjectError, Result, corrupt};

impl Project {
    /// Open a gap at `at` as long as the pasted clips reach past it (clips
    /// crossing `at` are cut there; on every unlocked track, clips from `at`
    /// on move later, and so do markers), then paste `items` (clip, track,
    /// start) into it. One undo step "Paste insert". Returns the new ids.
    pub fn paste_insert(
        &mut self,
        items: &[(String, String, Flicks)],
        at: Flicks,
    ) -> Result<Vec<String>> {
        if items.is_empty() || at < Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        let view = self.view();
        let mut end = at;
        for (clip, _, start) in items {
            let (_, c) = view
                .clip(clip)
                .ok_or_else(|| ProjectError::UnknownClip(clip.clone()))?;
            if *start < at {
                return Err(ProjectError::NegativeStart);
            }
            end = end.max(*start + c.duration);
        }
        let span = end - at;
        if span <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        for (_, track, _) in items {
            if view.track(track).is_some_and(|t| t.flags.locked) {
                return Err(ProjectError::TrackLocked(track.clone()));
            }
        }
        // Copy first, so cutting a source clip at `at` can't shorten its copy;
        // the copies sit where they will end up and are left alone below.
        let ids = self.paste_uncommitted(items, false)?;
        let new: std::collections::HashSet<&str> = ids.iter().map(String::as_str).collect();
        self.open_gap(at, span, &new)?;
        self.commit("Paste insert");
        Ok(ids)
    }

    /// Make `span` of room at `at`: on every unlocked track, clips crossing
    /// `at` are cut there and clips from `at` on move later by `span`, and
    /// markers from `at` on move too. Clips in `skip` stay where they are.
    pub(super) fn open_gap(
        &mut self,
        at: Flicks,
        span: Flicks,
        skip: &std::collections::HashSet<&str>,
    ) -> Result<()> {
        let view = self.view();
        let tracks: Vec<String> = view
            .tracks
            .iter()
            .filter(|t| !t.flags.locked)
            .map(|t| t.id.clone())
            .collect();
        for track in &tracks {
            let crossing: Vec<String> = self
                .view()
                .track(track)
                .map(|t| {
                    t.clips
                        .iter()
                        .filter(|c| !skip.contains(c.id.as_str()) && c.start < at && at < c.end())
                        .map(|c| c.id.clone())
                        .collect()
                })
                .unwrap_or_default();
            for id in crossing {
                self.split_uncommitted(&id, at)?;
            }
            let later: Vec<(String, Flicks)> = self
                .view()
                .track(track)
                .map(|t| {
                    t.clips
                        .iter()
                        .filter(|c| !skip.contains(c.id.as_str()) && c.start >= at)
                        .map(|c| (c.id.clone(), c.start + span))
                        .collect()
                })
                .unwrap_or_default();
            for (id, s) in later {
                self.clip_map(&id)?
                    .insert("start", s.raw())
                    .map_err(corrupt)?;
            }
        }
        let markers = self.doc.get_map("markers");
        for id in markers.keys() {
            let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) = markers.get(&id)
            else {
                continue;
            };
            if let Some(loro::ValueOrContainer::Value(loro::LoroValue::I64(v))) = m.get("at")
                && Flicks(v) >= at
            {
                m.insert("at", (Flicks(v) + span).raw()).map_err(corrupt)?;
            }
        }
        Ok(())
    }
}
