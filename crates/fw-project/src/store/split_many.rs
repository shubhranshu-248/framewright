//! Split several clips at one time as one undo step.

use fw_core::Flicks;

use super::{Project, ProjectError, Result, corrupt};

impl Project {
    /// Cut every clip in `clips` at timeline time `at` (S with clips on many
    /// tracks under the playhead), as one undo step. Each clip must exist,
    /// sit on an unlocked track and have `at` strictly inside it; if any
    /// does not, nothing changes. Repeated ids count once. Returns the new
    /// right-hand parts' ids, in the order given.
    pub fn split_clips(&mut self, clips: &[String], at: Flicks) -> Result<Vec<String>> {
        let ids = self.split_clips_uncommitted(clips, at)?;
        self.commit(if ids.len() == 1 {
            "Split clip"
        } else {
            "Split clips"
        });
        Ok(ids)
    }

    /// Cut every clip on an unlocked track at each of `times` (split at
    /// every marker), as one undo step "Split at markers". Times outside
    /// every clip are passed over; linked clips cut together stay linked in
    /// pairs. Returns how many cuts were made (0 changes nothing).
    pub fn split_at_times(&mut self, times: &[Flicks]) -> Result<usize> {
        let mut times: Vec<Flicks> = times
            .iter()
            .copied()
            .filter(|t| *t > Flicks::ZERO)
            .collect();
        times.sort();
        times.dedup();
        let mut cuts = 0;
        for at in times {
            let view = self.view();
            let under: Vec<String> = view
                .tracks
                .iter()
                .filter(|t| !t.flags.locked)
                .flat_map(|t| t.clips.iter())
                .filter(|c| c.start < at && at < c.end())
                .map(|c| c.id.clone())
                .collect();
            if !under.is_empty() {
                cuts += self.split_clips_uncommitted(&under, at)?.len();
            }
        }
        if cuts > 0 {
            self.commit("Split at markers");
        }
        Ok(cuts)
    }

    fn split_clips_uncommitted(&mut self, clips: &[String], at: Flicks) -> Result<Vec<String>> {
        let view = self.view();
        let mut todo: Vec<(&str, String)> = Vec::with_capacity(clips.len());
        for id in clips {
            if todo.iter().any(|(t, _)| *t == id.as_str()) {
                continue;
            }
            let (t, c) = view
                .clip(id)
                .ok_or_else(|| ProjectError::UnknownClip(id.clone()))?;
            if t.flags.locked {
                return Err(ProjectError::TrackLocked(t.id.clone()));
            }
            if at <= c.start || at >= c.end() {
                return Err(ProjectError::SplitOutside);
            }
            todo.push((id, c.link.clone()));
        }
        if todo.is_empty() {
            return Err(ProjectError::SplitOutside);
        }
        let mut ids = Vec::with_capacity(todo.len());
        for (id, _) in &todo {
            ids.push(self.split_uncommitted(id, at)?);
        }
        // Linked clips cut together: their right parts are linked as well,
        // in a group of their own (the left parts keep the old link).
        let mut done: Vec<&str> = Vec::new();
        for (i, (_, link)) in todo.iter().enumerate() {
            if link.is_empty() || done.contains(&link.as_str()) {
                continue;
            }
            done.push(link);
            let rights: Vec<usize> = (i..todo.len()).filter(|&j| todo[j].1 == *link).collect();
            if rights.len() < 2 {
                continue;
            }
            let fresh = self.new_id("lk");
            for j in rights {
                self.clip_map(&ids[j])?
                    .insert("link", fresh.as_str())
                    .map_err(corrupt)?;
            }
        }
        Ok(ids)
    }
}
