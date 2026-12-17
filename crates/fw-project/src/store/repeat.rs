//! Repeat a clip back to back until a time: loop a short shot, a pattern,
//! a background or a beat to fill a stretch of the timeline.

use fw_core::Flicks;

use super::{Project, ProjectError, Result, corrupt};

/// Most copies one repeat makes.
pub const REPEATS_MAX: usize = 500;

impl Project {
    /// Put copies of `clip` (every setting included) one after another
    /// right after it, until `until` or the next clip on its track,
    /// whichever comes first; the last copy is cut short to end there. One
    /// undo step "Repeat clip". Returns the copies' ids (empty when there
    /// is no room after the clip).
    pub fn repeat_clip(&mut self, clip: &str, until: Flicks) -> Result<Vec<String>> {
        let view = self.view();
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if t.flags.locked {
            return Err(ProjectError::TrackLocked(t.id.clone()));
        }
        let end = c.end();
        let next = t
            .clips
            .iter()
            .filter(|o| o.id != c.id && o.start >= end)
            .map(|o| o.start)
            .min();
        let limit = next.map_or(until, |n| n.min(until));
        if limit <= end || c.duration <= Flicks::ZERO {
            return Ok(Vec::new());
        }
        let span = (limit - end).raw();
        let dur = c.duration.raw();
        let full = usize::try_from(span / dur).unwrap_or(usize::MAX);
        // A leftover under a hundredth of the clip is not worth a sliver.
        let rest = span % dur;
        let rest = if rest * 100 >= dur { rest } else { 0 };
        let count = full + usize::from(rest > 0);
        if count > REPEATS_MAX {
            return Err(ProjectError::TooManyRepeats(REPEATS_MAX));
        }
        let track = t.id.clone();
        let (fade_in, fade_out) = (c.fade_in, c.fade_out);
        let items: Vec<(String, String, Flicks)> = (0..count)
            .map(|k| {
                let k = i64::try_from(k).unwrap_or(i64::MAX);
                (clip.to_string(), track.clone(), Flicks(end.raw() + k * dur))
            })
            .collect();
        // The gap up to `limit` is free by construction; the last copy is
        // pasted full length and cut short below, so skip the space check.
        let ids = self.paste_uncommitted(&items, false)?;
        // Copies butt straight onto each other: no dissolve between them.
        for id in &ids {
            self.clip_map(id)?.delete("dissolve").map_err(corrupt)?;
        }
        if rest > 0 {
            let last = ids.last().expect("count > 0");
            let d = Flicks(rest);
            let fi = fade_in.min(d);
            let fo = fade_out.min(d - fi);
            let m = self.clip_map(last)?;
            m.insert("duration", d.raw()).map_err(corrupt)?;
            m.insert("fade_in", fi.raw()).map_err(corrupt)?;
            m.insert("fade_out", fo.raw()).map_err(corrupt)?;
        }
        self.commit("Repeat clip");
        Ok(ids)
    }
}
