//! A slideshow in one step: pictures back to back, each with its own slow
//! zoom and transition, and music underneath that fades out at the end.

use super::{
    DISSOLVE_KINDS, Flicks, MAX_KEYS, Project, ProjectError, Result, TransformKey, corrupt,
    encode_keys,
};
use crate::model::TrackKind;

/// The most pictures one slideshow takes.
const MAX_SLIDES: usize = 500;

/// One picture of a slideshow.
#[derive(Debug, Clone, PartialEq)]
pub struct Slide {
    pub media: String,
    /// How long it is on screen.
    pub duration: Flicks,
    /// Its movement (empty: none), `at` in media time.
    pub keys: Vec<TransformKey>,
    /// Transition in from the picture before: length and one of `DISSOLVE_KINDS`.
    pub transition: Option<(Flicks, String)>,
}

/// Music under a slideshow, from its start.
#[derive(Debug, Clone, PartialEq)]
pub struct SlideMusic {
    pub track: String,
    pub media: String,
    pub duration: Flicks,
    pub fade_out: Flicks,
}

impl Project {
    /// Put `slides` back to back on video track `track` from `start`, and
    /// `music` under them, as one undo step "Slideshow". Returns the new
    /// clip ids, pictures first. Nothing changes if anything is refused.
    pub fn make_slideshow(
        &mut self,
        track: &str,
        start: Flicks,
        slides: &[Slide],
        music: Option<&SlideMusic>,
    ) -> Result<Vec<String>> {
        if slides.is_empty() || slides.len() > MAX_SLIDES || start < Flicks::ZERO {
            return Err(ProjectError::InvalidSlideshow);
        }
        if self.track_kind(track)?.0 != TrackKind::Video {
            return Err(ProjectError::InvalidSlideshow);
        }
        for (i, s) in slides.iter().enumerate() {
            if s.duration <= Flicks::ZERO {
                return Err(ProjectError::InvalidSlideshow);
            }
            if s.keys.len() > MAX_KEYS {
                return Err(ProjectError::TooManyKeys);
            }
            if s.keys
                .iter()
                .any(|k| !k.transform.is_valid() || k.at < Flicks::ZERO)
            {
                return Err(ProjectError::InvalidTransform);
            }
            if let Some((length, kind)) = &s.transition {
                let before = if i == 0 {
                    Flicks::ZERO
                } else {
                    slides[i - 1].duration
                };
                if *length < Flicks::ZERO
                    || *length > s.duration
                    || *length > before
                    || !DISSOLVE_KINDS.contains(&kind.as_str())
                {
                    return Err(ProjectError::InvalidDissolve);
                }
            }
        }
        if let Some(m) = music
            && (m.fade_out < Flicks::ZERO || m.fade_out > m.duration)
        {
            return Err(ProjectError::InvalidFade);
        }

        let mut ids = Vec::with_capacity(slides.len() + 1);
        let mut at = start;
        for s in slides {
            let (id, _) = self.put_clip(track, &s.media, at, Flicks::ZERO, s.duration)?;
            let m = self.clip_map(&id)?;
            if !s.keys.is_empty() {
                let mut keys = s.keys.clone();
                keys.sort_by_key(|k| k.at);
                keys.dedup_by_key(|k| k.at);
                m.insert("tf_keys", encode_keys(&keys).as_str())
                    .map_err(corrupt)?;
            }
            if let Some((length, kind)) = &s.transition {
                m.insert("dissolve", length.raw()).map_err(corrupt)?;
                m.insert("dissolve_kind", kind.as_str()).map_err(corrupt)?;
            }
            at = at + s.duration;
            ids.push(id);
        }
        if let Some(mu) = music {
            let (id, _) = self.put_clip(&mu.track, &mu.media, start, Flicks::ZERO, mu.duration)?;
            if mu.fade_out > Flicks::ZERO {
                self.clip_map(&id)?
                    .insert("fade_out", mu.fade_out.raw())
                    .map_err(corrupt)?;
            }
            ids.push(id);
        }
        self.commit("Slideshow");
        Ok(ids)
    }
}
