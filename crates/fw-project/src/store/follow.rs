//! Titles that follow a tracked object.

use super::{Project, ProjectError, Result, corrupt};

impl Project {
    /// Make title clip `clip` move with the mask of video clip `target`
    /// (a tracked mask makes it follow the object), or stop following with
    /// an empty `target`. One undo step.
    pub fn set_clip_follow(&mut self, clip: &str, target: &str) -> Result<()> {
        let (_, c) = self.clip_one(clip)?;
        if c.title.is_none() {
            return Err(ProjectError::CannotFollow);
        }
        if !target.is_empty() {
            let (_, t) = self.clip_one(target)?;
            if t.generated() || t.mask.is_none() || target == clip {
                return Err(ProjectError::CannotFollow);
            }
        }
        if c.follow == target {
            return Ok(());
        }
        let m = self.clip_map(clip)?;
        if target.is_empty() {
            m.delete("follow").map_err(corrupt)?;
            self.commit("Stop following");
        } else {
            m.insert("follow", target).map_err(corrupt)?;
            self.commit("Follow object");
        }
        Ok(())
    }
}
