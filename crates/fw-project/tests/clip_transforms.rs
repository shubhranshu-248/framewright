use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind, Transform};

#[test]
fn many_transforms_are_one_step_and_all_or_nothing() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 2)
        .unwrap();
    let b = p
        .insert_clip(
            &t,
            &m,
            Flicks::ONE_SECOND * 2,
            Flicks::ONE_SECOND * 3,
            Flicks::ONE_SECOND * 2,
        )
        .unwrap();
    let zoom = Transform {
        scale: 1150,
        x: -20,
        y: 30,
        ..Transform::default()
    };
    p.set_clip_transforms(&[(b.clone(), zoom)], "Zoom jump cuts")
        .unwrap();
    assert_eq!(p.view().clip(&b).unwrap().1.transform, zoom);
    assert_eq!(p.view().clip(&a).unwrap().1.transform, Transform::default());
    p.undo().unwrap();
    assert_eq!(p.view().clip(&b).unwrap().1.transform, Transform::default());
    assert!(
        p.set_clip_transforms(&[(a.clone(), zoom), ("nope".into(), zoom)], "x")
            .is_err()
    );
    assert_eq!(p.view().clip(&a).unwrap().1.transform, Transform::default());
    let bad = Transform {
        scale: 1,
        ..Transform::default()
    };
    assert!(p.set_clip_transforms(&[(a.clone(), bad)], "x").is_err());
    assert_eq!(p.view().clip(&a).unwrap().1.transform, Transform::default());
}
