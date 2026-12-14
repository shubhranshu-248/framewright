//! Many clips' position and size in one step (zoom on every other jump cut).

use super::{Project, ProjectError, Result, Transform, write_transform};

impl Project {
    /// Set each listed clip's transform, as one undo step named `label`.
    /// Nothing changes if any transform is out of range or any clip is unknown.
    pub fn set_clip_transforms(&mut self, list: &[(String, Transform)], label: &str) -> Result<()> {
        if list.iter().any(|(_, t)| !t.is_valid()) {
            return Err(ProjectError::InvalidTransform);
        }
        let maps = list
            .iter()
            .map(|(c, _)| self.clip_map(c))
            .collect::<Result<Vec<_>>>()?;
        for (m, (_, t)) in maps.iter().zip(list) {
            write_transform(m, t)?;
        }
        self.commit(label);
        Ok(())
    }
}
