//! Take several media items out of the project at once (the pool's
//! "Remove unused"), as one undo step.

use super::{Project, ProjectError, Result, corrupt};

impl Project {
    /// Remove every media item in `media` from the project, as one undo
    /// step "Remove unused media". Nothing changes if any is unknown or still
    /// has a clip on a timeline. Returns how many were removed.
    pub fn remove_media_many(&mut self, media: &[String]) -> Result<usize> {
        if media.is_empty() {
            return Ok(0);
        }
        let view = self.view();
        for id in media {
            let info = view
                .media(id)
                .ok_or_else(|| ProjectError::UnknownMedia(id.clone()))?;
            let used = view
                .tracks
                .iter()
                .chain(view.sequences.iter().flat_map(|s| s.tracks.iter()))
                .any(|t| t.clips.iter().any(|c| &c.media == id));
            if used {
                return Err(ProjectError::MediaInUse(info.name.clone()));
            }
        }
        let map = self.doc.get_map("media");
        let mut n = 0;
        for id in media {
            if map.get(id).is_some() {
                map.delete(id).map_err(corrupt)?;
                n += 1;
            }
        }
        self.commit("Remove unused media");
        Ok(n)
    }
}
