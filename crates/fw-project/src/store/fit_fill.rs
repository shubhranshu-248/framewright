//! Fit to fill: change a clip's speed so the media it shows exactly fills a
//! stretch of the timeline (the gap up to the next clip, or a set length),
//! without moving anything else.

use super::{Flicks, Project, ProjectError, Result, SPEED_MAX, SPEED_MIN, SPEED_NORMAL, corrupt};

impl Project {
    /// Speed `clip` up or down so it lasts exactly `length` from where it
    /// starts, showing the same media. Nothing else moves; the clip must
    /// not run into the next one. One undo step named "Fit to fill".
    /// Returns the new speed (thousandths).
    pub fn fit_to_fill(&mut self, clip: &str, length: Flicks) -> Result<u32> {
        let view = self.view();
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if c.generated() || c.freeze || length <= Flicks::ZERO {
            return Err(ProjectError::InvalidSpeed);
        }
        let span = c.source_span(c.duration);
        // Nearest speed, so fitting again does not drift; rounded down
        // instead when that would ask for media past the end of the file.
        let exact = i128::from(span.raw()) * i128::from(SPEED_NORMAL);
        let len = i128::from(length.raw());
        let mut speed = (exact + len / 2) / len;
        if let Some(info) = view.media(&c.media) {
            let wants = |s: i128| c.source_in.raw() as i128 + len * s / i128::from(SPEED_NORMAL);
            if !c.reversed && wants(speed) > i128::from(info.duration.raw()) {
                speed = exact / len;
            }
        }
        let speed = u32::try_from(speed).map_err(|_| ProjectError::InvalidSpeed)?;
        if !(SPEED_MIN..=SPEED_MAX).contains(&speed) {
            return Err(ProjectError::InvalidSpeed);
        }
        if let Some(o) = t
            .clips
            .iter()
            .find(|o| o.id != c.id && c.start < o.end() && o.start < c.start + length)
        {
            return Err(ProjectError::Overlap(o.id.clone()));
        }
        let m = self.clip_map(clip)?;
        m.insert("speed", i64::from(speed)).map_err(corrupt)?;
        m.insert("duration", length.raw()).map_err(corrupt)?;
        self.commit("Fit to fill");
        Ok(speed)
    }
}
