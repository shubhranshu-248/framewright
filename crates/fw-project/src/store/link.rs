//! Link clips so they are selected and moved together, and unlink them.

use std::collections::{HashMap, HashSet};

use fw_core::Flicks;

use super::{Project, ProjectError, Result, corrupt};
use crate::model::{ClipView, ProjectView, TrackView};

impl Project {
    /// Link `clips` (two or more, on unlocked tracks) into one group: any
    /// links they had are replaced. One undo step; returns the link id.
    pub fn link_clips(&mut self, clips: &[String]) -> Result<String> {
        let view = self.view();
        let mut ids: Vec<&str> = Vec::with_capacity(clips.len());
        for id in clips {
            let (t, _) = view
                .clip(id)
                .ok_or_else(|| ProjectError::UnknownClip(id.clone()))?;
            if t.flags.locked {
                return Err(ProjectError::TrackLocked(t.id.clone()));
            }
            if !ids.contains(&id.as_str()) {
                ids.push(id);
            }
        }
        if ids.len() < 2 {
            return Err(ProjectError::CannotLink);
        }
        let link = self.new_id("lk");
        for id in ids {
            self.clip_map(id)?
                .insert("link", link.as_str())
                .map_err(corrupt)?;
        }
        self.commit("Link clips");
        Ok(link)
    }

    /// Unlink `clips` and every clip linked to any of them. One undo step;
    /// returns how many clips changed (0 when none was linked).
    pub fn unlink_clips(&mut self, clips: &[String]) -> Result<usize> {
        let view = self.view();
        let mut links: Vec<String> = Vec::new();
        for id in clips {
            let (_, c) = view
                .clip(id)
                .ok_or_else(|| ProjectError::UnknownClip(id.clone()))?;
            if !c.link.is_empty() && !links.contains(&c.link) {
                links.push(c.link.clone());
            }
        }
        let mut n = 0;
        for t in &view.tracks {
            for c in &t.clips {
                if !c.link.is_empty() && links.contains(&c.link) {
                    self.clip_map(&c.id)?.delete("link").map_err(corrupt)?;
                    n += 1;
                }
            }
        }
        if n > 0 {
            self.commit("Unlink clips");
        }
        Ok(n)
    }
}

impl Project {
    /// After a ripple edit shifted clips along their tracks (`shifts`: clip,
    /// how far; `before` is the view before the edit; `gone` were deleted),
    /// shift each clip linked to a shifted one by the same amount, so a
    /// picture and its detached sound stay in sync. A partner that is
    /// shifted already, deleted, on a locked track, or would land on another
    /// clip stays where it is (the timeline then shows it out of sync).
    /// Uncommitted; returns how many partners moved.
    pub(super) fn follow_links(
        &mut self,
        before: &ProjectView,
        shifts: &[(String, Flicks)],
        gone: &HashSet<&str>,
    ) -> Result<usize> {
        let by_id: HashMap<&str, Flicks> = shifts.iter().map(|(id, d)| (id.as_str(), *d)).collect();
        let mut cand: Vec<(String, String, Flicks, Flicks)> = Vec::new();
        for (id, d) in shifts {
            let Some((_, c)) = before.clip(id) else {
                continue;
            };
            if c.link.is_empty() {
                continue;
            }
            for t in &before.tracks {
                for o in &t.clips {
                    if o.link == c.link
                        && !by_id.contains_key(o.id.as_str())
                        && !gone.contains(o.id.as_str())
                        && !cand.iter().any(|(p, ..)| *p == o.id)
                    {
                        cand.push((o.id.clone(), t.id.clone(), o.start + *d, o.duration));
                    }
                }
            }
        }
        let final_start = |o: &ClipView, cand: &[(String, String, Flicks, Flicks)]| -> Flicks {
            if let Some(d) = by_id.get(o.id.as_str()) {
                return o.start + *d;
            }
            cand.iter()
                .find(|(p, ..)| *p == o.id)
                .map_or(o.start, |(_, _, s, _)| *s)
        };
        let mut n = 0;
        for (pid, tid, start, dur) in &cand {
            let Some(t) = before.track(tid) else { continue };
            if t.flags.locked || *start < Flicks::ZERO {
                continue;
            }
            let end = *start + *dur;
            let blocked = t.clips.iter().any(|o| {
                o.id != *pid && !gone.contains(o.id.as_str()) && {
                    let s = final_start(o, &cand);
                    s < end && *start < s + o.duration
                }
            });
            if blocked {
                continue;
            }
            self.clip_map(pid)?
                .insert("start", start.raw())
                .map_err(corrupt)?;
            n += 1;
        }
        Ok(n)
    }
}

impl Project {
    /// Clips linked to `c` on other unlocked tracks (one per track) that
    /// play exactly the same stretch of the same file in sync with it: its
    /// detached sound, or the picture of a sound clip. Edits that change
    /// what a clip plays (speed, pauses cut out) apply to them as well.
    pub(super) fn exact_partners<'v>(
        view: &'v ProjectView,
        c: &ClipView,
    ) -> Vec<(&'v TrackView, &'v ClipView)> {
        let mut out: Vec<(&TrackView, &ClipView)> = Vec::new();
        if c.link.is_empty() {
            return out;
        }
        let own = view.clip(&c.id).map(|(t, _)| t.id.clone());
        for t in &view.tracks {
            if t.flags.locked || own.as_deref() == Some(t.id.as_str()) {
                continue;
            }
            if let Some(o) = t.clips.iter().find(|o| {
                o.id != c.id
                    && o.link == c.link
                    && o.media == c.media
                    && o.start == c.start
                    && o.duration == c.duration
                    && o.source_in == c.source_in
                    && o.speed == c.speed
                    && o.reversed == c.reversed
            }) {
                out.push((t, o));
            }
        }
        out
    }
}
