use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

#[test]
fn upscaling_is_one_step_and_follows_splits() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "old.mp4".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 4)
        .unwrap();
    assert!(!p.view().clip(&c).unwrap().1.upscale);
    p.set_clip_upscale(&c, true).unwrap();
    assert!(p.view().clip(&c).unwrap().1.upscale);
    let right = p.split_clip(&c, Flicks::ONE_SECOND * 2).unwrap();
    assert!(p.view().clip(&right).unwrap().1.upscale);
    p.undo().unwrap();
    assert!(p.view().clip(&c).unwrap().1.upscale);
    p.undo().unwrap();
    assert!(!p.view().clip(&c).unwrap().1.upscale);
    assert!(p.set_clip_upscale("nope", true).is_err());
}
