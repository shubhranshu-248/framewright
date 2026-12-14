use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

#[test]
fn motion_blur_is_saved_split_and_undone() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "move.mp4".into(),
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
    assert_eq!(p.view().clip(&c).unwrap().1.motion_blur, 0);
    p.set_clip_motion_blur(&c, 500).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.motion_blur, 500);
    let right = p.split_clip(&c, Flicks::ONE_SECOND * 2).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.motion_blur, 500);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view().clip(&right).unwrap().1.motion_blur, 500);
    p.undo().unwrap();
    p.undo().unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.motion_blur, 0);
    p.set_clip_motion_blur(&c, 300).unwrap();
    p.set_clip_motion_blur(&c, 0).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.motion_blur, 0);
    assert!(p.set_clip_motion_blur(&c, 1001).is_err());
    assert!(p.set_clip_motion_blur("nope", 500).is_err());
}
