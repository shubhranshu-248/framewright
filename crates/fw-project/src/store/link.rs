//! Link clips so they are selected and moved together, and unlink them.

use super::{Project, ProjectError, Result, corrupt};

impl Project {
    /// Link `clips` (two or more, on unlocked tracks) into one group: any
    /// links they had are replaced. One undo step; returns the link id.
    pub fn link_clips(&mut self, clips: &[String]) -> Result<String> {
        let view = self.view();
        let mut ids: Vec<&str> = Vec::with_capacity(clips.len());
        for id in clips {
            let (t, _) = view
                .clip(id)
                .ok_or_else(|| ProjectError::UnknownClip(id.clone()))?;
            if t.flags.locked {
                return Err(ProjectError::TrackLocked(t.id.clone()));
            }
            if !ids.contains(&id.as_str()) {
                ids.push(id);
            }
        }
        if ids.len() < 2 {
            return Err(ProjectError::CannotLink);
        }
        let link = self.new_id("lk");
        for id in ids {
            self.clip_map(id)?
                .insert("link", link.as_str())
                .map_err(corrupt)?;
        }
        self.commit("Link clips");
        Ok(link)
    }

    /// Unlink `clips` and every clip linked to any of them. One undo step;
    /// returns how many clips changed (0 when none was linked).
    pub fn unlink_clips(&mut self, clips: &[String]) -> Result<usize> {
        let view = self.view();
        let mut links: Vec<String> = Vec::new();
        for id in clips {
            let (_, c) = view
                .clip(id)
                .ok_or_else(|| ProjectError::UnknownClip(id.clone()))?;
            if !c.link.is_empty() && !links.contains(&c.link) {
                links.push(c.link.clone());
            }
        }
        let mut n = 0;
        for t in &view.tracks {
            for c in &t.clips {
                if !c.link.is_empty() && links.contains(&c.link) {
                    self.clip_map(&c.id)?.delete("link").map_err(corrupt)?;
                    n += 1;
                }
            }
        }
        if n > 0 {
            self.commit("Unlink clips");
        }
        Ok(n)
    }
}
