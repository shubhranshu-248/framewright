//! Lay several clips out on screen together (side by side, a grid): they
//! start at the same moment, each on its own video track, each moved and
//! cropped into its cell.

use super::{
    Flicks, LoroMap, LoroMovableList, Project, ProjectError, Result, TrackKind, Transform,
    check_kind, corrupt, write_transform,
};

impl Project {
    /// Put every listed clip at `start` with its transform, as one undo step
    /// named `label`. The first clip stays on its track; each other clip
    /// moves to a new video track named "Layout 2", "Layout 3" and so on.
    /// Returns the new tracks' ids. Nothing changes if a clip is unknown or
    /// has no picture, a transform is out of range, or the first clip would
    /// overlap a clip on its track.
    pub fn arrange_clips(
        &mut self,
        items: &[(String, Transform)],
        start: Flicks,
        label: &str,
    ) -> Result<Vec<String>> {
        if !(2..=9).contains(&items.len()) {
            return Err(ProjectError::LayoutSize);
        }
        if start < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        if items.iter().any(|(_, t)| !t.is_valid()) {
            return Err(ProjectError::InvalidTransform);
        }
        let view = self.view();
        let mut ids = Vec::with_capacity(items.len());
        for (clip, _) in items {
            let (_, c) = view
                .clip(clip)
                .ok_or_else(|| ProjectError::UnknownClip(clip.clone()))?;
            if !c.generated() {
                let info = view
                    .media(&c.media)
                    .ok_or_else(|| ProjectError::UnknownMedia(c.media.clone()))?;
                check_kind(TrackKind::Video, info)?;
            }
            self.clip_map(clip)?;
            ids.push(clip.as_str());
        }
        if (1..ids.len()).any(|k| ids[..k].contains(&ids[k])) {
            return Err(ProjectError::LayoutSize);
        }
        let (first_track, first) = view.clip(ids[0]).expect("checked above");
        let end = start + first.duration;
        if let Some(o) = first_track
            .clips
            .iter()
            .find(|o| !ids.contains(&o.id.as_str()) && start < o.end() && o.start < end)
        {
            return Err(ProjectError::Overlap(o.id.clone()));
        }
        let order: LoroMovableList = self.doc.get_movable_list("tracks");
        let mut tracks = Vec::with_capacity(items.len() - 1);
        for k in 1..items.len() {
            let id = self.new_id("t");
            order.push(id.as_str()).map_err(corrupt)?;
            let t = self
                .doc
                .get_map("track_info")
                .insert_container(&id, LoroMap::new())
                .map_err(corrupt)?;
            t.insert("kind", TrackKind::Video.as_str())
                .map_err(corrupt)?;
            t.insert("name", format!("Layout {}", k + 1).as_str())
                .map_err(corrupt)?;
            tracks.push(id);
        }
        for (k, (clip, tr)) in items.iter().enumerate() {
            let m = self.clip_map(clip)?;
            if k > 0 {
                m.insert("track", tracks[k - 1].as_str()).map_err(corrupt)?;
            }
            m.insert("start", start.raw()).map_err(corrupt)?;
            write_transform(&m, tr)?;
            // Moving keys would pull the clip out of its cell.
            m.delete("tf_keys").map_err(corrupt)?;
        }
        self.commit(label);
        Ok(tracks)
    }
}
