use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

#[test]
fn background_removal_is_kept_through_splits_and_undo() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 4)
        .unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.cutout, "");
    p.set_clip_cutout(&c, "people").unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.cutout, "people");
    let right = p.split_clip(&c, Flicks::ONE_SECOND * 2).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.cutout, "people");
    p.set_clip_cutout(&right, "subject").unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.cutout, "subject");
    p.set_clip_cutout(&right, "").unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.cutout, "");
    for _ in 0..4 {
        p.undo().unwrap();
    }
    assert_eq!(p.view().clip(&c).unwrap().1.cutout, "");
    assert_eq!(
        p.set_clip_cutout(&c, "cats"),
        Err(ProjectError::InvalidCutout)
    );
    assert!(p.set_clip_cutout("nope", "people").is_err());
}

#[test]
fn face_blur_is_kept_through_splits_and_undo() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "street.mp4".into(),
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
    assert_eq!(p.view().clip(&c).unwrap().1.face_blur, 0);
    p.set_clip_face_blur(&c, 60).unwrap();
    let right = p.split_clip(&c, Flicks::ONE_SECOND * 2).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.face_blur, 60);
    p.set_clip_face_blur(&right, 0).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.face_blur, 0);
    assert_eq!(
        p.set_clip_face_blur(&c, 101),
        Err(ProjectError::InvalidFaceBlur)
    );
    for _ in 0..3 {
        p.undo().unwrap();
    }
    assert_eq!(p.view().clip(&c).unwrap().1.face_blur, 0);
}
