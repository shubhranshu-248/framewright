//! Split several clips at one time as one undo step.

use fw_core::Flicks;

use super::{Project, ProjectError, Result};

impl Project {
    /// Cut every clip in `clips` at timeline time `at` (S with clips on many
    /// tracks under the playhead), as one undo step. Each clip must exist,
    /// sit on an unlocked track and have `at` strictly inside it; if any
    /// does not, nothing changes. Repeated ids count once. Returns the new
    /// right-hand parts' ids, in the order given.
    pub fn split_clips(&mut self, clips: &[String], at: Flicks) -> Result<Vec<String>> {
        let view = self.view();
        let mut todo: Vec<&str> = Vec::with_capacity(clips.len());
        for id in clips {
            if todo.contains(&id.as_str()) {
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
            todo.push(id);
        }
        if todo.is_empty() {
            return Err(ProjectError::SplitOutside);
        }
        let mut ids = Vec::with_capacity(todo.len());
        for id in todo {
            ids.push(self.split_uncommitted(id, at)?);
        }
        self.commit(if ids.len() == 1 {
            "Split clip"
        } else {
            "Split clips"
        });
        Ok(ids)
    }
}
