//! Switch clips off and on: an off clip stays on the timeline, in place,
//! but is not seen, heard or exported (like trying a cut without losing it).

use super::{Project, Result, corrupt};

impl Project {
    /// Switch every clip in `clips` off (`disabled`) or back on. One undo
    /// step; returns how many clips changed.
    pub fn set_clips_disabled(&mut self, clips: &[String], disabled: bool) -> Result<usize> {
        let mut n = 0;
        for id in clips {
            let (_, c) = self.clip_one(id)?;
            if c.disabled == disabled {
                continue;
            }
            let m = self.clip_map(id)?;
            if disabled {
                m.insert("disabled", true).map_err(corrupt)?;
            } else {
                m.delete("disabled").map_err(corrupt)?;
            }
            n += 1;
        }
        if n > 0 {
            self.commit(if disabled {
                "Switch clips off"
            } else {
                "Switch clips on"
            });
        }
        Ok(n)
    }
}
