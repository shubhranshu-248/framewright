use fw_project::{
    Ease, Flicks, MediaInfo, Project, ProjectSettings, TrackKind, Transform, TransformKey,
};

#[test]
fn many_clips_keys_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "photo.jpg".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 5,
            has_video: true,
            has_audio: false,
            still: true,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 4)
        .unwrap();
    let b = p
        .insert_clip(
            &t,
            &m,
            Flicks::ONE_SECOND * 4,
            Flicks::ZERO,
            Flicks::ONE_SECOND * 4,
        )
        .unwrap();
    let key = |at: i64, scale: i32| TransformKey {
        at: Flicks::ONE_SECOND * at,
        transform: Transform {
            scale,
            ..Transform::default()
        },
        ease: Ease::Linear,
    };
    p.set_many_transform_keys(
        &[
            (a.clone(), vec![key(4, 1120), key(0, 1000)]),
            (b.clone(), vec![key(0, 1120), key(4, 1000)]),
        ],
        "Slow zoom",
    )
    .unwrap();
    let v = p.view();
    let ka = &v.clip(&a).unwrap().1.transform_keys;
    assert_eq!(ka.len(), 2);
    assert_eq!(ka[0].transform.scale, 1000);
    assert_eq!(
        v.clip(&b).unwrap().1.transform_keys[0].transform.scale,
        1120
    );
    p.undo().unwrap();
    assert!(p.view().clip(&a).unwrap().1.transform_keys.is_empty());
    assert!(p.view().clip(&b).unwrap().1.transform_keys.is_empty());
    assert!(
        p.set_many_transform_keys(
            &[(a.clone(), vec![key(0, 1000)]), ("nope".into(), vec![])],
            "x"
        )
        .is_err()
    );
    assert!(p.view().clip(&a).unwrap().1.transform_keys.is_empty());
}
