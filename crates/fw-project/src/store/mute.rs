//! Mute a clip's sound and bring it back, keeping the picture.

use super::{Project, Result, corrupt};

impl Project {
    /// Mute every clip in `clips` (or unmute them): the sound is off but
    /// the clip keeps its volume, fades and keys for when it comes back.
    /// One undo step; returns how many clips changed.
    pub fn set_clips_muted(&mut self, clips: &[String], muted: bool) -> Result<usize> {
        let mut n = 0;
        for id in clips {
            let (_, c) = self.clip_one(id)?;
            if c.muted == muted {
                continue;
            }
            let m = self.clip_map(id)?;
            if muted {
                m.insert("muted", true).map_err(corrupt)?;
            } else {
                m.delete("muted").map_err(corrupt)?;
            }
            n += 1;
        }
        if n > 0 {
            self.commit(if muted { "Mute clips" } else { "Unmute clips" });
        }
        Ok(n)
    }
}
