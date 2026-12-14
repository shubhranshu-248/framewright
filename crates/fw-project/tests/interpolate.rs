use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

#[test]
fn slow_motion_frames_switch_in_one_step_and_follow_splits() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "slow.mp4".into(),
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
    let mode = |p: &Project, id: &str| {
        let view = p.view();
        let (_, clip) = view.clip(id).unwrap();
        (clip.frame_blend, clip.interpolate)
    };
    assert_eq!(mode(&p, &c), (false, false));
    p.set_clip_slow_frames(&c, "blend").unwrap();
    assert_eq!(mode(&p, &c), (true, false));
    p.set_clip_slow_frames(&c, "ai").unwrap();
    assert_eq!(mode(&p, &c), (false, true));
    let right = p.split_clip(&c, Flicks::ONE_SECOND * 2).unwrap();
    assert_eq!(mode(&p, &right), (false, true));
    p.undo().unwrap();
    p.undo().unwrap();
    assert_eq!(mode(&p, &c), (true, false));
    p.set_clip_slow_frames(&c, "repeat").unwrap();
    assert_eq!(mode(&p, &c), (false, false));
    assert!(p.set_clip_slow_frames(&c, "fast").is_err());
    assert!(p.set_clip_slow_frames("nope", "ai").is_err());
}
