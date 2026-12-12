use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn setup() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "wide.mp4".into(),
            fingerprint: "fp-wide".into(),
            duration: secs(60),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    (p, m, t)
}
#[test]
fn transform_keys_are_replaced_in_one_step() {
    use fw_project::{Transform, TransformKey};
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(10)).unwrap();
    let at = |s: i64, x: i32| TransformKey {
        at: secs(s),
        transform: Transform {
            x,
            scale: 1800,
            ..Transform::default()
        },
        ease: Default::default(),
    };
    p.set_transform_key(&a, secs(1), &Transform::default())
        .unwrap();
    p.set_transform_keys(&a, &[at(4, 200), at(0, -100), at(4, 300)], "Reframe")
        .unwrap();
    let keys = p.view().clip(&a).unwrap().1.transform_keys.clone();
    assert_eq!(
        keys.iter()
            .map(|k| (k.at, k.transform.x))
            .collect::<Vec<_>>(),
        vec![(secs(0), -100), (secs(4), 200)]
    );
    assert_eq!(p.undo().unwrap().as_deref(), Some("Reframe"));
    assert_eq!(p.view().clip(&a).unwrap().1.transform_keys.len(), 1);
    p.set_transform_keys(&a, &[], "Clear keys").unwrap();
    assert!(p.view().clip(&a).unwrap().1.transform_keys.is_empty());
    let bad = TransformKey {
        at: secs(1),
        transform: Transform {
            scale: 0,
            ..Transform::default()
        },
        ease: Default::default(),
    };
    assert_eq!(
        p.set_transform_keys(&a, &[bad], "x"),
        Err(ProjectError::InvalidTransform)
    );
}
