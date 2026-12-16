//! Many titles in one step: their looks (move titles clear of a phone app's
//! buttons), or a stack of new ones (an end screen).

use loro::{LoroMap, LoroMovableList};

use super::{Project, ProjectError, Result, TitleStyle, corrupt, title_ok, write_title};
use crate::model::TrackKind;
use fw_core::Flicks;

impl Project {
    /// Set each listed title clip's style, as one undo step named `label`.
    /// Nothing changes if any style is out of range or any clip is not a title.
    pub fn set_titles(&mut self, list: &[(String, TitleStyle)], label: &str) -> Result<()> {
        if list.iter().any(|(_, s)| !title_ok(s)) {
            return Err(ProjectError::InvalidTitle);
        }
        for (c, _) in list {
            if self.clip_one(c)?.1.title.is_none() {
                return Err(ProjectError::NotATitle);
            }
        }
        let maps = list
            .iter()
            .map(|(c, _)| self.clip_map(c))
            .collect::<Result<Vec<_>>>()?;
        for (m, (_, s)) in maps.iter().zip(list) {
            write_title(m, s)?;
        }
        self.commit(label);
        Ok(())
    }
}

/// Most titles one stack can add.
pub const MAX_STACK: usize = 8;

impl Project {
    /// Add several titles that all run from `start` for `duration`, each on
    /// its own video track: free tracks first (top down), then new tracks on
    /// top. One undo step named `label`; returns the new clips' ids in order.
    pub fn stack_titles(
        &mut self,
        start: Flicks,
        duration: Flicks,
        styles: &[TitleStyle],
        label: &str,
    ) -> Result<Vec<String>> {
        if styles.is_empty() || styles.len() > MAX_STACK || styles.iter().any(|s| !title_ok(s)) {
            return Err(ProjectError::InvalidTitle);
        }
        if duration <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        if start < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        let view = self.view();
        let end = start + duration;
        let mut tracks: Vec<String> = view
            .tracks
            .iter()
            .rev()
            .filter(|t| t.kind == TrackKind::Video && !t.flags.locked)
            .filter(|t| t.clips.iter().all(|c| end <= c.start || start >= c.end()))
            .map(|t| t.id.clone())
            .take(styles.len())
            .collect();
        let mut videos = view
            .tracks
            .iter()
            .filter(|t| t.kind == TrackKind::Video)
            .count();
        let order: LoroMovableList = self.doc.get_movable_list("tracks");
        while tracks.len() < styles.len() {
            videos += 1;
            let id = self.new_id("t");
            order.push(id.as_str()).map_err(corrupt)?;
            let t = self
                .doc
                .get_map("track_info")
                .insert_container(&id, LoroMap::new())
                .map_err(corrupt)?;
            t.insert("kind", TrackKind::Video.as_str())
                .map_err(corrupt)?;
            t.insert("name", format!("V{videos}").as_str())
                .map_err(corrupt)?;
            tracks.push(id);
        }
        let mut ids = Vec::with_capacity(styles.len());
        for (style, track) in styles.iter().zip(&tracks) {
            let id = self.new_id("c");
            let c = self
                .doc
                .get_map("clips")
                .insert_container(&id, LoroMap::new())
                .map_err(corrupt)?;
            c.insert("track", track.as_str()).map_err(corrupt)?;
            c.insert("media", "").map_err(corrupt)?;
            c.insert("start", start.raw()).map_err(corrupt)?;
            c.insert("source_in", 0i64).map_err(corrupt)?;
            c.insert("duration", duration.raw()).map_err(corrupt)?;
            write_title(&c, style)?;
            ids.push(id);
        }
        self.commit(label);
        Ok(ids)
    }
}
