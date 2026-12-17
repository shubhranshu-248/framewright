//! The project document as seen from JavaScript.
//!
//! Times cross the boundary as numbers of flicks. A JS number holds every
//! integer up to 2^53, which is over 140 days of flicks, so no precision is
//! lost; non-integers and out-of-range values are rejected, never rounded.

use fw_project::{
    BlendMode, ChromaKey, ClipCurves, ClipEffects, ClipFrame, ClipMask, ClipQualifier, Flicks,
    MediaInfo, Project, ProjectSettings, ProjectView, TrackKind, TrimEdge,
};
use serde::Serialize;
use wasm_bindgen::prelude::*;

const MAX_SAFE: f64 = 9_007_199_254_740_991.0;

fn flicks(v: f64, what: &str) -> Result<Flicks, JsError> {
    if v.fract() != 0.0 || v.abs() > MAX_SAFE {
        return Err(JsError::new(&format!(
            "{what} must be a whole number of flicks"
        )));
    }
    Ok(Flicks(v as i64))
}

fn err(e: fw_project::ProjectError) -> JsError {
    JsError::new(&e.to_string())
}

#[wasm_bindgen(js_name = Project)]
pub struct WasmProject {
    inner: Project,
}

#[wasm_bindgen(js_class = Project)]
impl WasmProject {
    #[wasm_bindgen(constructor)]
    pub fn new(
        name: &str,
        fps_num: u32,
        fps_den: u32,
        width: u32,
        height: u32,
        sample_rate: u32,
    ) -> WasmProject {
        WasmProject {
            inner: Project::new(&ProjectSettings {
                name: name.to_string(),
                fps_num,
                fps_den,
                width,
                height,
                sample_rate,
            }),
        }
    }

    /// Change name, frame size and frame rate; the sample rate is kept.
    #[wasm_bindgen(js_name = setSettings)]
    pub fn set_settings(
        &mut self,
        name: &str,
        fps_num: u32,
        fps_den: u32,
        width: u32,
        height: u32,
    ) -> Result<(), JsError> {
        let sample_rate = self.inner.view().settings.sample_rate;
        self.inner
            .set_settings(&ProjectSettings {
                name: name.to_string(),
                fps_num,
                fps_den,
                width,
                height,
                sample_rate,
            })
            .map_err(err)
    }

    /// Open a project saved with `toBytes`.
    #[wasm_bindgen(js_name = fromBytes)]
    pub fn from_bytes(bytes: &[u8]) -> Result<WasmProject, JsError> {
        Ok(WasmProject {
            inner: Project::from_bytes(bytes).map_err(err)?,
        })
    }

    #[wasm_bindgen(js_name = toBytes)]
    pub fn to_bytes(&self) -> Result<Vec<u8>, JsError> {
        self.inner.to_bytes().map_err(err)
    }

    /// Remove media that no clip uses.
    #[wasm_bindgen(js_name = removeMedia)]
    pub fn remove_media(&mut self, media: &str) -> Result<(), JsError> {
        self.inner.remove_media(media).map_err(err)
    }

    /// Remove several unused media (JSON list of ids) as one undo step.
    /// Returns how many went.
    #[wasm_bindgen(js_name = removeMediaMany)]
    pub fn remove_media_many(&mut self, media: &str) -> Result<usize, JsError> {
        let ids: Vec<String> = serde_json::from_str(media)
            .map_err(|e| JsError::new(&format!("bad media list: {e}")))?;
        self.inner.remove_media_many(&ids).map_err(err)
    }

    #[wasm_bindgen(js_name = renameMedia)]
    pub fn rename_media(&mut self, media: &str, name: &str) -> Result<(), JsError> {
        self.inner.rename_media(media, name).map_err(err)
    }

    #[wasm_bindgen(js_name = addMedia)]
    pub fn add_media(
        &mut self,
        name: &str,
        fingerprint: &str,
        duration: f64,
        has_video: bool,
        has_audio: bool,
    ) -> Result<String, JsError> {
        let info = MediaInfo {
            name: name.to_string(),
            fingerprint: fingerprint.to_string(),
            duration: flicks(duration, "duration")?,
            has_video,
            has_audio,
            still: false,
        };
        self.inner.add_media(&info).map_err(err)
    }

    /// Add a still picture; `duration` (flicks) is how long its clips are when first placed.
    #[wasm_bindgen(js_name = addStill)]
    pub fn add_still(
        &mut self,
        name: &str,
        fingerprint: &str,
        duration: f64,
    ) -> Result<String, JsError> {
        let info = MediaInfo {
            name: name.to_string(),
            fingerprint: fingerprint.to_string(),
            duration: flicks(duration, "duration")?,
            has_video: true,
            has_audio: false,
            still: true,
        };
        self.inner.add_media(&info).map_err(err)
    }

    /// A piece of media's star rating (0 to 5), tags (JSON list of strings)
    /// and note; one undo step.
    #[wasm_bindgen(js_name = setMediaMeta)]
    pub fn set_media_meta(
        &mut self,
        media: &str,
        rating: u8,
        tags: &str,
        note: &str,
    ) -> Result<(), JsError> {
        let tags: Vec<String> =
            serde_json::from_str(tags).map_err(|e| JsError::new(&format!("tags: {e}")))?;
        self.inner
            .set_media_meta(
                media,
                &fw_project::MediaMeta {
                    rating,
                    tags,
                    note: note.to_string(),
                },
            )
            .map_err(err)
    }

    /// Save a media pool search as a smart bin; returns its id.
    /// Swap the media every clip of `old` uses for `new`, as one undo step;
    /// returns how many clips changed.
    #[wasm_bindgen(js_name = replaceMedia)]
    pub fn replace_media(&mut self, old: &str, new: &str) -> Result<u32, JsError> {
        self.inner
            .replace_media(old, new)
            .map(|n| n as u32)
            .map_err(err)
    }

    /// Swap the media of the clips in `clips` (a JSON array of ids) for
    /// `media`, as one undo step named `label`; returns how many changed.
    #[wasm_bindgen(js_name = replaceClipMedia)]
    pub fn replace_clip_media(
        &mut self,
        clips: &str,
        media: &str,
        label: &str,
    ) -> Result<u32, JsError> {
        let ids: Vec<String> =
            serde_json::from_str(clips).map_err(|e| JsError::new(&format!("clips: {e}")))?;
        self.inner
            .replace_clip_media(&ids, media, label)
            .map(|n| n as u32)
            .map_err(err)
    }

    /// Keep a part of a media file (flicks) as a favourite; returns its id.
    #[wasm_bindgen(js_name = addFavourite)]
    pub fn add_favourite(
        &mut self,
        media: &str,
        from: f64,
        to: f64,
        name: &str,
    ) -> Result<String, JsError> {
        self.inner
            .add_favourite(media, flicks(from, "from")?, flicks(to, "to")?, name)
            .map_err(err)
    }

    #[wasm_bindgen(js_name = renameFavourite)]
    pub fn rename_favourite(&mut self, id: &str, name: &str) -> Result<(), JsError> {
        self.inner.rename_favourite(id, name).map_err(err)
    }

    #[wasm_bindgen(js_name = deleteFavourite)]
    pub fn delete_favourite(&mut self, id: &str) -> Result<(), JsError> {
        self.inner.delete_favourite(id).map_err(err)
    }

    #[wasm_bindgen(js_name = addBin)]
    pub fn add_bin(&mut self, name: &str, query: &str) -> Result<String, JsError> {
        self.inner.add_bin(name, query).map_err(err)
    }

    #[wasm_bindgen(js_name = setBin)]
    pub fn set_bin(&mut self, bin: &str, name: &str, query: &str) -> Result<(), JsError> {
        self.inner.set_bin(bin, name, query).map_err(err)
    }

    #[wasm_bindgen(js_name = deleteBin)]
    pub fn delete_bin(&mut self, bin: &str) -> Result<(), JsError> {
        self.inner.delete_bin(bin).map_err(err)
    }

    /// `kind` is "video" or "audio".
    #[wasm_bindgen(js_name = addTrack)]
    pub fn add_track(&mut self, kind: &str, name: &str) -> Result<String, JsError> {
        let kind = match kind {
            "video" => TrackKind::Video,
            "audio" => TrackKind::Audio,
            _ => return Err(JsError::new("track kind must be \"video\" or \"audio\"")),
        };
        self.inner.add_track(kind, name).map_err(err)
    }

    /// Put a part of a file at `start` on `track`: insert (push everything
    /// later) or overwrite (replace what is under it on that track only).
    #[wasm_bindgen(js_name = placeSource)]
    pub fn place_source(
        &mut self,
        track: &str,
        media: &str,
        start: f64,
        source_in: f64,
        duration: f64,
        overwrite: bool,
    ) -> Result<String, JsError> {
        self.inner
            .place_source(
                track,
                media,
                flicks(start, "start")?,
                flicks(source_in, "sourceIn")?,
                flicks(duration, "duration")?,
                overwrite,
            )
            .map_err(err)
    }

    #[wasm_bindgen(js_name = insertClip)]
    pub fn insert_clip(
        &mut self,
        track: &str,
        media: &str,
        start: f64,
        source_in: f64,
        duration: f64,
    ) -> Result<String, JsError> {
        self.inner
            .insert_clip(
                track,
                media,
                flicks(start, "start")?,
                flicks(source_in, "sourceIn")?,
                flicks(duration, "duration")?,
            )
            .map_err(err)
    }

    #[wasm_bindgen(js_name = moveClip)]
    pub fn move_clip(&mut self, clip: &str, track: &str, start: f64) -> Result<(), JsError> {
        self.inner
            .move_clip(clip, track, flicks(start, "start")?)
            .map_err(err)
    }

    /// `edge` is "head" or "tail".
    #[wasm_bindgen(js_name = trimClip)]
    pub fn trim_clip(&mut self, clip: &str, edge: &str, delta: f64) -> Result<(), JsError> {
        let edge = match edge {
            "head" => TrimEdge::Head,
            "tail" => TrimEdge::Tail,
            _ => return Err(JsError::new("trim edge must be \"head\" or \"tail\"")),
        };
        self.inner
            .trim_clip(clip, edge, flicks(delta, "delta")?)
            .map_err(err)
    }

    /// `edge` is "head" or "tail"; later clips on the track shift with it.
    #[wasm_bindgen(js_name = rippleTrim)]
    pub fn ripple_trim(&mut self, clip: &str, edge: &str, delta: f64) -> Result<(), JsError> {
        let edge = match edge {
            "head" => TrimEdge::Head,
            "tail" => TrimEdge::Tail,
            _ => return Err(JsError::new("trim edge must be \"head\" or \"tail\"")),
        };
        self.inner
            .ripple_trim(clip, edge, flicks(delta, "delta")?)
            .map_err(err)
    }

    /// Move the cut at the end of `clip` (and the start of the next clip) by `delta`.
    #[wasm_bindgen(js_name = rollEdit)]
    pub fn roll_edit(&mut self, clip: &str, delta: f64) -> Result<(), JsError> {
        self.inner
            .roll_edit(clip, flicks(delta, "delta")?)
            .map_err(err)
    }

    /// Show a different part of the clip's media, `delta` later, in place.
    #[wasm_bindgen(js_name = slipClip)]
    pub fn slip_clip(&mut self, clip: &str, delta: f64) -> Result<(), JsError> {
        self.inner
            .slip_clip(clip, flicks(delta, "delta")?)
            .map_err(err)
    }

    /// Move the clip by `delta`, trimming the clips that touch it to match.
    #[wasm_bindgen(js_name = slideClip)]
    pub fn slide_clip(&mut self, clip: &str, delta: f64) -> Result<(), JsError> {
        self.inner
            .slide_clip(clip, flicks(delta, "delta")?)
            .map_err(err)
    }

    /// Move a video clip's sound to an audio clip; returns its id.
    /// Detach a video clip's sound and give it `media`, as one undo step.
    #[wasm_bindgen(js_name = detachAndReplaceMedia)]
    pub fn detach_and_replace_media(
        &mut self,
        clip: &str,
        media: &str,
        label: &str,
    ) -> Result<String, JsError> {
        self.inner
            .detach_and_replace_media(clip, media, label)
            .map_err(err)
    }

    #[wasm_bindgen(js_name = detachAudio)]
    pub fn detach_audio(&mut self, clip: &str) -> Result<String, JsError> {
        self.inner.detach_audio(clip).map_err(err)
    }

    /// J or L cut between `left` and the clip right after it: `offset`
    /// flicks, positive for an L cut, negative for a J cut. Returns the two
    /// sound clips' ids.
    #[wasm_bindgen(js_name = splitEdit)]
    pub fn split_edit(
        &mut self,
        left: &str,
        right: &str,
        offset: f64,
    ) -> Result<Vec<String>, JsError> {
        let (a, b) = self
            .inner
            .split_edit(left, right, flicks(offset, "offset")?)
            .map_err(err)?;
        Ok(vec![a, b])
    }

    #[wasm_bindgen(js_name = deleteClip)]
    pub fn delete_clip(&mut self, clip: &str) -> Result<(), JsError> {
        self.inner.delete_clip(clip).map_err(err)
    }

    /// Cut a clip at timeline time `at` (flicks); returns the new right part's id.
    #[wasm_bindgen(js_name = splitClip)]
    pub fn split_clip(&mut self, clip: &str, at: f64) -> Result<String, JsError> {
        self.inner.split_clip(clip, flicks(at, "at")?).map_err(err)
    }

    /// Cut several clips (JSON list of ids) at timeline time `at` (flicks)
    /// in one undo step; returns the new right parts' ids.
    #[wasm_bindgen(js_name = splitClips)]
    pub fn split_clips(&mut self, clips: &str, at: f64) -> Result<Vec<String>, JsError> {
        let ids: Vec<String> = serde_json::from_str(clips)
            .map_err(|e| JsError::new(&format!("bad clip list: {e}")))?;
        self.inner.split_clips(&ids, flicks(at, "at")?).map_err(err)
    }

    /// Copies of a clip back to back until `until` (flicks) or the next clip;
    /// returns the copies' ids (empty when there is no room).
    #[wasm_bindgen(js_name = repeatClip)]
    pub fn repeat_clip(&mut self, clip: &str, until: f64) -> Result<Vec<String>, JsError> {
        self.inner
            .repeat_clip(clip, flicks(until, "until")?)
            .map_err(err)
    }

    /// Cut every clip on an unlocked track at each time (flicks), as one
    /// undo step; returns how many cuts were made.
    #[wasm_bindgen(js_name = splitAtTimes)]
    pub fn split_at_times(&mut self, times: &[f64]) -> Result<u32, JsError> {
        let times = times
            .iter()
            .map(|&t| flicks(t, "split time"))
            .collect::<Result<Vec<_>, _>>()?;
        let n = self.inner.split_at_times(&times).map_err(err)?;
        Ok(u32::try_from(n).unwrap_or(u32::MAX))
    }

    /// Clip gain in millibels (-6000..=1200).
    /// Stereo position of clips (JSON list of ids), -100 (left) to 100
    /// (right), in one undo step.
    #[wasm_bindgen(js_name = setClipPan)]
    pub fn set_clip_pan(&mut self, clips: &str, pan: i16) -> Result<(), JsError> {
        let ids: Vec<String> = serde_json::from_str(clips)
            .map_err(|e| JsError::new(&format!("bad clip list: {e}")))?;
        self.inner.set_clip_pan(&ids, pan).map_err(err)
    }

    /// Copy groups of settings ("motion", "opacity", "color", "effects",
    /// "keying", "audio"; JSON list) from one clip onto others (JSON list of
    /// ids), keyframes included, in one undo step.
    #[wasm_bindgen(js_name = pasteAttributes)]
    pub fn paste_attributes(
        &mut self,
        from: &str,
        to: &str,
        attributes: &str,
    ) -> Result<(), JsError> {
        let ids: Vec<String> =
            serde_json::from_str(to).map_err(|e| JsError::new(&format!("bad clip list: {e}")))?;
        let names: Vec<String> = serde_json::from_str(attributes)
            .map_err(|e| JsError::new(&format!("bad attribute list: {e}")))?;
        let attrs = names
            .iter()
            .map(|n| {
                fw_project::Attribute::parse(n)
                    .ok_or_else(|| JsError::new(&format!("unknown attribute {n}")))
            })
            .collect::<Result<Vec<_>, _>>()?;
        self.inner.paste_attributes(from, &ids, &attrs).map_err(err)
    }

    /// Put groups of settings ("motion", "opacity", "color", "effects",
    /// "keying", "audio"; JSON list) on clips (JSON list of ids) back to
    /// how a clip comes, keyframes included, in one undo step.
    #[wasm_bindgen(js_name = removeAttributes)]
    pub fn remove_attributes(&mut self, clips: &str, attributes: &str) -> Result<(), JsError> {
        let ids: Vec<String> = serde_json::from_str(clips)
            .map_err(|e| JsError::new(&format!("bad clip list: {e}")))?;
        let names: Vec<String> = serde_json::from_str(attributes)
            .map_err(|e| JsError::new(&format!("bad attribute list: {e}")))?;
        let attrs = names
            .iter()
            .map(|n| {
                fw_project::Attribute::parse(n)
                    .ok_or_else(|| JsError::new(&format!("unknown attribute {n}")))
            })
            .collect::<Result<Vec<_>, _>>()?;
        self.inner.remove_attributes(&ids, &attrs).map_err(err)
    }

    /// Colour label for clips (JSON list of ids): "red", "orange", "yellow",
    /// "green", "cyan", "blue", "purple", "pink", or "" for none.
    #[wasm_bindgen(js_name = setClipLabel)]
    pub fn set_clip_label(&mut self, clips: &str, label: &str) -> Result<(), JsError> {
        let ids: Vec<String> = serde_json::from_str(clips)
            .map_err(|e| JsError::new(&format!("bad clip list: {e}")))?;
        self.inner.set_clip_label(&ids, label).map_err(err)
    }

    /// Name clips (JSON list of ids), or clear the name with "". One undo step.
    #[wasm_bindgen(js_name = setClipName)]
    pub fn set_clip_name(&mut self, clips: &str, name: &str) -> Result<(), JsError> {
        let ids: Vec<String> = serde_json::from_str(clips)
            .map_err(|e| JsError::new(&format!("bad clip list: {e}")))?;
        self.inner.set_clip_name(&ids, name).map_err(err)
    }

    /// Many transitions at once: JSON list of [clip, length in flicks, look];
    /// one undo step.
    #[wasm_bindgen(js_name = setTransitions)]
    pub fn set_transitions(&mut self, items: &str) -> Result<(), JsError> {
        let items: Vec<(String, i64, String)> = serde_json::from_str(items)
            .map_err(|e| JsError::new(&format!("bad transition list: {e}")))?;
        let items: Vec<(String, fw_project::Flicks, String)> = items
            .into_iter()
            .map(|(c, l, k)| (c, fw_project::Flicks(l), k))
            .collect();
        self.inner.set_transitions(&items).map_err(err)
    }

    /// Many clips' fades at once: JSON list of [clip, fade in, fade out] in
    /// flicks; one undo step.
    #[wasm_bindgen(js_name = setManyFades)]
    pub fn set_many_fades(&mut self, items: &str) -> Result<(), JsError> {
        let items: Vec<(String, i64, i64)> = serde_json::from_str(items)
            .map_err(|e| JsError::new(&format!("bad fade list: {e}")))?;
        let items: Vec<(String, fw_project::Flicks, fw_project::Flicks)> = items
            .into_iter()
            .map(|(c, i, o)| (c, fw_project::Flicks(i), fw_project::Flicks(o)))
            .collect();
        self.inner.set_many_fades(&items).map_err(err)
    }

    /// Several clips' volumes at once: JSON list of [clip, millibels]; one
    /// undo step named `label`.
    #[wasm_bindgen(js_name = setClipVolumes)]
    pub fn set_clip_volumes(&mut self, items: &str, label: &str) -> Result<(), JsError> {
        let items: Vec<(String, i32)> = serde_json::from_str(items)
            .map_err(|e| JsError::new(&format!("bad volume list: {e}")))?;
        self.inner.set_clip_volumes(&items, label).map_err(err)
    }

    #[wasm_bindgen(js_name = setClipVolume)]
    pub fn set_clip_volume(&mut self, clip: &str, millibels: i32) -> Result<(), JsError> {
        self.inner.set_clip_volume(clip, millibels).map_err(err)
    }

    /// Fade-in and fade-out lengths in flicks.
    #[wasm_bindgen(js_name = setClipFades)]
    pub fn set_clip_fades(
        &mut self,
        clip: &str,
        fade_in: f64,
        fade_out: f64,
    ) -> Result<(), JsError> {
        self.inner
            .set_clip_fades(
                clip,
                flicks(fade_in, "fade in")?,
                flicks(fade_out, "fade out")?,
            )
            .map_err(err)
    }

    /// Cross-dissolve length into a clip, in flicks (0 for a straight cut).
    #[wasm_bindgen(js_name = setClipDissolve)]
    pub fn set_clip_dissolve(&mut self, clip: &str, length: f64) -> Result<(), JsError> {
        self.inner
            .set_clip_dissolve(clip, flicks(length, "dissolve")?)
            .map_err(err)
    }

    /// Primary colour correction as JSON:
    /// `{exposure, contrast, saturation, temperature, tint, lift, gamma, gain}`,
    /// each in thousandths (see `fw_project::Grade`).
    #[wasm_bindgen(js_name = setClipGrade)]
    pub fn set_clip_grade(&mut self, clip: &str, grade: &str) -> Result<(), JsError> {
        let g: GradeDto = serde_json::from_str(grade)
            .map_err(|e| JsError::new(&format!("bad colour values: {e}")))?;
        self.inner.set_clip_grade(clip, &g.into()).map_err(err)
    }

    /// Many clips' grades as one undo step: JSON `[[clipId, grade], ...]`.
    #[wasm_bindgen(js_name = setClipGrades)]
    pub fn set_clip_grades(&mut self, grades: &str, label: &str) -> Result<(), JsError> {
        let list: Vec<(String, GradeDto)> = serde_json::from_str(grades)
            .map_err(|e| JsError::new(&format!("bad colour values: {e}")))?;
        let list: Vec<(String, fw_project::Grade)> =
            list.into_iter().map(|(c, g)| (c, g.into())).collect();
        self.inner.set_clip_grades(&list, label).map_err(err)
    }

    /// Position, size, rotation and crop as JSON: `{x, y, scale, rotation,
    /// cropLeft, cropRight, cropTop, cropBottom}` (see `fw_project::Transform`).
    #[wasm_bindgen(js_name = setClipTransform)]
    pub fn set_clip_transform(&mut self, clip: &str, transform: &str) -> Result<(), JsError> {
        let t: TransformDto = serde_json::from_str(transform)
            .map_err(|e| JsError::new(&format!("bad transform values: {e}")))?;
        self.inner.set_clip_transform(clip, &t.into()).map_err(err)
    }

    /// Many clips' transforms as one undo step: JSON `[[clipId, transform], ...]`.
    #[wasm_bindgen(js_name = setClipTransforms)]
    pub fn set_clip_transforms(&mut self, list: &str, label: &str) -> Result<(), JsError> {
        let list: Vec<(String, TransformDto)> = serde_json::from_str(list)
            .map_err(|e| JsError::new(&format!("bad transform values: {e}")))?;
        let list: Vec<(String, fw_project::Transform)> =
            list.into_iter().map(|(c, t)| (c, t.into())).collect();
        self.inner.set_clip_transforms(&list, label).map_err(err)
    }

    /// Lay clips out on screen together from `start` (flicks): JSON
    /// `[[clipId, transform], ...]`, the first staying on its track and the
    /// rest each on a new video track. One undo step; returns the new tracks.
    #[wasm_bindgen(js_name = arrangeClips)]
    pub fn arrange_clips(
        &mut self,
        list: &str,
        start: f64,
        label: &str,
    ) -> Result<Vec<String>, JsError> {
        let list: Vec<(String, TransformDto)> = serde_json::from_str(list)
            .map_err(|e| JsError::new(&format!("bad transform values: {e}")))?;
        let list: Vec<(String, fw_project::Transform)> =
            list.into_iter().map(|(c, t)| (c, t.into())).collect();
        self.inner
            .arrange_clips(&list, flicks(start, "start")?, label)
            .map_err(err)
    }

    /// Many titles' styles as one undo step: JSON `[[clipId, style], ...]`.
    #[wasm_bindgen(js_name = setTitles)]
    pub fn set_titles(&mut self, list: &str, label: &str) -> Result<(), JsError> {
        let list: Vec<(String, serde_json::Value)> = serde_json::from_str(list)
            .map_err(|e| JsError::new(&format!("bad title values: {e}")))?;
        let list = list
            .into_iter()
            .map(|(c, s)| Ok((c, parse_title(&s.to_string())?)))
            .collect::<Result<Vec<_>, JsError>>()?;
        self.inner.set_titles(&list, label).map_err(err)
    }

    /// Text behind the subject: copy the part of video clip `clip` between
    /// `from` and `to` (flicks) onto a new top track, silent, with its
    /// background removed (`cutout` "people" or "subject"). One undo step;
    /// returns [track, clip].
    #[wasm_bindgen(js_name = cutoutCopyAbove)]
    pub fn cutout_copy_above(
        &mut self,
        clip: &str,
        from: f64,
        to: f64,
        cutout: &str,
        label: &str,
    ) -> Result<Vec<String>, JsError> {
        let (t, c) = self
            .inner
            .cutout_copy_above(
                clip,
                flicks(from, "from")?,
                flicks(to, "to")?,
                cutout,
                label,
            )
            .map_err(err)?;
        Ok(vec![t, c])
    }

    /// Fit to fill: speed a clip so it lasts `length` flicks from its start,
    /// nothing else moving. One undo step; returns the new speed.
    #[wasm_bindgen(js_name = fitToFill)]
    pub fn fit_to_fill(&mut self, clip: &str, length: f64) -> Result<u32, JsError> {
        self.inner
            .fit_to_fill(clip, flicks(length, "length")?)
            .map_err(err)
    }

    /// Blur part of the picture: a silent copy of video clip `clip` between
    /// `from` and `to` (flicks) on a new top track, cut to the mask and
    /// blurred (`blur` 1..1000). One undo step; returns [track, clip].
    #[wasm_bindgen(js_name = blurCopyAbove)]
    #[allow(clippy::too_many_arguments)]
    pub fn blur_copy_above(
        &mut self,
        clip: &str,
        from: f64,
        to: f64,
        ellipse: bool,
        x: u16,
        y: u16,
        width: u16,
        height: u16,
        feather: u16,
        blur: u16,
        label: &str,
    ) -> Result<Vec<String>, JsError> {
        let mask = ClipMask {
            ellipse,
            x,
            y,
            width,
            height,
            feather,
            invert: false,
        };
        let (t, c) = self
            .inner
            .blur_copy_above(
                clip,
                flicks(from, "from")?,
                flicks(to, "to")?,
                mask,
                blur,
                label,
            )
            .map_err(err)?;
        Ok(vec![t, c])
    }

    /// Spotlight part of the picture: a darkened copy of the clip on a new
    /// top track with an ellipse or box (`mask`) cut out of it. `dim` is in
    /// thousandths of a stop. One undo step; returns [track id, clip id].
    #[wasm_bindgen(js_name = spotlightCopyAbove)]
    #[allow(clippy::too_many_arguments)]
    pub fn spotlight_copy_above(
        &mut self,
        clip: &str,
        from: f64,
        to: f64,
        ellipse: bool,
        x: u16,
        y: u16,
        width: u16,
        height: u16,
        feather: u16,
        dim: u16,
        label: &str,
    ) -> Result<Vec<String>, JsError> {
        let mask = ClipMask {
            ellipse,
            x,
            y,
            width,
            height,
            feather,
            invert: false,
        };
        let (t, c) = self
            .inner
            .spotlight_copy_above(
                clip,
                flicks(from, "from")?,
                flicks(to, "to")?,
                mask,
                dim,
                label,
            )
            .map_err(err)?;
        Ok(vec![t, c])
    }

    /// Rounded corners, border and drop shadow for video clips `clipsJson`
    /// (a JSON list of ids); a plain frame takes it off. One undo step;
    /// returns how many clips changed.
    #[wasm_bindgen(js_name = setClipFrames)]
    pub fn set_clip_frames(
        &mut self,
        clips_json: &str,
        radius: u16,
        border: u16,
        border_color: &str,
        shadow: u16,
        label: &str,
    ) -> Result<u32, JsError> {
        let ids: Vec<String> =
            serde_json::from_str(clips_json).map_err(|e| JsError::new(&format!("clips: {e}")))?;
        let frame = ClipFrame {
            radius,
            border,
            border_color: border_color.to_string(),
            shadow,
        };
        let n = self
            .inner
            .set_clip_frames(&ids, &frame, label)
            .map_err(err)?;
        Ok(n as u32)
    }

    /// Mirror clips `clipsJson` (a JSON list of ids): `flip` bit 1 left to
    /// right, bit 2 upside down, 0 as shot. One undo step; returns how many
    /// clips changed.
    #[wasm_bindgen(js_name = setClipsDisabled)]
    pub fn set_clips_disabled(&mut self, clips_json: &str, disabled: bool) -> Result<u32, JsError> {
        let ids: Vec<String> =
            serde_json::from_str(clips_json).map_err(|e| JsError::new(&format!("clips: {e}")))?;
        let n = self.inner.set_clips_disabled(&ids, disabled).map_err(err)?;
        Ok(n as u32)
    }

    /// Link clips (JSON list of two or more ids) so they are selected and
    /// moved together; one undo step. Returns the link id.
    #[wasm_bindgen(js_name = linkClips)]
    pub fn link_clips(&mut self, clips_json: &str) -> Result<String, JsError> {
        let ids: Vec<String> = serde_json::from_str(clips_json)
            .map_err(|e| JsError::new(&format!("bad clip list: {e}")))?;
        self.inner.link_clips(&ids).map_err(err)
    }

    /// Unlink clips (JSON list of ids) and every clip linked to them; one
    /// undo step. Returns how many changed.
    #[wasm_bindgen(js_name = unlinkClips)]
    pub fn unlink_clips(&mut self, clips_json: &str) -> Result<u32, JsError> {
        let ids: Vec<String> = serde_json::from_str(clips_json)
            .map_err(|e| JsError::new(&format!("bad clip list: {e}")))?;
        let n = self.inner.unlink_clips(&ids).map_err(err)?;
        Ok(n as u32)
    }

    /// Mute (or unmute) the sound of clips (JSON list of ids), keeping the
    /// picture; one undo step. Returns how many changed.
    #[wasm_bindgen(js_name = setClipsMuted)]
    pub fn set_clips_muted(&mut self, clips_json: &str, muted: bool) -> Result<u32, JsError> {
        let ids: Vec<String> = serde_json::from_str(clips_json)
            .map_err(|e| JsError::new(&format!("bad clip list: {e}")))?;
        let n = self.inner.set_clips_muted(&ids, muted).map_err(err)?;
        Ok(n as u32)
    }

    #[wasm_bindgen(js_name = setClipsFlip)]
    pub fn set_clips_flip(&mut self, clips_json: &str, flip: u8) -> Result<u32, JsError> {
        let ids: Vec<String> =
            serde_json::from_str(clips_json).map_err(|e| JsError::new(&format!("clips: {e}")))?;
        let n = self.inner.set_clips_flip(&ids, flip).map_err(err)?;
        Ok(n as u32)
    }

    /// Step clips `clipsJson` (a JSON list of ids) to `fps` pictures a second
    /// for a stop-motion look (6, 8, 12 or 15), or smooth with 0. One undo
    /// step; returns how many clips changed.
    #[wasm_bindgen(js_name = setClipsStopMotion)]
    pub fn set_clips_stop_motion(&mut self, clips_json: &str, fps: u8) -> Result<u32, JsError> {
        let ids: Vec<String> =
            serde_json::from_str(clips_json).map_err(|e| JsError::new(&format!("clips: {e}")))?;
        let n = self.inner.set_clips_stop_motion(&ids, fps).map_err(err)?;
        Ok(n as u32)
    }

    /// Fill the frame around video clips `clipsJson` (a JSON list of ids)
    /// with a blurred copy of their picture, or not. One undo step; returns
    /// how many clips changed.
    #[wasm_bindgen(js_name = setClipsBlurFill)]
    pub fn set_clips_blur_fill(
        &mut self,
        clips_json: &str,
        on: bool,
        label: &str,
    ) -> Result<u32, JsError> {
        let ids: Vec<String> =
            serde_json::from_str(clips_json).map_err(|e| JsError::new(&format!("clips: {e}")))?;
        let n = self
            .inner
            .set_clips_blur_fill(&ids, on, label)
            .map_err(err)?;
        Ok(n as u32)
    }

    /// Make title `clip` move with video clip `target`'s (tracked) mask, or
    /// stop with an empty `target`. One undo step.
    #[wasm_bindgen(js_name = setClipFollow)]
    pub fn set_clip_follow(&mut self, clip: &str, target: &str) -> Result<(), JsError> {
        self.inner.set_clip_follow(clip, target).map_err(err)
    }

    /// Store a 3D LUT: `size` points per side, values 0..65535, red fastest.
    #[wasm_bindgen(js_name = addLut)]
    pub fn add_lut(&mut self, name: &str, size: u16, data: &[u16]) -> Result<String, JsError> {
        self.inner.add_lut(name, size, data).map_err(err)
    }

    /// A stored LUT's values, or undefined. Its size is in the view.
    #[wasm_bindgen(js_name = lutData)]
    pub fn lut_data(&self, id: &str) -> Option<Vec<u16>> {
        self.inner.lut_data(id).map(|(_, d)| d)
    }

    #[wasm_bindgen(js_name = removeLut)]
    pub fn remove_lut(&mut self, id: &str) -> Result<(), JsError> {
        self.inner.remove_lut(id).map_err(err)
    }

    /// Apply a LUT to a clip (`lut` undefined takes it off); `mix` in thousandths.
    #[wasm_bindgen(js_name = setClipLut)]
    pub fn set_clip_lut(
        &mut self,
        clip: &str,
        lut: Option<String>,
        mix: u16,
    ) -> Result<(), JsError> {
        self.inner
            .set_clip_lut(clip, lut.as_deref(), mix)
            .map_err(err)
    }

    /// Hold the frame at timeline time `at` (flicks) for `hold` flicks; returns the still's id.
    #[wasm_bindgen(js_name = freezeFrame)]
    pub fn freeze_frame(&mut self, clip: &str, at: f64, hold: f64) -> Result<String, JsError> {
        self.inner
            .freeze_frame(clip, flicks(at, "at")?, flicks(hold, "hold")?)
            .map_err(err)
    }

    /// Chroma key a clip: `color` 0xRRGGBB, the rest in thousandths. `color` below 0 takes the key off.
    #[wasm_bindgen(js_name = setClipKey)]
    pub fn set_clip_key(
        &mut self,
        clip: &str,
        color: i32,
        tolerance: u16,
        softness: u16,
        spill: u16,
    ) -> Result<(), JsError> {
        let key = u32::try_from(color).ok().map(|color| ChromaKey {
            color,
            tolerance,
            softness,
            spill,
        });
        self.inner.set_clip_key(clip, key).map_err(err)
    }

    /// Luma key: keep brightness `low`..=`high` (thousandths) with a soft
    /// edge 0..=500; `on` false takes it off.
    #[wasm_bindgen(js_name = setClipLumaKey)]
    pub fn set_clip_luma_key(
        &mut self,
        clip: &str,
        on: bool,
        low: u16,
        high: u16,
        softness: u16,
    ) -> Result<(), JsError> {
        let key = on.then_some(fw_project::LumaKey {
            low,
            high,
            softness,
        });
        self.inner.set_clip_luma_key(clip, key).map_err(err)
    }

    /// Tone curves as JSON `{"master": [[x, y], ...], "red": ..., "green":
    /// ..., "blue": ...}`, points in thousandths; empty lists are straight.
    #[wasm_bindgen(js_name = setClipCurves)]
    pub fn set_clip_curves(&mut self, clip: &str, json: &str) -> Result<(), JsError> {
        let dto: CurvesDto =
            serde_json::from_str(json).map_err(|e| JsError::new(&format!("curves: {e}")))?;
        let curves = ClipCurves::from(dto);
        self.inner.set_clip_curves(clip, &curves).map_err(err)
    }

    /// HSL qualifier as JSON (`QualifierDto` fields, camelCase), or `null`
    /// to take it off.
    #[wasm_bindgen(js_name = setClipQualifier)]
    pub fn set_clip_qualifier(&mut self, clip: &str, json: &str) -> Result<(), JsError> {
        let dto: Option<QualifierDto> =
            serde_json::from_str(json).map_err(|e| JsError::new(&format!("qualifier: {e}")))?;
        let q = dto.map(ClipQualifier::from);
        self.inner.set_clip_qualifier(clip, q).map_err(err)
    }

    /// Tracked mask path as flat `[at, x, y, ...]` (flicks, thousandths);
    /// empty stops tracking.
    #[wasm_bindgen(js_name = setMaskPath)]
    pub fn set_mask_path(&mut self, clip: &str, flat: &[f64]) -> Result<(), JsError> {
        if flat.len() % 3 != 0 {
            return Err(JsError::new("a mask path needs time, x and y per key"));
        }
        let keys: Vec<fw_project::MaskKey> = flat
            .as_chunks::<3>()
            .0
            .iter()
            .map(|k| {
                Ok(fw_project::MaskKey {
                    at: flicks(k[0], "time")?,
                    x: k[1].round().clamp(0.0, 1000.0) as u16,
                    y: k[2].round().clamp(0.0, 1000.0) as u16,
                })
            })
            .collect::<Result<_, JsError>>()?;
        self.inner.set_mask_path(clip, &keys).map_err(err)
    }

    /// Shape mask: centre and size in thousandths of the picture, feather
    /// 0..=500. `on` false takes it off.
    #[wasm_bindgen(js_name = setClipMask)]
    #[allow(clippy::too_many_arguments)]
    pub fn set_clip_mask(
        &mut self,
        clip: &str,
        on: bool,
        ellipse: bool,
        x: u16,
        y: u16,
        width: u16,
        height: u16,
        feather: u16,
        invert: bool,
    ) -> Result<(), JsError> {
        let mask = on.then_some(ClipMask {
            ellipse,
            x,
            y,
            width,
            height,
            feather,
            invert,
        });
        self.inner.set_clip_mask(clip, mask).map_err(err)
    }

    /// A clip's effects as `[blur, sharpen, vignette, glow, grain, denoise, smooth skin]`,
    /// each in thousandths (0 = off).
    #[wasm_bindgen(js_name = setClipEffects)]
    pub fn set_clip_effects(&mut self, clip: &str, fx: &[u16]) -> Result<(), JsError> {
        self.inner
            .set_clip_effects(clip, effects_of(fx)?)
            .map_err(err)
    }

    /// A ready-made look in one undo step: grade and curves as JSON (as for
    /// setClipGrade and setClipCurves), effects as `[blur, sharpen,
    /// vignette, glow, grain, denoise]`.
    #[wasm_bindgen(js_name = applyLook)]
    pub fn apply_look(
        &mut self,
        clip: &str,
        grade: &str,
        curves: &str,
        fx: &[u16],
        label: &str,
    ) -> Result<(), JsError> {
        let g: GradeDto = serde_json::from_str(grade)
            .map_err(|e| JsError::new(&format!("bad colour values: {e}")))?;
        let dto: CurvesDto =
            serde_json::from_str(curves).map_err(|e| JsError::new(&format!("curves: {e}")))?;
        let curves = ClipCurves::from(dto);
        let fx = effects_of(fx)?;
        self.inner
            .apply_look(clip, &g.into(), &curves, fx, label)
            .map_err(err)
    }

    /// A still's whole look (`LookDto` as JSON, camelCase) onto every clip in
    /// `clips` (JSON list of ids), as one undo step named `label`.
    #[wasm_bindgen(js_name = applyLookTo)]
    pub fn apply_look_to(&mut self, clips: &str, look: &str, label: &str) -> Result<(), JsError> {
        let ids: Vec<String> =
            serde_json::from_str(clips).map_err(|e| JsError::new(&format!("clips: {e}")))?;
        let d: LookDto =
            serde_json::from_str(look).map_err(|e| JsError::new(&format!("look: {e}")))?;
        let look = fw_project::Look {
            grade: d.grade.into(),
            curves: d.curves.into(),
            effects: ClipEffects {
                blur: d.effects.blur,
                sharpen: d.effects.sharpen,
                vignette: d.effects.vignette,
                glow: d.effects.glow,
                grain: d.effects.grain,
                denoise: d.effects.denoise,
                smooth_skin: d.effects.smooth_skin,
                rgb_split: d.effects.rgb_split,
                shake: d.effects.shake,
                posterize: d.effects.posterize,
                vhs: d.effects.vhs,
                kaleidoscope: d.effects.kaleidoscope,
                tilt_shift: d.effects.tilt_shift,
                bulge: d.effects.bulge,
                glitch: d.effects.glitch,
                halftone: d.effects.halftone,
                zoom_blur: d.effects.zoom_blur,
                cartoon: d.effects.cartoon,
                pixelate: d.effects.pixelate,
                sketch: d.effects.sketch,
                ripple: d.effects.ripple,
                neon_edges: d.effects.neon_edges,
                swirl: d.effects.swirl,
                outline: d.effects.outline,
                drop_shadow: d.effects.drop_shadow,
                lens_flare: d.effects.lens_flare,
            },
            qualifier: d.qualifier.map(ClipQualifier::from),
            lut: d.lut,
            lut_mix: d.lut_mix,
        };
        let refs: Vec<&str> = ids.iter().map(String::as_str).collect();
        self.inner.apply_look_to(&refs, &look, label).map_err(err)
    }

    /// Keep a sped-up or slowed clip's pitch (time-stretch), or let it follow the speed.
    /// Remove the background: "people", "subject", or "" for the whole picture.
    #[wasm_bindgen(js_name = setClipCutout)]
    pub fn set_clip_cutout(&mut self, clip: &str, kind: &str) -> Result<(), JsError> {
        self.inner.set_clip_cutout(clip, kind).map_err(err)
    }

    /// Keep only the clicked object: x, y in thousandths, at media flicks (f64).
    #[wasm_bindgen(js_name = setClipCutoutObject)]
    pub fn set_clip_cutout_object(
        &mut self,
        clip: &str,
        x: u16,
        y: u16,
        at: f64,
    ) -> Result<(), JsError> {
        let at = flicks(at, "time")?;
        self.inner
            .set_clip_cutout_object(clip, x, y, at)
            .map_err(err)
    }

    /// Blur faces, 1..=100, or 0 to show them.
    #[wasm_bindgen(js_name = setClipFaceBlur)]
    pub fn set_clip_face_blur(&mut self, clip: &str, amount: u16) -> Result<(), JsError> {
        self.inner.set_clip_face_blur(clip, amount).map_err(err)
    }

    /// How faces are hidden: "blur", "pixelate" or "bar". One undo step.
    #[wasm_bindgen(js_name = setClipFaceStyle)]
    pub fn set_clip_face_style(&mut self, clip: &str, style: &str) -> Result<(), JsError> {
        self.inner.set_clip_face_style(clip, style).map_err(err)
    }

    #[wasm_bindgen(js_name = setClipFrameBlend)]
    pub fn set_clip_frame_blend(&mut self, clip: &str, on: bool) -> Result<(), JsError> {
        self.inner.set_clip_frame_blend(clip, on).map_err(err)
    }

    #[wasm_bindgen(js_name = setClipSlowFrames)]
    pub fn set_clip_slow_frames(&mut self, clip: &str, mode: &str) -> Result<(), JsError> {
        self.inner.set_clip_slow_frames(clip, mode).map_err(err)
    }

    /// A voice effect ("" = off; see fw_project VOICES).
    #[wasm_bindgen(js_name = setClipVoice)]
    pub fn set_clip_voice(&mut self, clip: &str, voice: &str) -> Result<(), JsError> {
        self.inner.set_clip_voice(clip, voice).map_err(err)
    }

    /// Motion blur shutter in thousandths of a frame (0 = off).
    #[wasm_bindgen(js_name = setClipMotionBlur)]
    pub fn set_clip_motion_blur(&mut self, clip: &str, shutter: u16) -> Result<(), JsError> {
        self.inner.set_clip_motion_blur(clip, shutter).map_err(err)
    }

    #[wasm_bindgen(js_name = setClipUpscale)]
    pub fn set_clip_upscale(&mut self, clip: &str, on: bool) -> Result<(), JsError> {
        self.inner.set_clip_upscale(clip, on).map_err(err)
    }

    #[wasm_bindgen(js_name = setClipKeepPitch)]
    pub fn set_clip_keep_pitch(&mut self, clip: &str, keep: bool) -> Result<(), JsError> {
        self.inner.set_clip_keep_pitch(clip, keep).map_err(err)
    }

    /// Follow a video clip with `bounces` (1..4) copies that play backwards
    /// and forwards in turn; later clips move later. Returns the copies' ids.
    #[wasm_bindgen(js_name = boomerang)]
    pub fn boomerang(&mut self, clip: &str, bounces: u8) -> Result<Vec<String>, JsError> {
        self.inner.boomerang(clip, bounces).map_err(err)
    }

    /// Join a clip with the next one when the cut between them changed
    /// nothing (a through edit). Returns the joined clip's id.
    #[wasm_bindgen(js_name = joinClip)]
    pub fn join_clip(&mut self, clip: &str) -> Result<String, JsError> {
        self.inner.join_clip(clip).map_err(err)
    }

    /// Play a clip backwards, or forwards again.
    #[wasm_bindgen(js_name = setClipReversed)]
    pub fn set_clip_reversed(&mut self, clip: &str, reversed: bool) -> Result<(), JsError> {
        self.inner.set_clip_reversed(clip, reversed).map_err(err)
    }

    /// Clip speed in thousandths (1000 = normal); later clips on the track move.
    #[wasm_bindgen(js_name = setClipSpeed)]
    pub fn set_clip_speed(&mut self, clip: &str, speed: u32) -> Result<(), JsError> {
        self.inner.set_clip_speed(clip, speed).map_err(err)
    }

    /// Ramp a clip's speed through `speeds` (thousandths), one part per
    /// value, each playing an equal share of its media; one undo step.
    /// Returns the parts' ids in order.
    /// Cut a clip at several timeline times (flicks) as one undo step;
    /// returns the new clips' ids, earliest first.
    #[wasm_bindgen(js_name = splitClipAt)]
    pub fn split_clip_at(&mut self, clip: &str, times: &[f64]) -> Result<Vec<String>, JsError> {
        let times = times
            .iter()
            .map(|&t| flicks(t, "times"))
            .collect::<Result<Vec<_>, _>>()?;
        self.inner.split_clip_at(clip, &times).map_err(err)
    }

    /// Cut stretches out of a clip and close the gaps, one undo step.
    /// `ranges` is flat [start, end, start, end, ...] in timeline flicks;
    /// returns the flicks removed.
    #[wasm_bindgen(js_name = cutRanges)]
    pub fn cut_ranges(&mut self, clip: &str, ranges: &[f64]) -> Result<f64, JsError> {
        if ranges.len() % 2 != 0 {
            return Err(JsError::new("ranges must come in start, end pairs"));
        }
        let pairs = ranges
            .chunks(2)
            .map(|p| Ok((flicks(p[0], "range start")?, flicks(p[1], "range end")?)))
            .collect::<Result<Vec<_>, JsError>>()?;
        Ok(self.inner.cut_ranges(clip, &pairs).map_err(err)?.raw() as f64)
    }

    /// Play timeline ranges of a clip `times` thousandths faster and pull
    /// later clips left, one undo step named `label`. `ranges` is flat
    /// [start, end, ...] in timeline flicks; returns the flicks saved.
    #[wasm_bindgen(js_name = speedUpRanges)]
    pub fn speed_up_ranges(
        &mut self,
        clip: &str,
        ranges: &[f64],
        times: u32,
        label: &str,
    ) -> Result<f64, JsError> {
        if ranges.len() % 2 != 0 {
            return Err(JsError::new("ranges must come in start, end pairs"));
        }
        let pairs = ranges
            .chunks(2)
            .map(|p| Ok((flicks(p[0], "range start")?, flicks(p[1], "range end")?)))
            .collect::<Result<Vec<_>, JsError>>()?;
        Ok(self
            .inner
            .speed_up_ranges(clip, &pairs, times, label)
            .map_err(err)?
            .raw() as f64)
    }

    /// Replace a clip by pieces of its media back to back (fit music to a
    /// length). `pieces` is flat [sourceIn, duration, ...] in flicks. One undo
    /// step; returns the pieces' ids in order.
    #[wasm_bindgen(js_name = remixClip)]
    pub fn remix_clip(
        &mut self,
        clip: &str,
        pieces: &[f64],
        join_fade: f64,
        end_fade: f64,
        label: &str,
    ) -> Result<Vec<String>, JsError> {
        if pieces.len() % 2 != 0 {
            return Err(JsError::new("pieces must come in in-point, length pairs"));
        }
        let list = pieces
            .chunks(2)
            .map(|p| {
                Ok((
                    flicks(p[0], "piece in-point")?,
                    flicks(p[1], "piece length")?,
                ))
            })
            .collect::<Result<Vec<_>, JsError>>()?;
        self.inner
            .remix_clip(
                clip,
                &list,
                flicks(join_fade, "join fade")?,
                flicks(end_fade, "end fade")?,
                label,
            )
            .map_err(err)
    }

    #[wasm_bindgen(js_name = speedRamp)]
    pub fn speed_ramp(&mut self, clip: &str, speeds: &[u32]) -> Result<Vec<String>, JsError> {
        self.inner.speed_ramp(clip, speeds).map_err(err)
    }

    /// Add or replace a transform keyframe at media time `at` (flicks); the
    /// transform is JSON as for `setClipTransform`.
    #[wasm_bindgen(js_name = setTransformKey)]
    pub fn set_transform_key(
        &mut self,
        clip: &str,
        at: f64,
        transform: &str,
    ) -> Result<(), JsError> {
        let t: TransformDto = serde_json::from_str(transform)
            .map_err(|e| JsError::new(&format!("bad transform values: {e}")))?;
        self.inner
            .set_transform_key(clip, flicks(at, "at")?, &t.into())
            .map_err(err)
    }

    /// Replace a clip's transform keyframes in one undo step: JSON
    /// `[{at, transform}]` with `at` in media flicks; `[]` clears them.
    #[wasm_bindgen(js_name = setTransformKeys)]
    pub fn set_transform_keys(
        &mut self,
        clip: &str,
        keys: &str,
        label: &str,
    ) -> Result<(), JsError> {
        let parsed: Vec<KeyDto> = serde_json::from_str(keys)
            .map_err(|e| JsError::new(&format!("bad keyframe list: {e}")))?;
        let keys = parsed
            .into_iter()
            .map(|k| {
                Ok(fw_project::TransformKey {
                    at: Flicks(k.at),
                    transform: k.transform.into(),
                    ease: parse_ease(&k.ease)?,
                })
            })
            .collect::<Result<Vec<_>, JsError>>()?;
        self.inner
            .set_transform_keys(clip, &keys, label)
            .map_err(err)
    }

    /// Several clips' transform keyframes in one undo step: JSON
    /// `[[clipId, [{at, transform, ease?}]], ...]`, `at` in media flicks.
    #[wasm_bindgen(js_name = setManyTransformKeys)]
    pub fn set_many_transform_keys(&mut self, list: &str, label: &str) -> Result<(), JsError> {
        let parsed: Vec<(String, Vec<KeyDto>)> = serde_json::from_str(list)
            .map_err(|e| JsError::new(&format!("bad keyframe list: {e}")))?;
        let list = parsed
            .into_iter()
            .map(|(clip, keys)| {
                let keys = keys
                    .into_iter()
                    .map(|k| {
                        Ok(fw_project::TransformKey {
                            at: Flicks(k.at),
                            transform: k.transform.into(),
                            ease: parse_ease(&k.ease)?,
                        })
                    })
                    .collect::<Result<Vec<_>, JsError>>()?;
                Ok((clip, keys))
            })
            .collect::<Result<Vec<_>, JsError>>()?;
        self.inner
            .set_many_transform_keys(&list, label)
            .map_err(err)
    }

    /// Add or replace an opacity (thousandths) or volume (millibels)
    /// keyframe at media time `at` (flicks). `level` is "opacity" or "volume".
    /// Replace several clips' opacity or volume keys in one undo step.
    /// `edits` is JSON: `[{"clip": id, "keys": [{"at": flicks, "value": n}]}]`.
    #[wasm_bindgen(js_name = setLevelKeys)]
    pub fn set_level_keys(&mut self, level: &str, edits: &str, label: &str) -> Result<(), JsError> {
        let parsed: Vec<ClipKeysDto> = serde_json::from_str(edits)
            .map_err(|e| JsError::new(&format!("bad keyframe list: {e}")))?;
        let edits = parsed
            .into_iter()
            .map(|c| {
                let keys = c
                    .keys
                    .into_iter()
                    .map(|k| {
                        Ok(fw_project::LevelKey {
                            at: Flicks(k.at),
                            value: k.value,
                            ease: parse_ease(&k.ease)?,
                        })
                    })
                    .collect::<Result<Vec<_>, JsError>>()?;
                Ok((c.clip, keys))
            })
            .collect::<Result<Vec<_>, JsError>>()?;
        self.inner
            .set_level_keys(parse_level(level)?, &edits, label)
            .map_err(err)
    }

    /// Lay the tone media over `ranges` (flick pairs) on a new "Bleeps"
    /// track and set the volume keys in `mutes` (JSON like setLevelKeys), as
    /// one undo step. Returns the tone clips' ids.
    #[wasm_bindgen(js_name = bleep)]
    pub fn bleep(
        &mut self,
        tone: &str,
        ranges: &[f64],
        mutes: &str,
    ) -> Result<Vec<String>, JsError> {
        if ranges.len() % 2 != 0 {
            return Err(JsError::new("ranges must come in pairs"));
        }
        let rs = ranges
            .chunks(2)
            .map(|r| Ok((flicks(r[0], "from")?, flicks(r[1], "to")?)))
            .collect::<Result<Vec<_>, JsError>>()?;
        let parsed: Vec<ClipKeysDto> = serde_json::from_str(mutes)
            .map_err(|e| JsError::new(&format!("bad keyframe list: {e}")))?;
        let mutes = parsed
            .into_iter()
            .map(|c| {
                let keys = c
                    .keys
                    .into_iter()
                    .map(|k| {
                        Ok(fw_project::LevelKey {
                            at: Flicks(k.at),
                            value: k.value,
                            ease: parse_ease(&k.ease)?,
                        })
                    })
                    .collect::<Result<Vec<_>, JsError>>()?;
                Ok((c.clip, keys))
            })
            .collect::<Result<Vec<_>, JsError>>()?;
        self.inner.bleep(tone, &rs, &mutes).map_err(err)
    }

    /// A slideshow as one undo step: JSON `slides` `[{media, duration,
    /// keys: [{at, transform, ease?}], transition?: [length, kind]}]` back to
    /// back on `track` from `start`, and `music` (JSON `{track, media,
    /// duration, fadeOut}` or empty) underneath. Returns the new clip ids.
    #[wasm_bindgen(js_name = makeSlideshow)]
    pub fn make_slideshow(
        &mut self,
        track: &str,
        start: f64,
        slides: &str,
        music: &str,
    ) -> Result<Vec<String>, JsError> {
        let parsed: Vec<SlideDto> = serde_json::from_str(slides)
            .map_err(|e| JsError::new(&format!("bad slide list: {e}")))?;
        let slides = parsed
            .into_iter()
            .map(|s| {
                let keys = s
                    .keys
                    .into_iter()
                    .map(|k| {
                        Ok(fw_project::TransformKey {
                            at: Flicks(k.at),
                            transform: k.transform.into(),
                            ease: parse_ease(&k.ease)?,
                        })
                    })
                    .collect::<Result<Vec<_>, JsError>>()?;
                Ok(fw_project::Slide {
                    media: s.media,
                    duration: Flicks(s.duration),
                    keys,
                    transition: s.transition.map(|(l, k)| (Flicks(l), k)),
                })
            })
            .collect::<Result<Vec<_>, JsError>>()?;
        let music = if music.is_empty() {
            None
        } else {
            let m: SlideMusicDto = serde_json::from_str(music)
                .map_err(|e| JsError::new(&format!("bad music: {e}")))?;
            Some(fw_project::SlideMusic {
                track: m.track,
                media: m.media,
                duration: Flicks(m.duration),
                fade_out: Flicks(m.fade_out),
            })
        };
        self.inner
            .make_slideshow(track, flicks(start, "start")?, &slides, music.as_ref())
            .map_err(err)
    }

    #[wasm_bindgen(js_name = setLevelKey)]
    pub fn set_level_key(
        &mut self,
        clip: &str,
        level: &str,
        at: f64,
        value: i32,
    ) -> Result<(), JsError> {
        self.inner
            .set_level_key(clip, parse_level(level)?, flicks(at, "at")?, value)
            .map_err(err)
    }

    /// Move a keyframe from media time `from` to `to` (flicks). `prop` is
    /// "transform", "opacity" or "volume".
    #[wasm_bindgen(js_name = moveKey)]
    pub fn move_key(&mut self, clip: &str, prop: &str, from: f64, to: f64) -> Result<(), JsError> {
        let (from, to) = (flicks(from, "from")?, flicks(to, "to")?);
        if prop == "transform" {
            self.inner.move_transform_key(clip, from, to).map_err(err)
        } else {
            self.inner
                .move_level_key(clip, parse_level(prop)?, from, to)
                .map_err(err)
        }
    }

    /// Set how a property moves on from its key at media time `at` (flicks),
    /// or from every key when `at` is undefined. `prop` is "transform",
    /// "opacity" or "volume"; `ease` one of the easing names.
    #[wasm_bindgen(js_name = setKeyEase)]
    pub fn set_key_ease(
        &mut self,
        clip: &str,
        prop: &str,
        at: Option<f64>,
        ease: &str,
    ) -> Result<(), JsError> {
        let at = match at {
            Some(a) => Some(flicks(a, "at")?),
            None => None,
        };
        let ease = parse_ease(ease)?;
        if prop == "transform" {
            self.inner.set_transform_ease(clip, at, ease).map_err(err)
        } else {
            self.inner
                .set_level_ease(clip, parse_level(prop)?, at, ease)
                .map_err(err)
        }
    }

    /// Remove the opacity or volume keyframe at `at`, or all of them when `at` is undefined.
    #[wasm_bindgen(js_name = deleteLevelKey)]
    pub fn delete_level_key(
        &mut self,
        clip: &str,
        level: &str,
        at: Option<f64>,
    ) -> Result<(), JsError> {
        let at = match at {
            Some(a) => Some(flicks(a, "at")?),
            None => None,
        };
        self.inner
            .delete_level_key(clip, parse_level(level)?, at)
            .map_err(err)
    }

    /// Remove the keyframe at media time `at`, or all of them when `at` is undefined.
    #[wasm_bindgen(js_name = deleteTransformKey)]
    pub fn delete_transform_key(&mut self, clip: &str, at: Option<f64>) -> Result<(), JsError> {
        let at = match at {
            Some(a) => Some(flicks(a, "at")?),
            None => None,
        };
        self.inner.delete_transform_key(clip, at).map_err(err)
    }

    /// Copy clips to new places as one step. `items` is JSON
    /// `[[clipId, trackId, startFlicks], ...]`; returns the new ids as JSON.
    #[wasm_bindgen(js_name = pasteClips)]
    pub fn paste_clips(&mut self, items: &str) -> Result<String, JsError> {
        let raw: Vec<(String, String, f64)> = serde_json::from_str(items)
            .map_err(|e| JsError::new(&format!("bad paste list: {e}")))?;
        let mut list = Vec::with_capacity(raw.len());
        for (c, t, s) in raw {
            list.push((c, t, flicks(s, "start")?));
        }
        let ids = self.inner.paste_clips(&list).map_err(err)?;
        serde_json::to_string(&ids).map_err(|e| JsError::new(&e.to_string()))
    }

    /// Paste clips at `at` and push everything from there on later by their
    /// length, on every unlocked track (markers too). Same JSON as
    /// `pasteClips`; one undo step.
    #[wasm_bindgen(js_name = pasteInsert)]
    pub fn paste_insert(&mut self, items: &str, at: f64) -> Result<String, JsError> {
        let raw: Vec<(String, String, f64)> = serde_json::from_str(items)
            .map_err(|e| JsError::new(&format!("bad paste list: {e}")))?;
        let mut list = Vec::with_capacity(raw.len());
        for (c, t, s) in raw {
            list.push((c, t, flicks(s, "start")?));
        }
        let ids = self
            .inner
            .paste_insert(&list, flicks(at, "at")?)
            .map_err(err)?;
        serde_json::to_string(&ids).map_err(|e| JsError::new(&e.to_string()))
    }

    /// Push everything from `at` on later by `span` on every unlocked track
    /// (clips crossing `at` are cut, markers move too). One undo step.
    #[wasm_bindgen(js_name = insertSpace)]
    pub fn insert_space(&mut self, at: f64, span: f64) -> Result<(), JsError> {
        self.inner
            .insert_space(flicks(at, "at")?, flicks(span, "span")?)
            .map_err(err)
    }

    /// Move clips together: JSON `[[clipId, trackId, startFlicks], ...]`.
    #[wasm_bindgen(js_name = moveClips)]
    pub fn move_clips(&mut self, items: &str) -> Result<(), JsError> {
        let raw: Vec<(String, String, f64)> = serde_json::from_str(items)
            .map_err(|e| JsError::new(&format!("bad move list: {e}")))?;
        let mut list = Vec::with_capacity(raw.len());
        for (c, t, s) in raw {
            list.push((c, t, flicks(s, "start")?));
        }
        self.inner.move_clips(&list).map_err(err)
    }

    /// Give clips new starts and lengths together: JSON
    /// `[[clipId, startFlicks, durationFlicks], ...]`; one undo step.
    #[wasm_bindgen(js_name = retimeClips)]
    pub fn retime_clips(&mut self, items: &str, label: &str) -> Result<(), JsError> {
        let raw: Vec<(String, f64, f64)> = serde_json::from_str(items)
            .map_err(|e| JsError::new(&format!("bad retime list: {e}")))?;
        let mut list = Vec::with_capacity(raw.len());
        for (c, s, d) in raw {
            list.push((c, flicks(s, "start")?, flicks(d, "duration")?));
        }
        self.inner.retime_clips(&list, label).map_err(err)
    }

    /// Throw away what a failed edit wrote before it failed. Returns
    /// whether there was anything.
    #[wasm_bindgen(js_name = rollbackPending)]
    pub fn rollback_pending(&mut self) -> bool {
        self.inner.rollback_pending()
    }

    /// Add an empty timeline (tracks V1 and A1). Returns its sequence id.
    #[wasm_bindgen(js_name = newSequence)]
    pub fn new_sequence(&mut self, name: &str) -> Result<String, JsError> {
        self.inner.new_sequence(name).map_err(err)
    }

    /// Remove a timeline, its clips and every clip that plays it.
    #[wasm_bindgen(js_name = deleteSequence)]
    pub fn delete_sequence(&mut self, seq: &str) -> Result<(), JsError> {
        self.inner.delete_sequence(seq).map_err(err)
    }

    /// Fold clips (JSON `[clipId, ...]`) into one compound clip named
    /// `name`. Returns the compound clip's id.
    #[wasm_bindgen(js_name = makeCompound)]
    pub fn make_compound(&mut self, ids: &str, name: &str) -> Result<String, JsError> {
        let ids: Vec<String> =
            serde_json::from_str(ids).map_err(|e| JsError::new(&format!("bad id list: {e}")))?;
        self.inner.make_compound(&ids, name).map_err(err)
    }

    /// Put a compound clip's clips back on the timeline. Returns JSON
    /// `[clipId, ...]` of the clips put back.
    #[wasm_bindgen(js_name = breakCompound)]
    pub fn break_compound(&mut self, clip: &str) -> Result<String, JsError> {
        let ids = self.inner.break_compound(clip).map_err(err)?;
        serde_json::to_string(&ids).map_err(|e| JsError::new(&e.to_string()))
    }

    /// Add a track inside a compound clip's sequence. Returns its id.
    #[wasm_bindgen(js_name = addSequenceTrack)]
    pub fn add_sequence_track(
        &mut self,
        seq: &str,
        kind: &str,
        name: &str,
    ) -> Result<String, JsError> {
        let kind = match kind {
            "video" => TrackKind::Video,
            "audio" => TrackKind::Audio,
            other => return Err(JsError::new(&format!("unknown track kind {other}"))),
        };
        self.inner.add_sequence_track(seq, kind, name).map_err(err)
    }

    #[wasm_bindgen(js_name = renameSequence)]
    pub fn rename_sequence(&mut self, seq: &str, name: &str) -> Result<(), JsError> {
        self.inner.rename_sequence(seq, name).map_err(err)
    }

    /// Remove clips together: JSON `[clipId, ...]`.
    #[wasm_bindgen(js_name = deleteClips)]
    pub fn delete_clips(&mut self, ids: &str) -> Result<(), JsError> {
        let ids: Vec<String> =
            serde_json::from_str(ids).map_err(|e| JsError::new(&format!("bad id list: {e}")))?;
        self.inner.delete_clips(&ids).map_err(err)
    }

    #[wasm_bindgen(js_name = renameTrack)]
    pub fn rename_track(&mut self, track: &str, name: &str) -> Result<(), JsError> {
        self.inner.rename_track(track, name).map_err(err)
    }

    /// Remove a track with its clips.
    #[wasm_bindgen(js_name = deleteTrack)]
    pub fn delete_track(&mut self, track: &str) -> Result<(), JsError> {
        self.inner.delete_track(track).map_err(err)
    }

    /// Copy a track and its clips next to it ("V1 copy"); returns the new id.
    #[wasm_bindgen(js_name = duplicateTrack)]
    pub fn duplicate_track(&mut self, track: &str) -> Result<String, JsError> {
        self.inner.duplicate_track(track).map_err(err)
    }

    /// Move a track to `to` in the track order (0 = first).
    #[wasm_bindgen(js_name = moveTrack)]
    pub fn move_track(&mut self, track: &str, to: u32) -> Result<(), JsError> {
        self.inner.move_track(track, to as usize).map_err(err)
    }

    /// "cross", "black", "white", a wipe, slide or push ("wipe-left" ...)
    /// or "zoom".
    #[wasm_bindgen(js_name = setDissolveKind)]
    pub fn set_dissolve_kind(&mut self, clip: &str, kind: &str) -> Result<(), JsError> {
        self.inner.set_dissolve_kind(clip, kind).map_err(err)
    }

    /// Mute, solo, hide and lock switches of a track.
    #[wasm_bindgen(js_name = setTrackFlags)]
    pub fn set_track_flags(
        &mut self,
        track: &str,
        muted: bool,
        solo: bool,
        hidden: bool,
        locked: bool,
    ) -> Result<(), JsError> {
        self.inner
            .set_track_flags(
                track,
                fw_project::TrackFlags {
                    muted,
                    solo,
                    hidden,
                    locked,
                },
            )
            .map_err(err)
    }

    /// Track EQ (millibels per band, -1500..=1500), then switches as
    /// bits: 1 voice compressor, 2 clean-up (rumble cut and noise gate),
    /// 4 de-esser, 8 reverb, 16 limiter.
    #[wasm_bindgen(js_name = setTrackFx)]
    pub fn set_track_fx(
        &mut self,
        track: &str,
        eq_low: i32,
        eq_mid: i32,
        eq_high: i32,
        switches: u32,
    ) -> Result<(), JsError> {
        self.inner
            .set_track_fx(track, &track_fx(eq_low, eq_mid, eq_high, switches))
            .map_err(err)
    }

    /// Clips' own sound processing (JSON list of ids), EQ and switch bits as
    /// for `setTrackFx`; all flat and off clears it. One undo step.
    #[wasm_bindgen(js_name = setClipSoundFx)]
    pub fn set_clip_sound_fx(
        &mut self,
        clips: &str,
        eq_low: i32,
        eq_mid: i32,
        eq_high: i32,
        switches: u32,
    ) -> Result<(), JsError> {
        let ids: Vec<String> = serde_json::from_str(clips)
            .map_err(|e| JsError::new(&format!("bad clip list: {e}")))?;
        self.inner
            .set_clip_sound_fx(&ids, &track_fx(eq_low, eq_mid, eq_high, switches))
            .map_err(err)
    }

    /// Add a mix bus; returns its id.
    #[wasm_bindgen(js_name = addMixBus)]
    pub fn add_mix_bus(&mut self, name: &str) -> Result<String, JsError> {
        self.inner.add_mix_bus(name).map_err(err)
    }

    /// Rename a mix bus, set its fader (millibels) or mute it.
    #[wasm_bindgen(js_name = setMixBus)]
    pub fn set_mix_bus(
        &mut self,
        bus: &str,
        name: &str,
        millibels: i32,
        muted: bool,
    ) -> Result<(), JsError> {
        self.inner
            .set_mix_bus(bus, name, millibels, muted)
            .map_err(err)
    }

    /// A mix bus's EQ and switches, as setTrackFx.
    #[wasm_bindgen(js_name = setMixBusFx)]
    pub fn set_mix_bus_fx(
        &mut self,
        bus: &str,
        eq_low: i32,
        eq_mid: i32,
        eq_high: i32,
        switches: u32,
    ) -> Result<(), JsError> {
        self.inner
            .set_mix_bus_fx(bus, &track_fx(eq_low, eq_mid, eq_high, switches))
            .map_err(err)
    }

    /// Delete a mix bus; tracks routed to it go to the master.
    #[wasm_bindgen(js_name = deleteMixBus)]
    pub fn delete_mix_bus(&mut self, bus: &str) -> Result<(), JsError> {
        self.inner.delete_mix_bus(bus).map_err(err)
    }

    /// Route a track's output to a bus ("" for the master) and its send to
    /// a bus ("" for none) at `send_mb` millibels.
    #[wasm_bindgen(js_name = routeTrack)]
    pub fn route_track(
        &mut self,
        track: &str,
        out: &str,
        send: &str,
        send_mb: i32,
    ) -> Result<(), JsError> {
        self.inner
            .route_track(
                track,
                &fw_project::TrackRouting {
                    out: out.to_string(),
                    send: send.to_string(),
                    send_mb,
                },
            )
            .map_err(err)
    }

    /// Track fader in millibels (-6000..=1200).
    /// Track stereo position, -100 (left) to 100 (right).
    #[wasm_bindgen(js_name = setTrackPan)]
    pub fn set_track_pan(&mut self, track: &str, pan: i16) -> Result<(), JsError> {
        self.inner.set_track_pan(track, pan).map_err(err)
    }

    #[wasm_bindgen(js_name = setTrackVolume)]
    pub fn set_track_volume(&mut self, track: &str, millibels: i32) -> Result<(), JsError> {
        self.inner.set_track_volume(track, millibels).map_err(err)
    }

    /// Add a marker at `at` flicks; returns its id.
    /// Replace the project's beats (timeline flicks); empty clears them.
    #[wasm_bindgen(js_name = setBeats)]
    pub fn set_beats(&mut self, beats: &[f64]) -> Result<(), JsError> {
        let beats = beats
            .iter()
            .map(|&t| flicks(t, "beat"))
            .collect::<Result<Vec<_>, _>>()?;
        self.inner.set_beats(&beats).map_err(err)
    }

    #[wasm_bindgen(js_name = addMarker)]
    pub fn add_marker(&mut self, at: f64, name: &str) -> Result<String, JsError> {
        self.inner
            .add_marker(flicks(at, "marker time")?, name)
            .map_err(err)
    }

    #[wasm_bindgen(js_name = setMarker)]
    pub fn set_marker(&mut self, id: &str, at: f64, name: &str) -> Result<(), JsError> {
        self.inner
            .set_marker(id, flicks(at, "marker time")?, name)
            .map_err(err)
    }

    /// A marker's colour ("" for the default), note and done tick, as one undo step.
    #[wasm_bindgen(js_name = setMarkerNote)]
    pub fn set_marker_note(
        &mut self,
        id: &str,
        colour: &str,
        note: &str,
        done: bool,
    ) -> Result<(), JsError> {
        self.inner
            .set_marker_note(id, colour, note, done)
            .map_err(err)
    }

    /// A marker covering from..to; returns its id.
    #[wasm_bindgen(js_name = addRangeMarker)]
    pub fn add_range_marker(&mut self, from: f64, to: f64, name: &str) -> Result<String, JsError> {
        self.inner
            .add_range_marker(
                flicks(from, "marker start")?,
                flicks(to, "marker end")?,
                name,
            )
            .map_err(err)
    }

    /// Many markers as one undo step: a JSON list of {at, name, length?}
    /// (flicks); returns their ids.
    #[wasm_bindgen(js_name = addMarkers)]
    pub fn add_markers(&mut self, list: &str) -> Result<Vec<String>, JsError> {
        #[derive(serde::Deserialize)]
        struct M {
            at: i64,
            name: String,
            #[serde(default)]
            length: i64,
        }
        let list: Vec<M> = serde_json::from_str(list)
            .map_err(|e| JsError::new(&format!("bad marker list: {e}")))?;
        let list: Vec<(Flicks, String, Flicks)> = list
            .into_iter()
            .map(|m| (Flicks(m.at), m.name, Flicks(m.length)))
            .collect();
        self.inner.add_markers(&list).map_err(err)
    }

    /// How long a marker runs (0 makes it a point marker).
    #[wasm_bindgen(js_name = setMarkerLength)]
    pub fn set_marker_length(&mut self, id: &str, length: f64) -> Result<(), JsError> {
        self.inner
            .set_marker_length(id, flicks(length, "marker length")?)
            .map_err(err)
    }

    #[wasm_bindgen(js_name = deleteMarker)]
    pub fn delete_marker(&mut self, id: &str) -> Result<(), JsError> {
        self.inner.delete_marker(id).map_err(err)
    }

    /// Add a title clip on a video track; returns its id.
    /// Add several titles (a JSON array of looks as setTitle) that all run
    /// from `start` for `duration`, each on its own video track, as one undo
    /// step named `label`; returns their ids.
    #[wasm_bindgen(js_name = stackTitles)]
    pub fn stack_titles(
        &mut self,
        start: f64,
        duration: f64,
        styles: &str,
        label: &str,
    ) -> Result<Vec<String>, JsError> {
        let raw: Vec<serde_json::Value> = serde_json::from_str(styles)
            .map_err(|e| JsError::new(&format!("bad title list: {e}")))?;
        let list = raw
            .iter()
            .map(|v| parse_title(&v.to_string()))
            .collect::<Result<Vec<_>, _>>()?;
        self.inner
            .stack_titles(
                flicks(start, "start")?,
                flicks(duration, "duration")?,
                &list,
                label,
            )
            .map_err(err)
    }

    /// Add a title with a whole look (JSON as setTitle), as one undo step
    /// named `label`; returns its id.
    #[wasm_bindgen(js_name = insertStyledTitle)]
    pub fn insert_styled_title(
        &mut self,
        track: &str,
        start: f64,
        duration: f64,
        style: &str,
        label: &str,
    ) -> Result<String, JsError> {
        let style = parse_title(style)?;
        self.inner
            .insert_styled_title(
                track,
                flicks(start, "start")?,
                flicks(duration, "duration")?,
                &style,
                label,
            )
            .map_err(err)
    }

    #[wasm_bindgen(js_name = insertTitle)]
    pub fn insert_title(
        &mut self,
        track: &str,
        start: f64,
        duration: f64,
        text: &str,
    ) -> Result<String, JsError> {
        self.inner
            .insert_title(
                track,
                flicks(start, "start")?,
                flicks(duration, "duration")?,
                text,
            )
            .map_err(err)
    }

    /// Add an adjustment layer on video track `track`; returns its id.
    #[wasm_bindgen(js_name = insertAdjustment)]
    pub fn insert_adjustment(
        &mut self,
        track: &str,
        start: f64,
        duration: f64,
    ) -> Result<String, JsError> {
        self.inner
            .insert_adjustment(
                track,
                flicks(start, "start")?,
                flicks(duration, "duration")?,
            )
            .map_err(err)
    }

    /// Give every title on `clip`'s track the look of `style` (JSON, as for
    /// setTitle), each keeping its text; returns how many changed.
    #[wasm_bindgen(js_name = restyleTitlesLike)]
    pub fn restyle_titles_like(&mut self, clip: &str, style: &str) -> Result<u32, JsError> {
        let style = parse_title(style)?;
        self.inner
            .restyle_titles_like(clip, &style)
            .map(|n| n as u32)
            .map_err(err)
    }

    /// Change a title; `style` is JSON {text, size, color, x, y, backdrop}.
    #[wasm_bindgen(js_name = setTitle)]
    pub fn set_title(&mut self, clip: &str, style: &str) -> Result<(), JsError> {
        let style = parse_title(style)?;
        self.inner.set_title(clip, &style).map_err(err)
    }

    /// Put subtitle cues on a new video track named `name`, in one undo
    /// step; returns the track id. `cues` is JSON
    /// `[{"start": flicks, "duration": flicks, "text": "..."}]` and `style`
    /// is a title style JSON (its text is ignored).
    /// Another editor's timeline as JSON `{"tracks": [{"kind", "name",
    /// "clips": [{"media", "start", "sourceIn", "duration", "speed",
    /// "reversed", "dissolve"}]}], "markers": [{"at", "name"}]}` (times in
    /// flicks), added as new tracks in one undo step. Returns their ids.
    #[wasm_bindgen(js_name = importTimeline)]
    pub fn import_timeline(&mut self, json: &str) -> Result<Vec<String>, JsError> {
        let d: TimelineDto =
            serde_json::from_str(json).map_err(|e| JsError::new(&format!("timeline: {e}")))?;
        let tracks: Vec<fw_project::ImportTrack> = d
            .tracks
            .into_iter()
            .map(|t| {
                let kind = match t.kind.as_str() {
                    "video" => TrackKind::Video,
                    "audio" => TrackKind::Audio,
                    _ => return Err(JsError::new("track kind must be \"video\" or \"audio\"")),
                };
                let clips = t
                    .clips
                    .into_iter()
                    .map(|c| fw_project::ImportClip {
                        media: c.media,
                        start: Flicks(c.start),
                        source_in: Flicks(c.source_in),
                        duration: Flicks(c.duration),
                        speed: c.speed,
                        reversed: c.reversed,
                        dissolve: Flicks(c.dissolve),
                        silent: c.silent,
                    })
                    .collect();
                Ok(fw_project::ImportTrack {
                    kind,
                    name: t.name,
                    clips,
                })
            })
            .collect::<Result<_, _>>()?;
        let markers: Vec<(Flicks, String)> = d
            .markers
            .into_iter()
            .map(|m| (Flicks(m.at), m.name))
            .collect();
        let label = d.label.as_deref().unwrap_or("Import timeline");
        self.inner.add_tracks(&tracks, &markers, label).map_err(err)
    }

    #[wasm_bindgen(js_name = importSubtitles)]
    pub fn import_subtitles(
        &mut self,
        name: &str,
        cues: &str,
        style: &str,
    ) -> Result<String, JsError> {
        let parsed: Vec<CueDto> =
            serde_json::from_str(cues).map_err(|e| JsError::new(&format!("bad cue list: {e}")))?;
        let cues: Vec<(Flicks, Flicks, String)> = parsed
            .into_iter()
            .map(|c| (Flicks(c.start), Flicks(c.duration), c.text))
            .collect();
        let style = parse_title(style)?;
        self.inner
            .import_subtitles(name, &cues, &style)
            .map_err(err)
    }

    /// Magnetic move: close the clip's old place, insert it at `at` on
    /// `track` (snapped out of any clip it lands in). Returns where it landed.
    #[wasm_bindgen(js_name = magneticMove)]
    pub fn magnetic_move(&mut self, clip: &str, track: &str, at: f64) -> Result<f64, JsError> {
        self.inner
            .magnetic_move(clip, track, flicks(at, "at")?)
            .map(|f| f.raw() as f64)
            .map_err(err)
    }

    /// Delete clips (JSON list of ids) and close every gap they leave.
    #[wasm_bindgen(js_name = rippleDeleteClips)]
    pub fn ripple_delete_clips(&mut self, ids: &str) -> Result<(), JsError> {
        let ids: Vec<String> =
            serde_json::from_str(ids).map_err(|e| JsError::new(&format!("bad id list: {e}")))?;
        self.inner.ripple_delete_clips(&ids).map_err(err)
    }

    /// Captions with word times (auto captions), one undo step; returns the new track.
    #[wasm_bindgen(js_name = importCaptions)]
    pub fn import_captions(
        &mut self,
        name: &str,
        cues: &str,
        style: &str,
    ) -> Result<String, JsError> {
        let cues = parse_cues(cues)?;
        let style = parse_title(style)?;
        self.inner.import_captions(name, &cues, &style).map_err(err)
    }

    /// Translated captions on a new track, hiding `source` ("" for none), one
    /// undo step; returns the new track.
    #[wasm_bindgen(js_name = importTranslation)]
    pub fn import_translation(
        &mut self,
        name: &str,
        cues: &str,
        style: &str,
        source: &str,
    ) -> Result<String, JsError> {
        let cues = parse_cues(cues)?;
        let style = parse_title(style)?;
        self.inner
            .import_translation(name, &cues, &style, source)
            .map_err(err)
    }

    /// Extract many stretches (pairs of flicks, flat) in one undo step named
    /// `label`; captions lose the words inside. Returns flicks removed.
    #[wasm_bindgen(js_name = removeRanges)]
    pub fn remove_ranges(&mut self, ranges: &[f64], label: &str) -> Result<f64, JsError> {
        if ranges.len() % 2 != 0 {
            return Err(JsError::new("ranges must come in pairs"));
        }
        let rs = ranges
            .chunks(2)
            .map(|r| Ok((flicks(r[0], "from")?, flicks(r[1], "to")?)))
            .collect::<Result<Vec<_>, JsError>>()?;
        self.inner
            .remove_ranges(&rs, label)
            .map(|f| f.raw() as f64)
            .map_err(err)
    }

    /// Remove `from..to` from every unlocked track; `close_gap` extracts (closes up), else lifts.
    #[wasm_bindgen(js_name = removeRange)]
    pub fn remove_range(&mut self, from: f64, to: f64, close_gap: bool) -> Result<u32, JsError> {
        self.inner
            .remove_range(flicks(from, "from")?, flicks(to, "to")?, close_gap)
            .map(|n| n as u32)
            .map_err(err)
    }

    #[wasm_bindgen(js_name = rippleDelete)]
    pub fn ripple_delete(&mut self, clip: &str) -> Result<(), JsError> {
        self.inner.ripple_delete(clip).map_err(err)
    }

    /// `opacity` in thousandths, 0..=1000.
    #[wasm_bindgen(js_name = setClipOpacity)]
    pub fn set_clip_opacity(&mut self, clip: &str, opacity: u32) -> Result<(), JsError> {
        self.inner.set_clip_opacity(clip, opacity).map_err(err)
    }

    /// `blend` is "normal", "screen", "multiply" or "add".
    #[wasm_bindgen(js_name = setClipBlend)]
    pub fn set_clip_blend(&mut self, clip: &str, blend: &str) -> Result<(), JsError> {
        let mode = BlendMode::parse(blend)
            .ok_or_else(|| JsError::new(&format!("unknown blend mode {blend}")))?;
        self.inner.set_clip_blend(clip, mode).map_err(err)
    }

    /// Label of the undone step, or undefined.
    pub fn undo(&mut self) -> Result<Option<String>, JsError> {
        self.inner.undo().map_err(err)
    }

    pub fn redo(&mut self) -> Result<Option<String>, JsError> {
        self.inner.redo().map_err(err)
    }

    /// History labels, oldest first.
    pub fn history(&self) -> Vec<String> {
        self.inner.history().to_vec()
    }

    /// Steps that can be redone, the next one last.
    #[wasm_bindgen(js_name = redoHistory)]
    pub fn redo_history(&self) -> Vec<String> {
        self.inner.redo_history().to_vec()
    }

    /// The whole project as JSON (see `ViewDto`).
    #[wasm_bindgen(js_name = viewJson)]
    pub fn view_json(&self) -> String {
        view_json(&self.inner.view())
    }
}

fn track_fx(eq_low: i32, eq_mid: i32, eq_high: i32, switches: u32) -> fw_project::TrackFx {
    let on = |bit: u32| switches & bit != 0;
    fw_project::TrackFx {
        eq_low,
        eq_mid,
        eq_high,
        compressor: on(1),
        clean: on(2),
        de_ess: on(4),
        reverb: on(8),
        limiter: on(16),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MixBusDto<'a> {
    id: &'a str,
    name: &'a str,
    volume_mb: i32,
    muted: bool,
    eq: [i32; 3],
    compressor: bool,
    clean: bool,
    de_ess: bool,
    reverb: bool,
    limiter: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ViewDto<'a> {
    name: &'a str,
    fps_num: u32,
    fps_den: u32,
    width: u32,
    height: u32,
    sample_rate: u32,
    media: Vec<MediaDto<'a>>,
    tracks: Vec<TrackDto<'a>>,
    markers: Vec<MarkerDto<'a>>,
    luts: Vec<LutDto<'a>>,
    beats: Vec<i64>,
    bins: Vec<BinDto<'a>>,
    mix_buses: Vec<MixBusDto<'a>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    sequences: Vec<SequenceDto<'a>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    favourites: Vec<FavouriteDto<'a>>,
}

#[derive(Serialize)]
struct FavouriteDto<'a> {
    id: &'a str,
    media: &'a str,
    from: i64,
    to: i64,
    #[serde(skip_serializing_if = "str::is_empty")]
    name: &'a str,
}

#[derive(Serialize)]
struct SequenceDto<'a> {
    id: &'a str,
    name: &'a str,
    media: &'a str,
    tracks: Vec<TrackDto<'a>>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    timeline: bool,
}

#[derive(Serialize)]
struct LutDto<'a> {
    id: &'a str,
    name: &'a str,
    size: u16,
}

#[derive(Serialize)]
struct MarkerDto<'a> {
    id: &'a str,
    at: i64,
    name: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    colour: Option<&'a str>,
    #[serde(skip_serializing_if = "str::is_empty")]
    note: &'a str,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    done: bool,
    #[serde(skip_serializing_if = "is_zero_i64")]
    length: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MediaDto<'a> {
    id: &'a str,
    name: &'a str,
    fingerprint: &'a str,
    duration: i64,
    has_video: bool,
    has_audio: bool,
    still: bool,
    #[serde(skip_serializing_if = "is_zero_u8")]
    rating: u8,
    #[serde(skip_serializing_if = "<[_]>::is_empty")]
    tags: &'a [String],
    #[serde(skip_serializing_if = "str::is_empty")]
    note: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SoundFxDto {
    eq: [i32; 3],
    compressor: bool,
    clean: bool,
    de_ess: bool,
    reverb: bool,
    limiter: bool,
}

fn sound_fx_dto(fx: &fw_project::TrackFx) -> Option<SoundFxDto> {
    (*fx != fw_project::TrackFx::default()).then_some(SoundFxDto {
        eq: [fx.eq_low, fx.eq_mid, fx.eq_high],
        compressor: fx.compressor,
        clean: fx.clean,
        de_ess: fx.de_ess,
        reverb: fx.reverb,
        limiter: fx.limiter,
    })
}

fn is_centre(v: &i16) -> bool {
    *v == 0
}

fn parse_cues(cues: &str) -> Result<Vec<fw_project::Cue>, JsError> {
    let parsed: Vec<CueDto> =
        serde_json::from_str(cues).map_err(|e| JsError::new(&format!("bad cue list: {e}")))?;
    Ok(parsed
        .into_iter()
        .map(|c| {
            let words = c.words.iter().map(|w| (w[0], w[1])).collect();
            (Flicks(c.start), Flicks(c.duration), c.text, words)
        })
        .collect())
}

fn is_zero_u16(v: &u16) -> bool {
    *v == 0
}

fn is_zero_u8(v: &u8) -> bool {
    *v == 0
}

fn is_zero_i64(v: &i64) -> bool {
    *v == 0
}

#[derive(Serialize)]
struct BinDto<'a> {
    id: &'a str,
    name: &'a str,
    query: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TrackDto<'a> {
    id: &'a str,
    kind: &'static str,
    name: &'a str,
    muted: bool,
    solo: bool,
    hidden: bool,
    locked: bool,
    volume_mb: i32,
    #[serde(skip_serializing_if = "is_centre")]
    pan: i16,
    eq: [i32; 3],
    compressor: bool,
    clean: bool,
    de_ess: bool,
    reverb: bool,
    limiter: bool,
    #[serde(skip_serializing_if = "str::is_empty")]
    out_bus: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    send_bus: &'a str,
    send_mb: i32,
    clips: Vec<ClipDto<'a>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ClipDto<'a> {
    id: &'a str,
    media: &'a str,
    start: i64,
    source_in: i64,
    duration: i64,
    opacity: u16,
    blend: &'static str,
    volume_mb: i32,
    #[serde(skip_serializing_if = "is_centre")]
    pan: i16,
    #[serde(skip_serializing_if = "Option::is_none")]
    sound_fx: Option<SoundFxDto>,
    #[serde(skip_serializing_if = "str::is_empty")]
    label: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    name: &'a str,
    fade_in: i64,
    fade_out: i64,
    dissolve: i64,
    dissolve_kind: &'a str,
    // Defaults are left out (the view types read absent as neutral), which
    // keeps the view JSON and its parse small on big timelines.
    #[serde(skip_serializing_if = "Option::is_none")]
    grade: Option<GradeDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    transform: Option<TransformDto>,
    speed: u32,
    keep_pitch: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    frame_blend: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    upscale: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    interpolate: bool,
    #[serde(skip_serializing_if = "is_zero_u16")]
    motion_blur: u16,
    #[serde(skip_serializing_if = "str::is_empty")]
    voice: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    cutout: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    cutout_at: &'a str,
    #[serde(skip_serializing_if = "is_zero_u16")]
    face_blur: u16,
    #[serde(skip_serializing_if = "str::is_empty")]
    face_style: &'a str,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    freeze: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    silent: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    reversed: bool,
    lut: &'a str,
    lut_mix: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    key: Option<KeyerDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    luma_key: Option<LumaKeyDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    mask: Option<MaskDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    frame: Option<FrameDto<'a>>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    blur_fill: bool,
    #[serde(skip_serializing_if = "str::is_empty")]
    follow: &'a str,
    #[serde(skip_serializing_if = "is_zero_u8")]
    stop_fps: u8,
    #[serde(skip_serializing_if = "is_zero_u8")]
    flip: u8,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    disabled: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    muted: bool,
    #[serde(skip_serializing_if = "str::is_empty")]
    link: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    curves: Option<CurvesDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    qualifier: Option<QualifierDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    effects: Option<EffectsDto>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    transform_keys: Vec<KeyDto>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    opacity_keys: Vec<LevelKeyDto>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    volume_keys: Vec<LevelKeyDto>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pan_keys: Vec<LevelKeyDto>,
    /// Effect keys by effect name; effects with no keys are left out.
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    effect_keys: std::collections::BTreeMap<&'static str, Vec<LevelKeyDto>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<TitleDto<'a>>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    adjustment: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    mask_path: Vec<MaskKeyDto>,
}

#[derive(Serialize)]
struct MaskKeyDto {
    at: i64,
    x: u16,
    y: u16,
}

#[derive(Serialize, serde::Deserialize)]
struct LevelKeyDto {
    at: i64,
    value: i32,
    #[serde(default = "linear", skip_serializing_if = "is_linear")]
    ease: String,
}

fn linear() -> String {
    "linear".into()
}

fn is_linear(ease: &str) -> bool {
    ease == "linear"
}

fn parse_ease(ease: &str) -> Result<fw_project::Ease, JsError> {
    fw_project::Ease::parse(ease).ok_or_else(|| JsError::new(&format!("unknown easing {ease:?}")))
}

#[derive(serde::Deserialize)]
struct ClipKeysDto {
    clip: String,
    keys: Vec<LevelKeyDto>,
}

fn level_dtos(keys: &[fw_project::LevelKey]) -> Vec<LevelKeyDto> {
    keys.iter()
        .map(|k| LevelKeyDto {
            at: k.at.raw(),
            value: k.value,
            ease: k.ease.name().into(),
        })
        .collect()
}

fn parse_level(level: &str) -> Result<fw_project::Level, JsError> {
    fw_project::Level::parse(level)
        .ok_or_else(|| JsError::new(&format!("unknown keyframe property {level:?}")))
}

#[derive(Serialize, serde::Deserialize)]
struct KeyDto {
    at: i64,
    transform: TransformDto,
    #[serde(default = "linear", skip_serializing_if = "is_linear")]
    ease: String,
}

#[derive(serde::Deserialize)]
struct SlideDto {
    media: String,
    duration: i64,
    #[serde(default)]
    keys: Vec<KeyDto>,
    #[serde(default)]
    transition: Option<(i64, String)>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SlideMusicDto {
    track: String,
    media: String,
    duration: i64,
    #[serde(default)]
    fade_out: i64,
}

#[derive(Serialize, serde::Deserialize, Default)]
#[serde(default)]
struct EffectsDto {
    blur: u16,
    sharpen: u16,
    vignette: u16,
    glow: u16,
    grain: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    denoise: u16,
    #[serde(rename = "smoothSkin", skip_serializing_if = "is_zero_u16")]
    smooth_skin: u16,
    #[serde(rename = "rgbSplit", skip_serializing_if = "is_zero_u16")]
    rgb_split: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    shake: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    posterize: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    vhs: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    kaleidoscope: u16,
    #[serde(rename = "tiltShift", skip_serializing_if = "is_zero_u16")]
    tilt_shift: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    bulge: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    glitch: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    halftone: u16,
    #[serde(rename = "zoomBlur", skip_serializing_if = "is_zero_u16")]
    zoom_blur: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    cartoon: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    pixelate: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    sketch: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    ripple: u16,
    #[serde(rename = "neonEdges", skip_serializing_if = "is_zero_u16")]
    neon_edges: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    swirl: u16,
    #[serde(skip_serializing_if = "is_zero_u16")]
    outline: u16,
    #[serde(rename = "dropShadow", skip_serializing_if = "is_zero_u16")]
    drop_shadow: u16,
    #[serde(rename = "lensFlare", skip_serializing_if = "is_zero_u16")]
    lens_flare: u16,
}

/// `[blur, sharpen, vignette, glow, grain, denoise, smooth skin]` (the last two may be left off).
fn effects_of(fx: &[u16]) -> Result<ClipEffects, JsError> {
    if !(5..=26).contains(&fx.len()) {
        return Err(JsError::new("effects need five to twenty-six amounts"));
    }
    Ok(ClipEffects {
        blur: fx[0],
        sharpen: fx[1],
        vignette: fx[2],
        glow: fx[3],
        grain: fx[4],
        denoise: fx.get(5).copied().unwrap_or(0),
        smooth_skin: fx.get(6).copied().unwrap_or(0),
        rgb_split: fx.get(7).copied().unwrap_or(0),
        shake: fx.get(8).copied().unwrap_or(0),
        posterize: fx.get(9).copied().unwrap_or(0),
        vhs: fx.get(10).copied().unwrap_or(0),
        kaleidoscope: fx.get(11).copied().unwrap_or(0),
        tilt_shift: fx.get(12).copied().unwrap_or(0),
        bulge: fx.get(13).copied().unwrap_or(0),
        glitch: fx.get(14).copied().unwrap_or(0),
        halftone: fx.get(15).copied().unwrap_or(0),
        zoom_blur: fx.get(16).copied().unwrap_or(0),
        cartoon: fx.get(17).copied().unwrap_or(0),
        pixelate: fx.get(18).copied().unwrap_or(0),
        sketch: fx.get(19).copied().unwrap_or(0),
        ripple: fx.get(20).copied().unwrap_or(0),
        neon_edges: fx.get(21).copied().unwrap_or(0),
        swirl: fx.get(22).copied().unwrap_or(0),
        outline: fx.get(23).copied().unwrap_or(0),
        drop_shadow: fx.get(24).copied().unwrap_or(0),
        lens_flare: fx.get(25).copied().unwrap_or(0),
    })
}

#[derive(Serialize, serde::Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CurvesDto {
    master: Vec<(u16, u16)>,
    red: Vec<(u16, u16)>,
    green: Vec<(u16, u16)>,
    blue: Vec<(u16, u16)>,
    hue_hue: Vec<(u16, u16)>,
    hue_sat: Vec<(u16, u16)>,
    hue_lum: Vec<(u16, u16)>,
}

impl From<CurvesDto> for ClipCurves {
    fn from(d: CurvesDto) -> Self {
        Self {
            master: d.master,
            red: d.red,
            green: d.green,
            blue: d.blue,
            hue_hue: d.hue_hue,
            hue_sat: d.hue_sat,
            hue_lum: d.hue_lum,
        }
    }
}

impl From<&ClipCurves> for CurvesDto {
    fn from(c: &ClipCurves) -> Self {
        Self {
            master: c.master.clone(),
            red: c.red.clone(),
            green: c.green.clone(),
            blue: c.blue.clone(),
            hue_hue: c.hue_hue.clone(),
            hue_sat: c.hue_sat.clone(),
            hue_lum: c.hue_lum.clone(),
        }
    }
}

#[derive(Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct QualifierDto {
    hue: u16,
    hue_width: u16,
    sat_min: u16,
    sat_max: u16,
    luma_min: u16,
    luma_max: u16,
    soft: u16,
    hue_shift: i16,
    sat: u16,
    luma: i16,
}

impl From<QualifierDto> for ClipQualifier {
    fn from(d: QualifierDto) -> Self {
        Self {
            hue: d.hue,
            hue_width: d.hue_width,
            sat_min: d.sat_min,
            sat_max: d.sat_max,
            luma_min: d.luma_min,
            luma_max: d.luma_max,
            soft: d.soft,
            hue_shift: d.hue_shift,
            sat: d.sat,
            luma: d.luma,
        }
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct LookDto {
    grade: GradeDto,
    #[serde(default)]
    curves: CurvesDto,
    #[serde(default)]
    effects: EffectsDto,
    #[serde(default)]
    qualifier: Option<QualifierDto>,
    #[serde(default)]
    lut: String,
    #[serde(default)]
    lut_mix: u16,
}

#[derive(Serialize)]
struct LumaKeyDto {
    low: u16,
    high: u16,
    softness: u16,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FrameDto<'a> {
    radius: u16,
    border: u16,
    border_color: &'a str,
    shadow: u16,
}

#[derive(Serialize)]
struct MaskDto {
    shape: &'static str,
    x: u16,
    y: u16,
    width: u16,
    height: u16,
    feather: u16,
    invert: bool,
}

#[derive(Serialize)]
struct KeyerDto {
    color: u32,
    tolerance: u16,
    softness: u16,
    spill: u16,
}

#[derive(Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct TransformDto {
    x: i32,
    y: i32,
    scale: i32,
    rotation: i32,
    crop_left: i32,
    crop_right: i32,
    crop_top: i32,
    crop_bottom: i32,
}

impl From<fw_project::Transform> for TransformDto {
    fn from(t: fw_project::Transform) -> Self {
        let [
            x,
            y,
            scale,
            rotation,
            crop_left,
            crop_right,
            crop_top,
            crop_bottom,
        ] = t.values();
        Self {
            x,
            y,
            scale,
            rotation,
            crop_left,
            crop_right,
            crop_top,
            crop_bottom,
        }
    }
}

impl From<TransformDto> for fw_project::Transform {
    fn from(t: TransformDto) -> Self {
        Self::from_values([
            t.x,
            t.y,
            t.scale,
            t.rotation,
            t.crop_left,
            t.crop_right,
            t.crop_top,
            t.crop_bottom,
        ])
    }
}

#[derive(Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct GradeDto {
    exposure: i32,
    contrast: i32,
    saturation: i32,
    temperature: i32,
    tint: i32,
    lift: i32,
    gamma: i32,
    gain: i32,
    #[serde(default)]
    offset: i32,
    #[serde(default)]
    lift_x: i32,
    #[serde(default)]
    lift_y: i32,
    #[serde(default)]
    gamma_x: i32,
    #[serde(default)]
    gamma_y: i32,
    #[serde(default)]
    gain_x: i32,
    #[serde(default)]
    gain_y: i32,
    #[serde(default)]
    offset_x: i32,
    #[serde(default)]
    offset_y: i32,
}

impl From<fw_project::Grade> for GradeDto {
    fn from(g: fw_project::Grade) -> Self {
        Self {
            exposure: g.exposure,
            contrast: g.contrast,
            saturation: g.saturation,
            temperature: g.temperature,
            tint: g.tint,
            lift: g.lift,
            gamma: g.gamma,
            gain: g.gain,
            offset: g.offset,
            lift_x: g.lift_x,
            lift_y: g.lift_y,
            gamma_x: g.gamma_x,
            gamma_y: g.gamma_y,
            gain_x: g.gain_x,
            gain_y: g.gain_y,
            offset_x: g.offset_x,
            offset_y: g.offset_y,
        }
    }
}

impl From<GradeDto> for fw_project::Grade {
    fn from(g: GradeDto) -> Self {
        Self {
            exposure: g.exposure,
            contrast: g.contrast,
            saturation: g.saturation,
            temperature: g.temperature,
            tint: g.tint,
            lift: g.lift,
            gamma: g.gamma,
            gain: g.gain,
            offset: g.offset,
            lift_x: g.lift_x,
            lift_y: g.lift_y,
            gamma_x: g.gamma_x,
            gamma_y: g.gamma_y,
            gain_x: g.gain_x,
            gain_y: g.gain_y,
            offset_x: g.offset_x,
            offset_y: g.offset_y,
        }
    }
}

fn parse_title(style: &str) -> Result<fw_project::TitleStyle, JsError> {
    let t: TitleDto =
        serde_json::from_str(style).map_err(|e| JsError::new(&format!("bad title style: {e}")))?;
    Ok(fw_project::TitleStyle {
        text: t.text.into_owned(),
        size: t.size,
        color: t.color.into_owned(),
        x: t.x,
        y: t.y,
        backdrop: t.backdrop,
        font: t.font.into_owned(),
        weight: t.weight,
        align: t.align.into_owned(),
        outline: t.outline,
        animation: t.animation.into_owned(),
        color2: t.color2.into_owned(),
        outline_color: t.outline_color.into_owned(),
        shadow: t.shadow,
        glow: t.glow,
        shape: t.shape.into_owned(),
        shape_w: t.shape_w,
        shape_h: t.shape_h,
        shape_fill: t.shape_fill.into_owned(),
        shape_stroke: t.shape_stroke,
        shape_stroke_color: t.shape_stroke_color.into_owned(),
        radius: t.radius,
        particles: t.particles.into_owned(),
        particle_count: t.particle_count,
        particle_color: t.particle_color.into_owned(),
        visual: t.visual.into_owned(),
        visual_color: t.visual_color.into_owned(),
        path: t.path.into_owned(),
        bend: t.bend,
        words: t.words.iter().map(|w| (w[0], w[1])).collect(),
    })
}

#[derive(serde::Deserialize)]
struct TimelineDto {
    tracks: Vec<ImportTrackDto>,
    #[serde(default)]
    markers: Vec<ImportMarkerDto>,
    /// Undo step name; "Import timeline" when left out.
    #[serde(default)]
    label: Option<String>,
}

#[derive(serde::Deserialize)]
struct ImportTrackDto {
    kind: String,
    name: String,
    clips: Vec<ImportClipDto>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportClipDto {
    media: String,
    start: i64,
    source_in: i64,
    duration: i64,
    #[serde(default = "normal_speed")]
    speed: u32,
    #[serde(default)]
    reversed: bool,
    #[serde(default)]
    dissolve: i64,
    #[serde(default)]
    silent: bool,
}

fn normal_speed() -> u32 {
    1000
}

#[derive(serde::Deserialize)]
struct ImportMarkerDto {
    at: i64,
    name: String,
}

#[derive(serde::Deserialize)]
struct CueDto {
    start: i64,
    duration: i64,
    text: String,
    /// (start, end) ms from the cue's start, one pair per word.
    #[serde(default)]
    words: Vec<[u32; 2]>,
}

#[derive(Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct TitleDto<'a> {
    #[serde(borrow)]
    text: std::borrow::Cow<'a, str>,
    size: u16,
    #[serde(borrow)]
    color: std::borrow::Cow<'a, str>,
    x: u16,
    y: u16,
    backdrop: bool,
    #[serde(borrow, default = "default_font")]
    font: std::borrow::Cow<'a, str>,
    #[serde(default = "default_weight")]
    weight: u16,
    #[serde(borrow, default = "default_align")]
    align: std::borrow::Cow<'a, str>,
    #[serde(default)]
    outline: u16,
    #[serde(borrow, default = "default_animation")]
    animation: std::borrow::Cow<'a, str>,
    #[serde(borrow, default)]
    color2: std::borrow::Cow<'a, str>,
    #[serde(borrow, default = "default_outline_color")]
    outline_color: std::borrow::Cow<'a, str>,
    #[serde(default = "default_shadow")]
    shadow: u16,
    #[serde(default, skip_serializing_if = "is_zero_u16")]
    glow: u16,
    #[serde(borrow, default = "default_shape")]
    shape: std::borrow::Cow<'a, str>,
    #[serde(default = "default_shape_w")]
    shape_w: u16,
    #[serde(default = "default_shape_h")]
    shape_h: u16,
    #[serde(borrow, default = "default_shape_fill")]
    shape_fill: std::borrow::Cow<'a, str>,
    #[serde(default)]
    shape_stroke: u16,
    #[serde(borrow, default = "default_shape_stroke_color")]
    shape_stroke_color: std::borrow::Cow<'a, str>,
    #[serde(default)]
    radius: u16,
    #[serde(borrow, default = "default_shape")]
    particles: std::borrow::Cow<'a, str>,
    #[serde(default = "default_particle_count")]
    particle_count: u16,
    #[serde(borrow, default)]
    particle_color: std::borrow::Cow<'a, str>,
    #[serde(borrow, default = "default_shape")]
    visual: std::borrow::Cow<'a, str>,
    #[serde(borrow, default)]
    visual_color: std::borrow::Cow<'a, str>,
    #[serde(borrow, default = "default_path")]
    path: std::borrow::Cow<'a, str>,
    #[serde(default)]
    bend: i16,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    words: Vec<[u32; 2]>,
}

fn default_particle_count() -> u16 {
    fw_project::TitleStyle::default().particle_count
}

fn default_shape() -> std::borrow::Cow<'static, str> {
    "none".into()
}

fn default_shape_w() -> u16 {
    fw_project::TitleStyle::default().shape_w
}

fn default_shape_h() -> u16 {
    fw_project::TitleStyle::default().shape_h
}

fn default_shape_fill() -> std::borrow::Cow<'static, str> {
    fw_project::TitleStyle::default().shape_fill.into()
}

fn default_shape_stroke_color() -> std::borrow::Cow<'static, str> {
    "#ffffff".into()
}

fn default_path() -> std::borrow::Cow<'static, str> {
    "none".into()
}

fn default_outline_color() -> std::borrow::Cow<'static, str> {
    "#000000".into()
}

fn default_shadow() -> u16 {
    fw_project::TitleStyle::SHADOW_DEFAULT
}

fn default_animation() -> std::borrow::Cow<'static, str> {
    "none".into()
}

fn default_font() -> std::borrow::Cow<'static, str> {
    "sans".into()
}
fn default_weight() -> u16 {
    600
}
fn default_align() -> std::borrow::Cow<'static, str> {
    "center".into()
}

fn track_dto(t: &fw_project::TrackView) -> TrackDto<'_> {
    TrackDto {
        id: &t.id,
        kind: match t.kind {
            TrackKind::Video => "video",
            TrackKind::Audio => "audio",
        },
        name: &t.name,
        muted: t.flags.muted,
        solo: t.flags.solo,
        hidden: t.flags.hidden,
        locked: t.flags.locked,
        volume_mb: t.volume_mb,
        pan: t.pan,
        eq: [t.fx.eq_low, t.fx.eq_mid, t.fx.eq_high],
        compressor: t.fx.compressor,
        clean: t.fx.clean,
        de_ess: t.fx.de_ess,
        reverb: t.fx.reverb,
        limiter: t.fx.limiter,
        out_bus: &t.routing.out,
        send_bus: &t.routing.send,
        send_mb: t.routing.send_mb,
        clips: t
            .clips
            .iter()
            .map(|c| ClipDto {
                id: &c.id,
                media: &c.media,
                start: c.start.raw(),
                source_in: c.source_in.raw(),
                duration: c.duration.raw(),
                opacity: c.opacity,
                blend: c.blend.as_str(),
                volume_mb: c.volume_mb,
                pan: c.pan,
                sound_fx: sound_fx_dto(&c.sound_fx),
                label: c.label.as_str(),
                name: c.name.as_str(),
                fade_in: c.fade_in.raw(),
                fade_out: c.fade_out.raw(),
                dissolve: c.dissolve.raw(),
                dissolve_kind: c.dissolve_kind.as_str(),
                grade: (c.grade != fw_project::Grade::default()).then(|| c.grade.into()),
                transform: (c.transform != fw_project::Transform::default())
                    .then(|| c.transform.into()),
                speed: c.speed,
                keep_pitch: c.keep_pitch,
                frame_blend: c.frame_blend,
                upscale: c.upscale,
                motion_blur: c.motion_blur,
                voice: c.voice.as_str(),
                interpolate: c.interpolate,
                cutout: c.cutout.as_str(),
                cutout_at: c.cutout_at.as_str(),
                face_blur: c.face_blur,
                face_style: c.face_style.as_str(),
                freeze: c.freeze,
                silent: c.silent,
                reversed: c.reversed,
                lut: c.lut.as_str(),
                lut_mix: c.lut_mix,
                effects: (c.effects != fw_project::ClipEffects::default()).then_some(EffectsDto {
                    blur: c.effects.blur,
                    sharpen: c.effects.sharpen,
                    vignette: c.effects.vignette,
                    glow: c.effects.glow,
                    grain: c.effects.grain,
                    denoise: c.effects.denoise,
                    smooth_skin: c.effects.smooth_skin,
                    rgb_split: c.effects.rgb_split,
                    shake: c.effects.shake,
                    posterize: c.effects.posterize,
                    vhs: c.effects.vhs,
                    kaleidoscope: c.effects.kaleidoscope,
                    tilt_shift: c.effects.tilt_shift,
                    bulge: c.effects.bulge,
                    glitch: c.effects.glitch,
                    halftone: c.effects.halftone,
                    zoom_blur: c.effects.zoom_blur,
                    cartoon: c.effects.cartoon,
                    pixelate: c.effects.pixelate,
                    sketch: c.effects.sketch,
                    ripple: c.effects.ripple,
                    neon_edges: c.effects.neon_edges,
                    swirl: c.effects.swirl,
                    outline: c.effects.outline,
                    drop_shadow: c.effects.drop_shadow,
                    lens_flare: c.effects.lens_flare,
                }),
                key: c.key.map(|k| KeyerDto {
                    color: k.color,
                    tolerance: k.tolerance,
                    softness: k.softness,
                    spill: k.spill,
                }),
                luma_key: c.luma_key.map(|k| LumaKeyDto {
                    low: k.low,
                    high: k.high,
                    softness: k.softness,
                }),
                curves: (!c.curves.is_identity()).then(|| CurvesDto::from(&c.curves)),
                qualifier: c.qualifier.map(|q| QualifierDto {
                    hue: q.hue,
                    hue_width: q.hue_width,
                    sat_min: q.sat_min,
                    sat_max: q.sat_max,
                    luma_min: q.luma_min,
                    luma_max: q.luma_max,
                    soft: q.soft,
                    hue_shift: q.hue_shift,
                    sat: q.sat,
                    luma: q.luma,
                }),
                blur_fill: c.blur_fill,
                follow: c.follow.as_str(),
                stop_fps: c.stop_fps,
                flip: c.flip,
                disabled: c.disabled,
                muted: c.muted,
                link: c.link.as_str(),
                frame: c.frame.as_ref().map(|f| FrameDto {
                    radius: f.radius,
                    border: f.border,
                    border_color: f.border_color.as_str(),
                    shadow: f.shadow,
                }),
                mask: c.mask.map(|k| MaskDto {
                    shape: if k.ellipse { "ellipse" } else { "rect" },
                    x: k.x,
                    y: k.y,
                    width: k.width,
                    height: k.height,
                    feather: k.feather,
                    invert: k.invert,
                }),
                transform_keys: c
                    .transform_keys
                    .iter()
                    .map(|k| KeyDto {
                        at: k.at.raw(),
                        transform: k.transform.into(),
                        ease: k.ease.name().into(),
                    })
                    .collect(),
                opacity_keys: level_dtos(&c.opacity_keys),
                volume_keys: level_dtos(&c.volume_keys),
                pan_keys: level_dtos(&c.pan_keys),
                effect_keys: [
                    (fw_project::Level::Blur, &c.effect_keys.blur),
                    (fw_project::Level::Sharpen, &c.effect_keys.sharpen),
                    (fw_project::Level::Vignette, &c.effect_keys.vignette),
                    (fw_project::Level::Glow, &c.effect_keys.glow),
                    (fw_project::Level::Grain, &c.effect_keys.grain),
                ]
                .into_iter()
                .filter(|(_, k)| !k.is_empty())
                .map(|(l, k)| (l.name(), level_dtos(k)))
                .collect(),
                title: c.title.as_ref().map(|t| TitleDto {
                    text: t.text.as_str().into(),
                    size: t.size,
                    color: t.color.as_str().into(),
                    x: t.x,
                    y: t.y,
                    backdrop: t.backdrop,
                    font: t.font.as_str().into(),
                    weight: t.weight,
                    align: t.align.as_str().into(),
                    outline: t.outline,
                    animation: t.animation.as_str().into(),
                    color2: t.color2.as_str().into(),
                    outline_color: t.outline_color.as_str().into(),
                    shadow: t.shadow,
                    glow: t.glow,
                    shape: t.shape.as_str().into(),
                    shape_w: t.shape_w,
                    shape_h: t.shape_h,
                    shape_fill: t.shape_fill.as_str().into(),
                    shape_stroke: t.shape_stroke,
                    shape_stroke_color: t.shape_stroke_color.as_str().into(),
                    radius: t.radius,
                    particles: t.particles.as_str().into(),
                    particle_count: t.particle_count,
                    particle_color: t.particle_color.as_str().into(),
                    visual: t.visual.as_str().into(),
                    visual_color: t.visual_color.as_str().into(),
                    path: t.path.as_str().into(),
                    bend: t.bend,
                    words: t.words.iter().map(|&(a, b)| [a, b]).collect(),
                }),
                adjustment: c.adjustment,
                mask_path: c
                    .mask_path
                    .iter()
                    .map(|k| MaskKeyDto {
                        at: k.at.raw(),
                        x: k.x,
                        y: k.y,
                    })
                    .collect(),
            })
            .collect(),
    }
}

fn view_json(v: &ProjectView) -> String {
    let dto = ViewDto {
        name: &v.settings.name,
        fps_num: v.settings.fps_num,
        fps_den: v.settings.fps_den,
        width: v.settings.width,
        height: v.settings.height,
        sample_rate: v.settings.sample_rate,
        media: v
            .media
            .iter()
            .map(|(id, m)| {
                let meta = v.media_meta.iter().find(|(i, _)| i == id).map(|(_, x)| x);
                MediaDto {
                    id,
                    name: &m.name,
                    fingerprint: &m.fingerprint,
                    duration: m.duration.raw(),
                    has_video: m.has_video,
                    has_audio: m.has_audio,
                    still: m.still,
                    rating: meta.map_or(0, |x| x.rating),
                    tags: meta.map_or(&[][..], |x| &x.tags[..]),
                    note: meta.map_or("", |x| x.note.as_str()),
                }
            })
            .collect(),
        tracks: v.tracks.iter().map(track_dto).collect(),
        beats: v.beats.iter().map(|b| b.raw()).collect(),
        sequences: v
            .sequences
            .iter()
            .map(|s| SequenceDto {
                id: &s.id,
                name: &s.name,
                media: &s.media,
                tracks: s.tracks.iter().map(track_dto).collect(),
                timeline: s.timeline,
            })
            .collect(),
        mix_buses: v
            .mix_buses
            .iter()
            .map(|b| MixBusDto {
                id: &b.id,
                name: &b.name,
                volume_mb: b.volume_mb,
                muted: b.muted,
                eq: [b.fx.eq_low, b.fx.eq_mid, b.fx.eq_high],
                compressor: b.fx.compressor,
                clean: b.fx.clean,
                de_ess: b.fx.de_ess,
                reverb: b.fx.reverb,
                limiter: b.fx.limiter,
            })
            .collect(),
        favourites: v
            .favourites
            .iter()
            .map(|f| FavouriteDto {
                id: &f.id,
                media: &f.media,
                from: f.from.raw(),
                to: f.to.raw(),
                name: &f.name,
            })
            .collect(),
        bins: v
            .bins
            .iter()
            .map(|b| BinDto {
                id: &b.id,
                name: &b.name,
                query: &b.query,
            })
            .collect(),
        markers: v
            .markers
            .iter()
            .map(|m| MarkerDto {
                id: &m.id,
                at: m.at.raw(),
                name: &m.name,
                colour: m.colour.as_deref(),
                note: &m.note,
                done: m.done,
                length: m.length.raw(),
            })
            .collect(),
        luts: v
            .luts
            .iter()
            .map(|l| LutDto {
                id: &l.id,
                name: &l.name,
                size: l.size,
            })
            .collect(),
    };
    serde_json::to_string(&dto).expect("view serialises")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn view_json_uses_camel_case_and_integer_flicks() {
        let mut p = Project::new(&ProjectSettings::default());
        let m = p
            .add_media(&MediaInfo {
                name: "a.mp4".into(),
                fingerprint: "v1:00".into(),
                duration: Flicks::ONE_SECOND * 10,
                has_video: true,
                has_audio: false,
                still: false,
            })
            .unwrap();
        let t = p.add_track(TrackKind::Video, "V1").unwrap();
        p.insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND)
            .unwrap();
        let json: serde_json::Value = serde_json::from_str(&view_json(&p.view())).unwrap();
        assert_eq!(json["fpsNum"], 30);
        assert_eq!(json["tracks"][0]["clips"][0]["duration"], 705_600_000);
        assert_eq!(json["tracks"][0]["kind"], "video");
        assert_eq!(json["media"][0]["hasVideo"], true);
        assert_eq!(json["tracks"][0]["clips"][0]["opacity"], 1000);
        assert_eq!(json["tracks"][0]["clips"][0]["blend"], "normal");
        assert_eq!(json["tracks"][0]["clips"][0]["volumeMb"], 0);
        assert_eq!(json["tracks"][0]["clips"][0]["fadeIn"], 0);
    }
}
