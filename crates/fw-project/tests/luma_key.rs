use fw_project::{Flicks, LumaKey, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

#[test]
fn luma_key_is_checked_saved_split_and_undone() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "sparks.mp4".into(),
            fingerprint: "fp-sparks".into(),
            duration: secs(30),
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V2").unwrap();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.luma_key, None);
    p.set_clip_luma_key(&a, Some(LumaKey::BLACK)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.luma_key, Some(LumaKey::BLACK));
    let b = p.split_clip(&a, secs(2)).unwrap();
    assert_eq!(p.view().clip(&b).unwrap().1.luma_key, Some(LumaKey::BLACK));
    for bad in [
        LumaKey {
            low: 600,
            high: 500,
            softness: 0,
        },
        LumaKey {
            low: 0,
            high: 1001,
            softness: 0,
        },
        LumaKey {
            low: 0,
            high: 900,
            softness: 501,
        },
    ] {
        assert_eq!(
            p.set_clip_luma_key(&a, Some(bad)),
            Err(ProjectError::InvalidLumaKey)
        );
    }
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    p.set_clip_luma_key(&a, None).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.luma_key, None);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Remove luma key"));
    assert_eq!(p.view().clip(&a).unwrap().1.luma_key, Some(LumaKey::BLACK));
}
