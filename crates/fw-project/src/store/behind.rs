//! Text behind the subject: a silent copy of the picture under a title,
//! with its background removed, on a new top track, so the person stands
//! in front of the words.

use super::{
    CUTOUT_KINDS, Flicks, LoroMap, LoroMovableList, LoroValue, Project, ProjectError, Result,
    TrackKind, corrupt,
};

impl Project {
    /// Copy the part of video clip `clip` between timeline times `from` and
    /// `to` onto a new video track at the top, silent and with its
    /// background removed (`cutout` is "people" or "subject"). One undo
    /// step named `label`; returns the new track and clip ids.
    pub fn cutout_copy_above(
        &mut self,
        clip: &str,
        from: Flicks,
        to: Flicks,
        cutout: &str,
        label: &str,
    ) -> Result<(String, String)> {
        if cutout.is_empty() || cutout == "object" || !CUTOUT_KINDS.contains(&cutout) {
            return Err(ProjectError::InvalidCutout);
        }
        let view = self.view();
        let (track, c) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if track.kind != TrackKind::Video || c.generated() {
            return Err(ProjectError::TitleNeedsVideoTrack);
        }
        let info = view
            .media(&c.media)
            .ok_or_else(|| ProjectError::UnknownMedia(c.media.clone()))?;
        if !info.has_video || info.still {
            return Err(ProjectError::InvalidCutout);
        }
        let (from, to) = (from.max(c.start), to.min(c.end()));
        if from >= to {
            return Err(ProjectError::SplitOutside);
        }
        let LoroValue::Map(fields) = self.clip_map_any(clip)?.get_deep_value() else {
            return Err(ProjectError::UnknownClip(clip.to_string()));
        };
        let tid = self.new_id("t");
        let order: LoroMovableList = self.doc.get_movable_list("tracks");
        order.push(tid.as_str()).map_err(corrupt)?;
        let t = self
            .doc
            .get_map("track_info")
            .insert_container(&tid, LoroMap::new())
            .map_err(corrupt)?;
        t.insert("kind", TrackKind::Video.as_str())
            .map_err(corrupt)?;
        t.insert("name", "In front of text").map_err(corrupt)?;
        let id = self.new_id("c");
        let m = self
            .doc
            .get_map("clips")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        // Everything the picture has (grade, transform, effects) but not its
        // sound, fades or transitions, which would show the text through.
        const SKIP: [&str; 9] = [
            "track",
            "start",
            "duration",
            "source_in",
            "fade_in",
            "fade_out",
            "dissolve",
            "dissolve_kind",
            "cross",
        ];
        for (k, v) in fields.iter() {
            if !SKIP.contains(&k.as_str()) {
                m.insert(k, v.clone()).map_err(corrupt)?;
            }
        }
        // A reversed clip's in-point counts back from the file's end, so it
        // moves the same way.
        let source_in = c.source_in + c.source_span(from - c.start);
        m.insert("track", tid.as_str()).map_err(corrupt)?;
        m.insert("start", from.raw()).map_err(corrupt)?;
        m.insert("duration", (to - from).raw()).map_err(corrupt)?;
        m.insert("source_in", source_in.raw()).map_err(corrupt)?;
        m.insert("silent", true).map_err(corrupt)?;
        m.insert("cutout", cutout).map_err(corrupt)?;
        m.delete("cutout_at").map_err(corrupt)?;
        self.commit(label);
        Ok((tid, id))
    }
}
