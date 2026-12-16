//! Bleep: cover stretches of speech with a tone, and dip every other sound
//! there, in one step.

use loro::{LoroMap, LoroMovableList};

use super::{MAX_KEYS, Project, ProjectError, Result, check_kind, corrupt, encode_level_keys};
use crate::model::{Level, LevelKey, TrackKind};
use fw_core::Flicks;

/// Most stretches one bleep covers.
pub const MAX_BLEEPS: usize = 500;

impl Project {
    /// Lay the tone `tone` (an audio file) over each stretch in `ranges` on
    /// the audio track named "Bleeps" (a new one when it is busy there), repeating it when a stretch is longer
    /// than the file, and replace the volume keyframes of the clips in
    /// `mutes` (so the words under the tone go quiet). One undo step;
    /// returns the tone clips' ids in order.
    pub fn bleep(
        &mut self,
        tone: &str,
        ranges: &[(Flicks, Flicks)],
        mutes: &[(String, Vec<LevelKey>)],
    ) -> Result<Vec<String>> {
        let info = self
            .media_one(tone)
            .ok_or_else(|| ProjectError::UnknownMedia(tone.to_string()))?;
        check_kind(TrackKind::Audio, &info)?;
        if info.duration <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        if ranges.is_empty() || ranges.len() > MAX_BLEEPS {
            return Err(ProjectError::InvalidBleeps);
        }
        let mut last = Flicks::ZERO;
        for &(a, b) in ranges {
            if a < last || b <= a {
                return Err(ProjectError::InvalidBleeps);
            }
            last = b;
        }
        let view = self.view();
        let mut planned = Vec::with_capacity(mutes.len());
        for (clip, keys) in mutes {
            view.clip(clip)
                .ok_or_else(|| ProjectError::UnknownClip(clip.clone()))?;
            if let Some(k) = keys.iter().find(|k| !Level::Volume.is_valid(k.value)) {
                return Err(ProjectError::InvalidKeyValue(k.value));
            }
            if keys.iter().any(|k| k.at < Flicks::ZERO) {
                return Err(ProjectError::NegativeStart);
            }
            let mut keys = keys.clone();
            keys.sort_by_key(|k| k.at);
            keys.dedup_by_key(|k| k.at);
            if keys.len() > MAX_KEYS {
                return Err(ProjectError::TooManyKeys);
            }
            planned.push((self.clip_map(clip)?, keys));
        }

        // Reuse an unlocked "Bleeps" track that is free under every stretch.
        let free = view.tracks.iter().find(|t| {
            t.kind == TrackKind::Audio
                && t.name == "Bleeps"
                && !t.flags.locked
                && ranges
                    .iter()
                    .all(|&(a, b)| t.clips.iter().all(|c| b <= c.start || a >= c.end()))
        });
        let track = match free {
            Some(t) => t.id.clone(),
            None => {
                let audios = view
                    .tracks
                    .iter()
                    .filter(|t| t.kind == TrackKind::Audio)
                    .count();
                let track = self.new_id("t");
                let order: LoroMovableList = self.doc.get_movable_list("tracks");
                order.push(track.as_str()).map_err(corrupt)?;
                let t = self
                    .doc
                    .get_map("track_info")
                    .insert_container(&track, LoroMap::new())
                    .map_err(corrupt)?;
                t.insert("kind", TrackKind::Audio.as_str())
                    .map_err(corrupt)?;
                let name = if view.tracks.iter().any(|t| t.name == "Bleeps") {
                    format!("A{}", audios + 1)
                } else {
                    "Bleeps".to_string()
                };
                t.insert("name", name.as_str()).map_err(corrupt)?;
                track
            }
        };

        let clips = self.doc.get_map("clips");
        let mut ids = Vec::new();
        for &(a, b) in ranges {
            let mut at = a;
            while at < b {
                let len = (b - at).min(info.duration);
                let id = self.new_id("c");
                let c = clips
                    .insert_container(&id, LoroMap::new())
                    .map_err(corrupt)?;
                c.insert("track", track.as_str()).map_err(corrupt)?;
                c.insert("media", tone).map_err(corrupt)?;
                c.insert("start", at.raw()).map_err(corrupt)?;
                c.insert("source_in", 0i64).map_err(corrupt)?;
                c.insert("duration", len.raw()).map_err(corrupt)?;
                ids.push(id);
                at = at + len;
            }
        }
        for (m, keys) in planned {
            let field = Level::Volume.field();
            if keys.is_empty() {
                if m.get(field).is_some() {
                    m.delete(field).map_err(corrupt)?;
                }
            } else {
                m.insert(field, encode_level_keys(&keys).as_str())
                    .map_err(corrupt)?;
            }
        }
        self.commit("Bleep");
        Ok(ids)
    }
}
