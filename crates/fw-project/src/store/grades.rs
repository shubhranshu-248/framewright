//! Many clips' colour in one step (Auto colour or Match on a whole timeline).

use super::{Grade, Project, ProjectError, Result, write_grade};

impl Project {
    /// Set each listed clip's grade, as one undo step named `label`.
    /// Nothing changes if any grade is out of range or any clip is unknown.
    pub fn set_clip_grades(&mut self, grades: &[(String, Grade)], label: &str) -> Result<()> {
        if grades.iter().any(|(_, g)| !g.is_valid()) {
            return Err(ProjectError::InvalidGrade);
        }
        let maps = grades
            .iter()
            .map(|(c, _)| self.clip_map(c))
            .collect::<Result<Vec<_>>>()?;
        for (m, (_, g)) in maps.iter().zip(grades) {
            write_grade(m, g)?;
        }
        self.commit(label);
        Ok(())
    }
}
