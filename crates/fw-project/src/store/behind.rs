//! Silent copies of part of a clip on a new top track: text behind the
//! subject (the copy has its background removed, so the person stands in
//! front of the words) and blurring part of the picture (the copy is cut
//! to a mask and blurred), and the spotlight (the copy is darkened with a
//! hole cut where the light falls).

use super::{
    CUTOUT_KINDS, ClipMask, Flicks, LoroMap, LoroMovableList, LoroValue, Project, ProjectError,
    Result, TrackKind, corrupt, write_grade, write_mask,
};

/// The most a spotlight darkens the rest of the picture, in thousandths of a stop.
pub const SPOTLIGHT_DIM_MAX: u16 = 4000;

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
        let (from, to) = self.picture_part(clip, from, to)?;
        let (tid, id, m) = self.copy_part_above(clip, from, to, "In front of text")?;
        m.insert("cutout", cutout).map_err(corrupt)?;
        m.delete("cutout_at").map_err(corrupt)?;
        self.commit(label);
        Ok((tid, id))
    }

    /// Hide part of the picture: copy video clip `clip` between `from` and
    /// `to` onto a new top track, silent, cut to `mask` and blurred
    /// (`blur` in thousandths). One undo step named `label`;
    /// returns the new track and clip ids.
    pub fn blur_copy_above(
        &mut self,
        clip: &str,
        from: Flicks,
        to: Flicks,
        mask: ClipMask,
        blur: u16,
        label: &str,
    ) -> Result<(String, String)> {
        if !mask.is_valid() || mask.invert {
            return Err(ProjectError::InvalidMask);
        }
        if !(1..=1000).contains(&blur) {
            return Err(ProjectError::InvalidEffect);
        }
        let (from, to) = self.picture_part(clip, from, to)?;
        let (tid, id, m) = self.copy_part_above(clip, from, to, "Blurred part")?;
        for k in [
            "cutout",
            "cutout_at",
            "mask_path",
            "face_blur",
            "face_style",
        ] {
            m.delete(k).map_err(corrupt)?;
        }
        write_mask(&m, Some(mask))?;
        m.insert("fx_blur", i64::from(blur)).map_err(corrupt)?;
        self.commit(label);
        Ok((tid, id))
    }

    /// Spotlight part of the picture: copy video clip `clip` between `from`
    /// and `to` onto a new top track, silent, darkened by `dim` thousandths
    /// of a stop and a little greyer, with `mask` cut out of it so the
    /// picture underneath shows at full brightness there. One undo step
    /// named `label`; returns the new track and clip ids.
    #[allow(clippy::too_many_arguments)]
    pub fn spotlight_copy_above(
        &mut self,
        clip: &str,
        from: Flicks,
        to: Flicks,
        mask: ClipMask,
        dim: u16,
        label: &str,
    ) -> Result<(String, String)> {
        if !mask.is_valid() || mask.invert {
            return Err(ProjectError::InvalidMask);
        }
        if !(1..=SPOTLIGHT_DIM_MAX).contains(&dim) {
            return Err(ProjectError::InvalidGrade);
        }
        let (from, to) = self.picture_part(clip, from, to)?;
        let mut grade = self.clip_one(clip)?.1.grade;
        let (tid, id, m) = self.copy_part_above(clip, from, to, "Spotlight")?;
        for k in [
            "cutout",
            "cutout_at",
            "mask_path",
            "face_blur",
            "face_style",
        ] {
            m.delete(k).map_err(corrupt)?;
        }
        write_mask(
            &m,
            Some(ClipMask {
                invert: true,
                ..mask
            }),
        )?;
        grade.exposure = (grade.exposure - i32::from(dim)).max(-4000);
        grade.saturation = grade.saturation * 7 / 10;
        write_grade(&m, &grade)?;
        self.commit(label);
        Ok((tid, id))
    }

    /// The part of a video clip with a moving picture between `from` and `to`, clamped to it.
    fn picture_part(&self, clip: &str, from: Flicks, to: Flicks) -> Result<(Flicks, Flicks)> {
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
        Ok((from, to))
    }

    /// A silent copy of `clip` from `from` to `to` on a new top video track
    /// named `track_name`, uncommitted. Keeps the picture's look (grade,
    /// transform, effects, speed); drops sound, fades and transitions.
    fn copy_part_above(
        &mut self,
        clip: &str,
        from: Flicks,
        to: Flicks,
        track_name: &str,
    ) -> Result<(String, String, LoroMap)> {
        let c = self.clip_one(clip)?.1;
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
        t.insert("name", track_name).map_err(corrupt)?;
        let id = self.new_id("c");
        let m = self
            .doc
            .get_map("clips")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        // Everything the picture has (grade, transform, effects) but not its
        // sound, fades or transitions, which would show what is under it.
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
        Ok((tid, id, m))
    }
}
