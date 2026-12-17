//! Join a through edit: two touching parts of one clip back into one.

use super::{Project, ProjectError, Result, corrupt};
use crate::model::ClipView;

impl Project {
    /// Whether `b` carries straight on from `a`: the same file, touching on
    /// one track, at one speed and direction, with `b`'s media starting
    /// exactly where `a`'s ends (a cut that changed nothing).
    pub fn is_through_edit(a: &ClipView, b: &ClipView) -> bool {
        !a.generated()
            && !b.generated()
            && !a.freeze
            && !b.freeze
            && a.media == b.media
            && b.start == a.end()
            && a.speed == b.speed
            && a.reversed == b.reversed
            && b.source_in == a.source_in + a.source_span(a.duration)
    }

    /// Join `clip` with the clip right after it on its track, when the cut
    /// between them is a through edit: the first clip grows over the second
    /// (taking its fade-out) and the second goes. The first clip's settings
    /// win. One undo step; returns the joined clip's id.
    pub fn join_clip(&mut self, clip: &str) -> Result<String> {
        let view = self.view();
        let (t, a) = view
            .clip(clip)
            .ok_or_else(|| ProjectError::UnknownClip(clip.to_string()))?;
        if t.flags.locked {
            return Err(ProjectError::TrackLocked(t.id.clone()));
        }
        let b = t
            .clips
            .iter()
            .find(|o| o.id != a.id && o.start == a.end())
            .ok_or(ProjectError::CannotJoin)?;
        if !Self::is_through_edit(a, b) {
            return Err(ProjectError::CannotJoin);
        }
        let (b_id, fade_out, duration) = (b.id.clone(), b.fade_out, a.duration + b.duration);
        let m = self.clip_map(clip)?;
        m.insert("duration", duration.raw()).map_err(corrupt)?;
        m.insert("fade_out", fade_out.raw()).map_err(corrupt)?;
        self.doc.get_map("clips").delete(&b_id).map_err(corrupt)?;
        self.commit("Join clips");
        Ok(clip.to_string())
    }
}
