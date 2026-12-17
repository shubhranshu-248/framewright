//! Duplicate a track: a copy of the track and every clip on it, placed next
//! to it, to try another version of a cut or a grade without losing the
//! first.

use fw_core::Flicks;
use loro::{LoroMap, LoroMovableList, LoroValue};

use super::{Project, ProjectError, Result, corrupt};

impl Project {
    /// Copy `track` with its switches and every clip on it (with all their
    /// settings) to a new track right after it in the order: above it for
    /// video, under it for audio. The copy is named "<name> copy". One undo
    /// step; returns the new track's id.
    pub fn duplicate_track(&mut self, track: &str) -> Result<String> {
        let at = self
            .track_index(track)
            .ok_or_else(|| ProjectError::UnknownTrack(track.to_string()))?;
        let LoroValue::Map(fields) = self.track_map(track)?.get_deep_value() else {
            return Err(ProjectError::UnknownTrack(track.to_string()));
        };
        let clips: Vec<(String, Flicks)> = self
            .view()
            .track(track)
            .map(|t| t.clips.iter().map(|c| (c.id.clone(), c.start)).collect())
            .unwrap_or_default();
        let id = self.new_id("t");
        let order: LoroMovableList = self.doc.get_movable_list("tracks");
        order.insert(at + 1, id.as_str()).map_err(corrupt)?;
        let t = self
            .doc
            .get_map("track_info")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        for (k, v) in fields.iter() {
            if k == "name" {
                let name = v.as_string().map(|s| s.to_string()).unwrap_or_default();
                t.insert("name", format!("{name} copy").as_str())
                    .map_err(corrupt)?;
            } else {
                t.insert(k, v.clone()).map_err(corrupt)?;
            }
        }
        let items: Vec<(String, String, Flicks)> = clips
            .into_iter()
            .map(|(c, start)| (c, id.clone(), start))
            .collect();
        self.paste_uncommitted(&items, true)?;
        self.commit("Duplicate track");
        Ok(id)
    }
}
