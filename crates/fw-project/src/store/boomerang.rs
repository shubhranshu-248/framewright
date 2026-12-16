//! Boomerang: a clip that plays forwards, then backwards, and again.

use loro::{LoroMap, LoroValue};

use super::{Project, ProjectError, Result, corrupt};
use crate::model::TrackKind;
use fw_core::Flicks;

/// Most back-and-forth copies one boomerang adds.
pub const MAX_BOUNCES: u8 = 4;

impl Project {
    /// Follow video clip `clip` with `bounces` copies of itself that play
    /// alternately backwards and forwards, so the motion swings to and fro.
    /// Later clips on the track move later to make room. One undo step;
    /// returns the new clips' ids in order.
    pub fn boomerang(&mut self, clip: &str, bounces: u8) -> Result<Vec<String>> {
        let view = self.view();
        let (t, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        let moving = view.media(&c.media).is_some_and(|m| !m.still);
        if !(1..=MAX_BOUNCES).contains(&bounces)
            || t.kind != TrackKind::Video
            || c.generated()
            || c.freeze
            || !moving
        {
            return Err(ProjectError::CannotBoomerang);
        }
        let len = c.duration;
        let end = c.end();
        let room = len * i64::from(bounces);
        let later: Vec<(String, Flicks)> = t
            .clips
            .iter()
            .filter(|o| o.id != c.id && o.start >= end)
            .map(|o| (o.id.clone(), o.start))
            .collect();
        let (forwards, track) = (c.reversed, t.id.clone());
        for (id, s) in later {
            self.clip_map(&id)?
                .insert("start", (s + room).raw())
                .map_err(corrupt)?;
        }
        let LoroValue::Map(fields) = self.clip_map(clip)?.get_deep_value() else {
            return Err(ProjectError::UnknownClip(clip.to_string()));
        };
        let mut ids = Vec::with_capacity(usize::from(bounces));
        for i in 0..bounces {
            let id = self.new_id("c");
            let m: LoroMap = self
                .doc
                .get_map("clips")
                .insert_container(&id, LoroMap::new())
                .map_err(corrupt)?;
            for (k, v) in fields.iter() {
                // A copy starts clean: no transition into it, no fades.
                if !matches!(
                    k.as_str(),
                    "track" | "start" | "dissolve" | "dissolve_kind" | "fade_in" | "fade_out"
                ) {
                    m.insert(k, v.clone()).map_err(corrupt)?;
                }
            }
            m.insert("track", track.as_str()).map_err(corrupt)?;
            m.insert("start", (end + len * i64::from(i)).raw())
                .map_err(corrupt)?;
            // Odd copies swing back, even ones forwards again.
            let back = i % 2 == 0;
            self.reverse_uncommitted(&id, if back { !forwards } else { forwards })?;
            ids.push(id);
        }
        self.commit("Boomerang");
        Ok(ids)
    }
}
