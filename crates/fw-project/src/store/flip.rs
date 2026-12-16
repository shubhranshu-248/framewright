//! Mirror a clip's picture: left to right, upside down, or both.

use super::{Project, Result, corrupt};
use crate::model::TrackKind;

impl Project {
    /// Set the mirroring of every clip in `clips`: bit 1 flips left to right,
    /// bit 2 upside down (so 0 is as shot and 3 is both). Sound clips are
    /// skipped. One undo step; returns how many clips changed.
    pub fn set_clips_flip(&mut self, clips: &[String], flip: u8) -> Result<usize> {
        let flip = flip & 3;
        let mut n = 0;
        for id in clips {
            let (track, c) = self.clip_one(id)?;
            if c.flip == flip || c.title.is_some() || self.track_kind(&track)?.0 != TrackKind::Video
            {
                continue;
            }
            let m = self.clip_map(id)?;
            if flip == 0 {
                m.delete("flip").map_err(corrupt)?;
            } else {
                m.insert("flip", i64::from(flip)).map_err(corrupt)?;
            }
            n += 1;
        }
        if n > 0 {
            self.commit("Flip");
        }
        Ok(n)
    }
}
