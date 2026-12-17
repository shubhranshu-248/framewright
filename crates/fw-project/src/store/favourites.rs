//! Favourites: parts of media files marked in the source viewer, kept with
//! the project so the best takes can go on the timeline again in one click.

use loro::{LoroMap, LoroValue};

use super::{Project, ProjectError, Result, as_map, corrupt, get_i64, get_str};
use crate::model::{FAVOURITE_NAME_CHARS_MAX, FavouriteView, MediaInfo};
use fw_core::Flicks;

fn clean_name(name: &str) -> String {
    name.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .trim()
        .chars()
        .take(FAVOURITE_NAME_CHARS_MAX)
        .collect::<String>()
        .trim_end()
        .to_string()
}

impl Project {
    /// Keep `from..to` of a media file as a favourite, as one undo step
    /// "Add favourite". The range must lie inside the file.
    pub fn add_favourite(
        &mut self,
        media: &str,
        from: Flicks,
        to: Flicks,
        name: &str,
    ) -> Result<String> {
        let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) =
            self.doc.get_map("media").get(media)
        else {
            return Err(ProjectError::UnknownMedia(media.to_string()));
        };
        let length = match m.get("duration") {
            Some(loro::ValueOrContainer::Value(LoroValue::I64(v))) => Flicks(v),
            _ => Flicks::ZERO,
        };
        if from < Flicks::ZERO || to <= from || to > length {
            return Err(ProjectError::InvalidFavourite);
        }
        let id = self.new_id("f");
        let m = self
            .doc
            .get_map("favourites")
            .insert_container(&id, LoroMap::new())
            .map_err(corrupt)?;
        m.insert("media", media).map_err(corrupt)?;
        m.insert("from", from.raw()).map_err(corrupt)?;
        m.insert("to", to.raw()).map_err(corrupt)?;
        let name = clean_name(name);
        if !name.is_empty() {
            m.insert("name", name.as_str()).map_err(corrupt)?;
        }
        self.commit("Add favourite");
        Ok(id)
    }

    /// Rename a favourite ("" clears the name). One undo step.
    pub fn rename_favourite(&mut self, id: &str, name: &str) -> Result<()> {
        let Some(loro::ValueOrContainer::Container(loro::Container::Map(m))) =
            self.doc.get_map("favourites").get(id)
        else {
            return Err(ProjectError::UnknownFavourite(id.to_string()));
        };
        let name = clean_name(name);
        if name.is_empty() {
            m.delete("name").map_err(corrupt)?;
        } else {
            m.insert("name", name.as_str()).map_err(corrupt)?;
        }
        self.commit("Rename favourite");
        Ok(())
    }

    /// Forget a favourite (the media stays). One undo step.
    pub fn delete_favourite(&mut self, id: &str) -> Result<()> {
        let favs = self.doc.get_map("favourites");
        if favs.get(id).is_none() {
            return Err(ProjectError::UnknownFavourite(id.to_string()));
        }
        favs.delete(id).map_err(corrupt)?;
        self.commit("Delete favourite");
        Ok(())
    }

    /// Favourites of media still in the project, by media then start. A
    /// favourite of removed media is left out rather than shown broken.
    pub(super) fn favourite_views(&self, media: &[(String, MediaInfo)]) -> Vec<FavouriteView> {
        let mut out: Vec<FavouriteView> = as_map(&self.doc.get_map("favourites").get_deep_value())
            .into_iter()
            .filter_map(|(id, v): (String, LoroValue)| {
                let m = as_map(&v);
                let media_id = get_str(&m, "media");
                let length = media.iter().find(|(i, _)| *i == media_id)?.1.duration;
                let from = Flicks(get_i64(&m, "from").max(0));
                let to = Flicks(get_i64(&m, "to")).min(length);
                (to > from).then(|| FavouriteView {
                    id,
                    media: media_id,
                    from,
                    to,
                    name: get_str(&m, "name"),
                })
            })
            .collect();
        out.sort_by(|a, b| {
            a.media
                .cmp(&b.media)
                .then(a.from.cmp(&b.from))
                .then_with(|| a.id.cmp(&b.id))
        });
        out
    }
}
