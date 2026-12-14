//! Many titles' looks in one step (move titles clear of a phone app's buttons).

use super::{Project, ProjectError, Result, TitleStyle, title_ok, write_title};

impl Project {
    /// Set each listed title clip's style, as one undo step named `label`.
    /// Nothing changes if any style is out of range or any clip is not a title.
    pub fn set_titles(&mut self, list: &[(String, TitleStyle)], label: &str) -> Result<()> {
        if list.iter().any(|(_, s)| !title_ok(s)) {
            return Err(ProjectError::InvalidTitle);
        }
        for (c, _) in list {
            if self.clip_one(c)?.1.title.is_none() {
                return Err(ProjectError::NotATitle);
            }
        }
        let maps = list
            .iter()
            .map(|(c, _)| self.clip_map(c))
            .collect::<Result<Vec<_>>>()?;
        for (m, (_, s)) in maps.iter().zip(list) {
            write_title(m, s)?;
        }
        self.commit(label);
        Ok(())
    }
}
