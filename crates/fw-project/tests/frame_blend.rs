use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

#[test]
fn frame_blending_is_kept_through_splits_and_undo() {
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
    assert!(!p.view().clip(&c).unwrap().1.frame_blend);
    p.set_clip_frame_blend(&c, true).unwrap();
    assert!(p.view().clip(&c).unwrap().1.frame_blend);
    let right = p.split_clip(&c, Flicks::ONE_SECOND * 2).unwrap();
    assert!(p.view().clip(&right).unwrap().1.frame_blend);
    p.undo().unwrap();
    p.undo().unwrap();
    assert!(!p.view().clip(&c).unwrap().1.frame_blend);
    assert!(p.set_clip_frame_blend("nope", true).is_err());
}
