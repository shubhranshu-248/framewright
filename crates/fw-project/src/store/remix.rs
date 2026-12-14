//! Fit music to a length: a clip replaced by pieces of its own media, one after
//! another, joined with short fades (a beat-matched cut or loop).

use super::{Flicks, Project, ProjectError, Result, SPEED_NORMAL, corrupt};

impl Project {
    /// Replace `clip` by `pieces` (media in-point, length) played back to back
    /// from the clip's start, keeping its settings. Joins get `join_fade` each
    /// side; the last piece fades out over at least `end_fade`. One undo step
    /// named `label`; returns the pieces' ids in order (the first keeps the
    /// clip's id).
    pub fn remix_clip(
        &mut self,
        clip: &str,
        pieces: &[(Flicks, Flicks)],
        join_fade: Flicks,
        end_fade: Flicks,
        label: &str,
    ) -> Result<Vec<String>> {
        let (track, c) = self.clip_one(clip)?;
        if pieces.is_empty()
            || pieces
                .iter()
                .any(|&(i, d)| d <= Flicks::ZERO || i < Flicks::ZERO)
        {
            return Err(ProjectError::EmptyClip);
        }
        if c.speed != SPEED_NORMAL || c.reversed || c.freeze || c.generated() {
            return Err(ProjectError::SplitOutside);
        }
        let total = pieces.iter().fold(Flicks::ZERO, |n, &(_, d)| n + d);
        let end = c.start + total;
        let view = self.view();
        if let Some(t) = view.tracks.iter().find(|t| t.id == track)
            && let Some(o) = t
                .clips
                .iter()
                .find(|o| o.id != c.id && o.start < end && o.end() > c.start)
        {
            return Err(ProjectError::Overlap(o.id.clone()));
        }
        // Split off a part per extra piece (each copies the clip's settings),
        // then give every part its piece.
        let n = pieces.len();
        if c.duration.raw() <= n as i64 {
            return Err(ProjectError::EmptyClip);
        }
        let mut ids = vec![clip.to_string()];
        for k in (1..n).rev() {
            ids.push(self.split_uncommitted(clip, c.start + Flicks(k as i64))?);
        }
        ids[1..].reverse();
        let mut at = c.start;
        for (k, (id, &(source_in, duration))) in ids.iter().zip(pieces).enumerate() {
            let m = self.clip_map(id)?;
            m.insert("start", at.raw()).map_err(corrupt)?;
            m.insert("source_in", source_in.raw()).map_err(corrupt)?;
            m.insert("duration", duration.raw()).map_err(corrupt)?;
            let half = Flicks(duration.raw() / 2);
            let fade_in = if k == 0 { c.fade_in } else { join_fade };
            let fade_out = if k + 1 == n {
                end_fade.max(c.fade_out)
            } else {
                join_fade
            };
            m.insert("fade_in", fade_in.min(half).raw())
                .map_err(corrupt)?;
            m.insert("fade_out", fade_out.min(half).raw())
                .map_err(corrupt)?;
            if k > 0 {
                m.delete("dissolve").map_err(corrupt)?;
            }
            at = at + duration;
        }
        self.commit(label);
        Ok(ids)
    }
}
