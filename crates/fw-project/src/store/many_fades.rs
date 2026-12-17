//! Set the fades of several clips as one undo step.

use fw_core::Flicks;

use super::{Project, ProjectError, Result, corrupt};

impl Project {
    /// Set fade-in and fade-out on many clips (clip, in, out) as one undo
    /// step. Each pair must be non-negative and fit inside its clip, and
    /// each clip must sit on an unlocked track; if any does not, nothing
    /// changes.
    pub fn set_many_fades(&mut self, items: &[(String, Flicks, Flicks)]) -> Result<()> {
        if items.is_empty() {
            return Ok(());
        }
        let view = self.view();
        let mut maps = Vec::with_capacity(items.len());
        for (clip, fade_in, fade_out) in items {
            let (_, c) = view
                .clip(clip)
                .ok_or_else(|| ProjectError::UnknownClip(clip.clone()))?;
            if *fade_in < Flicks::ZERO
                || *fade_out < Flicks::ZERO
                || *fade_in + *fade_out > c.duration
            {
                return Err(ProjectError::InvalidFade);
            }
            maps.push((self.clip_map(clip)?, *fade_in, *fade_out));
        }
        for (m, fade_in, fade_out) in maps {
            m.insert("fade_in", fade_in.raw()).map_err(corrupt)?;
            m.insert("fade_out", fade_out.raw()).map_err(corrupt)?;
        }
        self.commit("Fades");
        Ok(())
    }
}
