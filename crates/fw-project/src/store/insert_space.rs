//! Insert space: push everything from a time on later, cutting clips that
//! cross it, to make room for something new (the opposite of extract).

use fw_core::Flicks;

use super::{Project, ProjectError, Result};

impl Project {
    /// Open `span` of empty room at `at` on every unlocked track: clips
    /// crossing `at` are cut there, clips and markers from `at` on move
    /// later. One undo step "Insert space".
    pub fn insert_space(&mut self, at: Flicks, span: Flicks) -> Result<()> {
        if at < Flicks::ZERO {
            return Err(ProjectError::NegativeStart);
        }
        if span <= Flicks::ZERO {
            return Err(ProjectError::EmptyClip);
        }
        self.open_gap(at, span, &std::collections::HashSet::new())?;
        self.commit("Insert space");
        Ok(())
    }
}
