//! A picture's frame: rounded corners, a border and a drop shadow.

use super::{ClipFrame, Project, ProjectError, Result, TrackKind, corrupt};

impl Project {
    /// Give video clips `clips` the frame `frame` (rounded corners, border,
    /// shadow), or take it off with a plain frame. Titles and adjustment
    /// layers are skipped. One undo step named `label`; returns how many
    /// clips changed.
    pub fn set_clip_frames(
        &mut self,
        clips: &[String],
        frame: &ClipFrame,
        label: &str,
    ) -> Result<usize> {
        let frame = ClipFrame {
            border_color: frame.border_color.to_ascii_lowercase(),
            ..frame.clone()
        };
        if !frame.valid() {
            return Err(ProjectError::InvalidFrame);
        }
        let mut maps = Vec::new();
        for id in clips {
            let (track, c) = self.clip_one(id)?;
            if c.generated() || self.track_kind(&track)?.0 != TrackKind::Video {
                continue;
            }
            let want = (!frame.is_plain()).then(|| frame.clone());
            if c.frame.as_ref().filter(|f| !f.is_plain()) == want.as_ref() {
                continue;
            }
            maps.push((self.clip_map(id)?, want));
        }
        for (m, want) in &maps {
            match want {
                Some(f) => {
                    m.insert("frame", f.encode().as_str()).map_err(corrupt)?;
                }
                None => {
                    m.delete("frame").map_err(corrupt)?;
                }
            }
        }
        if !maps.is_empty() {
            self.commit(label);
        }
        Ok(maps.len())
    }

    /// Fill the frame around video clips `clips` with a blurred, enlarged
    /// copy of their picture (`on`), or leave it empty. Titles and
    /// adjustment layers are skipped. One undo step named `label`; returns
    /// how many clips changed.
    pub fn set_clips_blur_fill(
        &mut self,
        clips: &[String],
        on: bool,
        label: &str,
    ) -> Result<usize> {
        let mut maps = Vec::new();
        for id in clips {
            let (track, c) = self.clip_one(id)?;
            if c.generated() || c.blur_fill == on || self.track_kind(&track)?.0 != TrackKind::Video
            {
                continue;
            }
            maps.push(self.clip_map(id)?);
        }
        for m in &maps {
            if on {
                m.insert("blur_fill", true).map_err(corrupt)?;
            } else {
                m.delete("blur_fill").map_err(corrupt)?;
            }
        }
        if !maps.is_empty() {
            self.commit(label);
        }
        Ok(maps.len())
    }
}
