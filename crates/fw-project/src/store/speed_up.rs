//! Speed through pauses instead of cutting them (a quick, watchable pace
//! that keeps every moment).

use super::{Flicks, Project, ProjectError, Result, SPEED_MAX, SPEED_NORMAL, corrupt};

impl Project {
    /// Play the given timeline ranges (flicks) of `clip` `times` thousandths
    /// faster (2000 = twice as fast) and pull everything after them on the
    /// clip's track left, as one undo step named `label`. Returns the time
    /// saved. Ranges are clamped to the clip and overlaps merged.
    pub fn speed_up_ranges(
        &mut self,
        clip: &str,
        ranges: &[(Flicks, Flicks)],
        times: u32,
        label: &str,
    ) -> Result<Flicks> {
        let view = self.view();
        let (track, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        self.clip_map(clip)?;
        let fast = u64::from(c.speed) * u64::from(times) / u64::from(SPEED_NORMAL);
        if times <= SPEED_NORMAL || fast > u64::from(SPEED_MAX) || c.generated() || c.freeze {
            return Err(ProjectError::InvalidSpeed);
        }
        let fast = fast as u32;
        let (start, end) = (c.start, c.end());
        let mut cuts: Vec<(Flicks, Flicks)> = ranges
            .iter()
            .map(|&(a, b)| (a.max(start), b.min(end)))
            .filter(|(a, b)| a < b)
            .collect();
        cuts.sort();
        let mut merged: Vec<(Flicks, Flicks)> = Vec::with_capacity(cuts.len());
        for (a, b) in cuts {
            match merged.last_mut() {
                Some(last) if a <= last.1 => last.1 = last.1.max(b),
                _ => merged.push((a, b)),
            }
        }
        if merged.is_empty() {
            return Err(ProjectError::SplitOutside);
        }
        // Each range's new length keeps the same stretch of media.
        let shorter = |a: Flicks, b: Flicks| {
            Flicks(((b - a).raw() as i128 * i128::from(c.speed) / i128::from(fast)) as i64)
        };
        let saved_by: Vec<Flicks> = merged
            .iter()
            .map(|&(a, b)| (b - a) - shorter(a, b))
            .collect();
        if merged.iter().any(|&(a, b)| shorter(a, b) <= Flicks::ZERO) {
            return Err(ProjectError::EmptyClip);
        }
        // Its detached sound (or picture) speeds up the same way, so the two
        // stay in sync; matching pieces are linked to each other.
        let mut members: Vec<String> = vec![clip.to_string()];
        let mut tracks = vec![track];
        for (t, o) in Self::exact_partners(&view, c) {
            members.push(o.id.clone());
            tracks.push(t);
        }
        let mut moving: Vec<(String, Flicks)> = tracks
            .iter()
            .flat_map(|t| t.clips.iter().filter(|o| o.start >= end))
            .map(|o| (o.id.clone(), o.start))
            .collect();
        let later = moving.clone();
        let mut pieces: Vec<Vec<String>> = Vec::with_capacity(members.len());
        for m in &members {
            let mut mine = Vec::new();
            // Latest first, so the original id keeps the earliest piece and
            // earlier split points stay put.
            let mut piece_end = end;
            for &(a, b) in merged.iter().rev() {
                if b < piece_end {
                    let right = self.split_uncommitted(m, b)?;
                    moving.push((right.clone(), b));
                    mine.push(right);
                }
                let quick = if a > start {
                    self.split_uncommitted(m, a)?
                } else {
                    m.clone()
                };
                let qm = self.clip_map(&quick)?;
                qm.insert("speed", i64::from(fast)).map_err(corrupt)?;
                qm.insert("duration", shorter(a, b).raw())
                    .map_err(corrupt)?;
                if quick != *m {
                    moving.push((quick.clone(), a));
                    mine.push(quick);
                }
                piece_end = a;
            }
            pieces.push(mine);
        }
        if members.len() > 1 {
            for k in 0..pieces[0].len() {
                let fresh = self.new_id("lk");
                for mine in &pieces {
                    self.clip_map(&mine[k])?
                        .insert("link", fresh.as_str())
                        .map_err(corrupt)?;
                }
            }
        }
        let shift_of = |s: Flicks| {
            merged
                .iter()
                .zip(&saved_by)
                .filter(|((_, b), _)| *b <= s)
                .fold(Flicks::ZERO, |n, (_, d)| n + *d)
        };
        for (id, s) in moving {
            let shift = shift_of(s);
            if shift > Flicks::ZERO {
                self.clip_map(&id)?
                    .insert("start", (s - shift).raw())
                    .map_err(corrupt)?;
            }
        }
        let shifts: Vec<(String, Flicks)> = later
            .into_iter()
            .map(|(id, s)| (id, Flicks::ZERO - shift_of(s)))
            .filter(|(_, d)| *d != Flicks::ZERO)
            .collect();
        self.follow_links(&view, &shifts, &std::collections::HashSet::new())?;
        let saved = saved_by.iter().fold(Flicks::ZERO, |n, d| n + *d);
        self.commit(label);
        Ok(saved)
    }
}
