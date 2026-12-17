//! Paste attributes: copy chosen groups of one clip's settings onto others.

use fw_core::Flicks;
use loro::LoroValue;

use super::{
    CURVE_FIELDS, ClipView, Grade, LUMA_KEY_FIELDS, Level, MASK_FIELDS, Project, ProjectError,
    Result, Transform, corrupt, encode_keys, encode_level_keys, level_keys,
};
use crate::model::{Attribute, SPEED_NORMAL};

const KEY_FIELDS: [&str; 4] = ["key_color", "key_tol", "key_soft", "key_spill"];
const EFFECT_FIELDS: [&str; 26] = [
    "fx_blur",
    "fx_sharp",
    "fx_vig",
    "fx_glow",
    "fx_grain",
    "fx_denoise",
    "fx_skin",
    "fx_split",
    "fx_shake",
    "fx_poster",
    "fx_vhs",
    "fx_kaleido",
    "fx_tilt",
    "fx_bulge",
    "fx_glitch",
    "fx_halftone",
    "fx_zoom_blur",
    "fx_cartoon",
    "fx_pixelate",
    "fx_sketch",
    "fx_ripple",
    "fx_neon_edges",
    "fx_swirl",
    "fx_outline",
    "fx_drop_shadow",
    "fx_lens_flare",
];

/// Plain stored fields of a group (keyframe lists are handled apart, since
/// their times move with the clip they land on).
fn plain_fields(a: Attribute) -> Vec<&'static str> {
    match a {
        Attribute::Motion => {
            let mut v: Vec<&str> = Transform::FIELDS.iter().map(|f| f.0).collect();
            v.extend(["mblur", "frame", "blur_fill"]);
            v
        }
        Attribute::Opacity => vec!["opacity", "blend"],
        Attribute::Color => {
            let mut v: Vec<&str> = Grade::FIELDS.iter().map(|f| f.0).collect();
            v.extend(CURVE_FIELDS);
            v.extend(["qual", "lut", "lut_mix"]);
            v
        }
        Attribute::Effects => EFFECT_FIELDS.to_vec(),
        Attribute::Keying => {
            let mut v = KEY_FIELDS.to_vec();
            v.extend(LUMA_KEY_FIELDS);
            v.extend(MASK_FIELDS);
            v
        }
        Attribute::Audio => vec!["volume", "pan", "sound_fx", "voice"],
    }
}

fn levels(a: Attribute) -> &'static [Level] {
    match a {
        Attribute::Opacity => &[Level::Opacity],
        Attribute::Effects => &[
            Level::Blur,
            Level::Sharpen,
            Level::Vignette,
            Level::Glow,
            Level::Grain,
        ],
        Attribute::Audio => &[Level::Volume, Level::Pan],
        _ => &[],
    }
}

/// A key at `at` in `from`'s media, moved to the same place in `to`'s
/// clip: the same distance from the clip's start on the timeline.
fn shift(at: Flicks, from: &ClipView, to: &ClipView) -> Flicks {
    let rel = i128::from((at - from.source_in).raw());
    let on_timeline = rel * i128::from(SPEED_NORMAL) / i128::from(from.speed.max(1));
    let media = on_timeline * i128::from(to.speed) / i128::from(SPEED_NORMAL);
    to.source_in + Flicks(media as i64)
}

impl Project {
    /// Copy the chosen groups of settings from clip `from` onto each clip in
    /// `to`, keyframes included (kept at the same distance from the clip's
    /// start). Settings `from` doesn't have are cleared on the targets. One
    /// undo step; nothing changes if any target is unknown or locked.
    pub fn paste_attributes(
        &mut self,
        from: &str,
        to: &[String],
        attributes: &[Attribute],
    ) -> Result<()> {
        let view = self.view();
        let (_, src) = view
            .clip(from)
            .ok_or_else(|| ProjectError::UnknownClip(from.to_string()))?;
        let LoroValue::Map(fields) = self.clip_map_any(from)?.get_deep_value() else {
            return Err(ProjectError::UnknownClip(from.to_string()));
        };
        let mut targets = Vec::with_capacity(to.len());
        for id in to {
            let (_, c) = view
                .clip(id)
                .ok_or_else(|| ProjectError::UnknownClip(id.clone()))?;
            targets.push((self.clip_map(id)?, c));
        }
        for (m, dst) in targets {
            if dst.id == src.id {
                continue;
            }
            for &a in attributes {
                for f in plain_fields(a) {
                    match fields.get(f) {
                        Some(v) => m.insert(f, v.clone()).map_err(corrupt)?,
                        None if m.get(f).is_some() => m.delete(f).map_err(corrupt)?,
                        None => {}
                    }
                }
                for &level in levels(a) {
                    let keys: Vec<_> = level_keys(src, level)
                        .iter()
                        .map(|k| {
                            let mut k = *k;
                            k.at = shift(k.at, src, dst);
                            k
                        })
                        .collect();
                    if keys.is_empty() {
                        if m.get(level.field()).is_some() {
                            m.delete(level.field()).map_err(corrupt)?;
                        }
                    } else {
                        m.insert(level.field(), encode_level_keys(&keys).as_str())
                            .map_err(corrupt)?;
                    }
                }
                if a == Attribute::Motion {
                    let keys: Vec<_> = src
                        .transform_keys
                        .iter()
                        .map(|k| {
                            let mut k = *k;
                            k.at = shift(k.at, src, dst);
                            k
                        })
                        .collect();
                    if keys.is_empty() {
                        if m.get("tf_keys").is_some() {
                            m.delete("tf_keys").map_err(corrupt)?;
                        }
                    } else {
                        m.insert("tf_keys", encode_keys(&keys).as_str())
                            .map_err(corrupt)?;
                    }
                }
            }
        }
        self.commit("Paste attributes");
        Ok(())
    }

    /// Put the chosen groups of settings on each clip in `clips` back to how
    /// a clip comes (no move, full opacity, no grade, no effects, no key,
    /// 0 dB), keyframes included. One undo step "Remove attributes";
    /// nothing changes if any clip is unknown or locked.
    pub fn remove_attributes(&mut self, clips: &[String], attributes: &[Attribute]) -> Result<()> {
        let maps = clips
            .iter()
            .map(|c| self.clip_map(c))
            .collect::<Result<Vec<_>>>()?;
        for m in maps {
            for &a in attributes {
                let mut fields = plain_fields(a);
                fields.extend(levels(a).iter().map(|l| l.field()));
                if a == Attribute::Motion {
                    fields.push("tf_keys");
                }
                for f in fields {
                    if m.get(f).is_some() {
                        m.delete(f).map_err(corrupt)?;
                    }
                }
            }
        }
        self.commit("Remove attributes");
        Ok(())
    }
}
