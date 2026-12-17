//! Range markers: a marker that covers a stretch of the timeline (a scene,
//! a section to review, a part to cut), not just one point.

use super::{Project, ProjectError, Result, corrupt};
use crate::Flicks;

impl Project {
    /// Add a marker covering `from..to`; returns its id. One undo step.
    pub fn add_range_marker(&mut self, from: Flicks, to: Flicks, name: &str) -> Result<String> {
        if from < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        if to <= from {
            return Err(ProjectError::InvalidMarkerLength);
        }
        let id = self.new_id("k");
        let m = self
            .doc
            .get_map("markers")
            .insert_container(&id, loro::LoroMap::new())
            .map_err(corrupt)?;
        m.insert("at", from.raw()).map_err(corrupt)?;
        m.insert("name", name).map_err(corrupt)?;
        m.insert("length", (to - from).raw()).map_err(corrupt)?;
        self.commit("Add range marker");
        Ok(id)
    }

    /// Set how long a marker runs; zero makes it a point marker again.
    /// One undo step "Marker length".
    pub fn set_marker_length(&mut self, id: &str, length: Flicks) -> Result<()> {
        if length < Flicks::ZERO {
            return Err(ProjectError::InvalidMarkerLength);
        }
        let m = match self.doc.get_map("markers").get(id) {
            Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) => m,
            _ => return Err(ProjectError::UnknownMarker(id.to_string())),
        };
        if length == Flicks::ZERO {
            m.delete("length").map_err(corrupt)?;
        } else {
            m.insert("length", length.raw()).map_err(corrupt)?;
        }
        self.commit("Marker length");
        Ok(())
    }
}
