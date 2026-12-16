//! Review notes on markers: a colour, a longer note and a done tick, so the
//! markers double as a list of things to fix.

use super::{Project, ProjectError, Result, corrupt};
use crate::model::{CLIP_LABELS, MARKER_NOTE_CHARS_MAX};

impl Project {
    /// Set a marker's colour (one of CLIP_LABELS, or "" for the default),
    /// note and done tick, as one undo step "Marker note".
    pub fn set_marker_note(
        &mut self,
        id: &str,
        colour: &str,
        note: &str,
        done: bool,
    ) -> Result<()> {
        if !colour.is_empty() && !CLIP_LABELS.contains(&colour) {
            return Err(ProjectError::InvalidLabel(colour.to_string()));
        }
        if note.chars().count() > MARKER_NOTE_CHARS_MAX {
            return Err(ProjectError::MarkerNoteTooLong(MARKER_NOTE_CHARS_MAX));
        }
        let m = match self.doc.get_map("markers").get(id) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => m,
            _ => return Err(ProjectError::UnknownMarker(id.to_string())),
        };
        // Defaults are left out, so a plain marker stays as small as before.
        if colour.is_empty() {
            m.delete("colour").map_err(corrupt)?;
        } else {
            m.insert("colour", colour).map_err(corrupt)?;
        }
        if note.is_empty() {
            m.delete("note").map_err(corrupt)?;
        } else {
            m.insert("note", note).map_err(corrupt)?;
        }
        if done {
            m.insert("done", true).map_err(corrupt)?;
        } else {
            m.delete("done").map_err(corrupt)?;
        }
        self.commit("Marker note");
        Ok(())
    }
}
