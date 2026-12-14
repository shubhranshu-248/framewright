//! Many clips' position and size in one step (zoom on every other jump cut).

use super::{
    Flicks, MAX_KEYS, Project, ProjectError, Result, Transform, TransformKey, corrupt, encode_keys,
    write_transform,
};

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

impl Project {
    /// Replace several clips' transform keyframes, as one undo step named
    /// `label` (a slideshow's slow zooms). Nothing changes if any key is out
    /// of range or any clip is unknown; an empty list clears a clip's keys.
    pub fn set_many_transform_keys(
        &mut self,
        list: &[(String, Vec<TransformKey>)],
        label: &str,
    ) -> Result<()> {
        let mut clean = Vec::with_capacity(list.len());
        for (clip, keys) in list {
            if keys.iter().any(|k| !k.transform.is_valid()) {
                return Err(ProjectError::InvalidTransform);
            }
            if keys.iter().any(|k| k.at < Flicks::ZERO) {
                return Err(ProjectError::NegativeStart);
            }
            let mut keys = keys.clone();
            keys.sort_by_key(|k| k.at);
            keys.dedup_by_key(|k| k.at);
            if keys.len() > MAX_KEYS {
                return Err(ProjectError::TooManyKeys);
            }
            clean.push((self.clip_map(clip)?, keys));
        }
        for (m, keys) in clean {
            if keys.is_empty() {
                if m.get("tf_keys").is_some() {
                    m.delete("tf_keys").map_err(corrupt)?;
                }
            } else {
                m.insert("tf_keys", encode_keys(&keys).as_str())
                    .map_err(corrupt)?;
            }
        }
        self.commit(label);
        Ok(())
    }
}
