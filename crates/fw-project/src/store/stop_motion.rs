//! Stop motion: a clip stepped to a low picture rate.

use super::{Project, ProjectError, Result, corrupt};
use crate::model::STOP_MOTION_RATES;

impl Project {
    /// Step every clip in `clips` to `fps` pictures a second (6, 8, 12 or
    /// 15), or make them smooth again with 0. Titles, adjustment layers and
    /// sound are skipped. One undo step; returns how many clips changed.
    pub fn set_clips_stop_motion(&mut self, clips: &[String], fps: u8) -> Result<usize> {
        if fps != 0 && !STOP_MOTION_RATES.contains(&fps) {
            return Err(ProjectError::InvalidStopMotion(fps));
        }
        let mut n = 0;
        for id in clips {
            let (_, c) = self.clip_one(id)?;
            if c.title.is_some() || c.adjustment || c.stop_fps == fps {
                continue;
            }
            let m = self.clip_map(id)?;
            if fps == 0 {
                m.delete("stop_fps").map_err(corrupt)?;
            } else {
                m.insert("stop_fps", i64::from(fps)).map_err(corrupt)?;
            }
            n += 1;
        }
        if n > 0 {
            self.commit(if fps == 0 {
                "Smooth motion"
            } else {
                "Stop motion"
            });
        }
        Ok(n)
    }
}
