//! Lift and extract: take a stretch of time out of every unlocked track.

use fw_core::Flicks;

use super::{Project, ProjectError, Result, corrupt, write_title};
use crate::model::{ClipView, TitleStyle};

const FLICKS_PER_MS: i64 = fw_core::time::FLICKS_PER_SECOND / 1000;

impl Project {
    /// Remove everything between timeline times `from` and `to` on every
    /// unlocked track, cutting clips that cross either edge. A lift leaves
    /// the gap; an extract (`close_gap`) moves everything after it left by
    /// its length. One undo step. Returns how many clips were touched.
    pub fn remove_range(&mut self, from: Flicks, to: Flicks, close_gap: bool) -> Result<usize> {
        if from < Flicks::ZERO || to <= from {
            return Err(ProjectError::EmptyClip);
        }
        let touched = self.remove_range_uncommitted(from, to, close_gap)?;
        self.commit(if close_gap { "Extract" } else { "Lift" });
        Ok(touched)
    }

    /// Extract several stretches at once (cutting words out of a
    /// transcript): overlapping ones are merged, and everything after each
    /// closes up. Captions with timed words lose the words inside a stretch
    /// and keep the rest in step instead of being cut in two. One undo
    /// step named `label`. Returns the total time removed.
    pub fn remove_ranges(&mut self, ranges: &[(Flicks, Flicks)], label: &str) -> Result<Flicks> {
        let mut rs: Vec<(Flicks, Flicks)> = ranges.to_vec();
        if rs.is_empty() || rs.iter().any(|(a, b)| *a < Flicks::ZERO || b <= a) {
            return Err(ProjectError::EmptyClip);
        }
        rs.sort();
        let mut merged: Vec<(Flicks, Flicks)> = Vec::new();
        for (a, b) in rs {
            match merged.last_mut() {
                Some(last) if a <= last.1 => last.1 = last.1.max(b),
                _ => merged.push((a, b)),
            }
        }
        let mut total = Flicks::ZERO;
        // Latest first, so the earlier stretches stay where they were.
        for (a, b) in merged.into_iter().rev() {
            self.remove_range_uncommitted(a, b, true)?;
            total = total + (b - a);
        }
        self.commit(label);
        Ok(total)
    }

    fn remove_range_uncommitted(
        &mut self,
        from: Flicks,
        to: Flicks,
        close_gap: bool,
    ) -> Result<usize> {
        let view = self.view();
        let tracks: Vec<String> = view
            .tracks
            .iter()
            .filter(|t| !t.flags.locked)
            .map(|t| t.id.clone())
            .collect();
        let mut touched = 0;
        for track in &tracks {
            let crossing: Vec<ClipView> = view
                .track(track)
                .map(|t| {
                    t.clips
                        .iter()
                        .filter(|c| c.start < to && c.end() > from)
                        .cloned()
                        .collect()
                })
                .unwrap_or_default();
            for c in crossing {
                touched += 1;
                if close_gap && self.shrink_timed_title(&c, from, to)? {
                    continue;
                }
                let (id, start, end) = (c.id.clone(), c.start, c.end());
                // Cut off what runs past the range, then what comes before it;
                // the piece left in the middle goes.
                if start < to && to < end {
                    self.split_uncommitted(&id, to)?;
                }
                let middle = if start < from && from < end {
                    self.split_uncommitted(&id, from)?
                } else {
                    id
                };
                self.doc.get_map("clips").delete(&middle).map_err(corrupt)?;
            }
            if close_gap {
                let len = to - from;
                let later: Vec<(String, Flicks)> = self
                    .view()
                    .track(track)
                    .map(|t| {
                        t.clips
                            .iter()
                            .filter(|c| c.start >= to)
                            .map(|c| (c.id.clone(), c.start - len))
                            .collect()
                    })
                    .unwrap_or_default();
                for (id, s) in later {
                    self.clip_map(&id)?
                        .insert("start", s.raw())
                        .map_err(corrupt)?;
                }
            }
        }
        if close_gap {
            self.close_up_markers(from, to)?;
        }
        Ok(touched)
    }

    /// Markers follow an extract like the clips do: those after the
    /// stretch move left by its length, those inside it land on its start,
    /// so chapters stay on the moments they name.
    fn close_up_markers(&mut self, from: Flicks, to: Flicks) -> Result<()> {
        let len = to - from;
        let markers = self.doc.get_map("markers");
        for id in markers.keys() {
            let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) = markers.get(&id)
            else {
                continue;
            };
            let at = match m.get("at") {
                Some(loro::ValueOrContainer::Value(loro::LoroValue::I64(v))) => Flicks(v),
                _ => continue,
            };
            let moved = if at >= to {
                at - len
            } else if at > from {
                from
            } else {
                continue;
            };
            m.insert("at", moved.raw()).map_err(corrupt)?;
        }
        Ok(())
    }

    /// A caption with timed words crossing an extracted stretch: drop the
    /// words said inside it and close up the rest, keeping one clip.
    /// Returns false for any other clip (it is cut as usual).
    fn shrink_timed_title(&mut self, c: &ClipView, from: Flicks, to: Flicks) -> Result<bool> {
        let Some(t) = &c.title else { return Ok(false) };
        let lines: Vec<Vec<&str>> = t
            .text
            .lines()
            .map(|l| l.split_whitespace().collect())
            .collect();
        let count: usize = lines.iter().map(Vec::len).sum();
        if t.words.is_empty() || t.words.len() != count {
            return Ok(false);
        }
        let len = to - from;
        // Where a time lands once the stretch is gone.
        let land = |x: Flicks| {
            if x < from {
                x
            } else if x >= to {
                x - len
            } else {
                from
            }
        };
        let ms = |x: Flicks| u32::try_from(x.raw().max(0) / FLICKS_PER_MS).unwrap_or(u32::MAX);
        let start = land(c.start);
        let end = land(c.end());
        let mut kept_lines: Vec<String> = Vec::new();
        let mut words: Vec<(u32, u32)> = Vec::new();
        let mut i = 0;
        for line in &lines {
            let mut kept: Vec<&str> = Vec::new();
            for w in line {
                let (ws, we) = t.words[i];
                i += 1;
                let a = c.start + Flicks(i64::from(ws) * FLICKS_PER_MS);
                let b = c.start + Flicks(i64::from(we) * FLICKS_PER_MS);
                let mid = Flicks((a.raw() + b.raw()) / 2);
                if mid >= from && mid < to {
                    continue;
                }
                kept.push(w);
                let rel = |x: Flicks| ms(land(x) - start);
                words.push((rel(a), rel(b)));
            }
            if !kept.is_empty() {
                kept_lines.push(kept.join(" "));
            }
        }
        let m = self.clip_map(&c.id)?;
        if words.is_empty() || end <= start {
            self.doc.get_map("clips").delete(&c.id).map_err(corrupt)?;
            return Ok(true);
        }
        m.insert("start", start.raw()).map_err(corrupt)?;
        m.insert("duration", (end - start).raw()).map_err(corrupt)?;
        let next = TitleStyle {
            text: kept_lines.join("\n"),
            words,
            ..t.clone()
        };
        write_title(&m, &next)?;
        Ok(true)
    }
}
