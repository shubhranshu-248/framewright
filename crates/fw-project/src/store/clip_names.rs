//! Clip names: a short name of the editor's own on a timeline clip
//! ("Interview A", "B-roll 3"), shown instead of the media file's name.

use super::{Project, Result, corrupt};
use crate::model::CLIP_NAME_CHARS_MAX;

/// The name as stored: trimmed, line breaks turned into spaces, and cut to
/// CLIP_NAME_CHARS_MAX characters.
pub fn clean_clip_name(name: &str) -> String {
    let one_line: String = name
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    one_line
        .trim()
        .chars()
        .take(CLIP_NAME_CHARS_MAX)
        .collect::<String>()
        .trim_end()
        .to_string()
}

impl Project {
    /// Name clips (or clear the name with ""), as one undo step "Rename clip".
    pub fn set_clip_name(&mut self, clips: &[String], name: &str) -> Result<()> {
        let name = clean_clip_name(name);
        let maps = clips
            .iter()
            .map(|c| self.clip_map(c))
            .collect::<Result<Vec<_>>>()?;
        for m in maps {
            if name.is_empty() {
                if m.get("name").is_some() {
                    m.delete("name").map_err(corrupt)?;
                }
            } else {
                m.insert("name", name.as_str()).map_err(corrupt)?;
            }
        }
        self.commit(if clips.len() == 1 {
            "Rename clip"
        } else {
            "Rename clips"
        });
        Ok(())
    }
}
