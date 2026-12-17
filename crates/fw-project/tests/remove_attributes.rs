use fw_project::{
    Attribute, ClipEffects, Flicks, Grade, Level, MediaInfo, Project, ProjectError,
    ProjectSettings, TrackFlags, TrackKind, Transform,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn setup() -> (Project, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "shot.mp4".into(),
            fingerprint: "fp-shot".into(),
            duration: secs(60),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(10)).unwrap();
    let b = p.insert_clip(&t, &m, secs(10), secs(30), secs(10)).unwrap();
    (p, a, b, t)
}

fn dress(p: &mut Project, c: &str) {
    p.set_clip_transform(
        c,
        &Transform {
            x: 300,
            ..Transform::default()
        },
    )
    .unwrap();
    p.set_level_key(c, Level::Opacity, secs(2), 200).unwrap();
    p.set_clip_opacity(c, 500).unwrap();
    p.set_clip_volume(c, -600).unwrap();
    p.set_clip_grade(
        c,
        &Grade {
            exposure: 1000,
            ..Grade::default()
        },
    )
    .unwrap();
    p.set_clip_effects(
        c,
        ClipEffects {
            blur: 500,
            ..ClipEffects::default()
        },
    )
    .unwrap();
}

#[test]
fn removes_only_the_chosen_groups_from_every_clip() {
    let (mut p, a, b, _) = setup();
    dress(&mut p, &a);
    dress(&mut p, &b);
    p.remove_attributes(
        &[a.clone(), b.clone()],
        &[Attribute::Motion, Attribute::Opacity, Attribute::Effects],
    )
    .unwrap();
    let v = p.view();
    for id in [&a, &b] {
        let c = v.clip(id).unwrap().1;
        assert_eq!(c.transform, Transform::default());
        assert_eq!(c.opacity, 1000);
        assert!(c.opacity_keys.is_empty());
        assert_eq!(c.effects.blur, 0);
        // Not chosen: kept.
        assert_eq!(c.volume_mb, -600);
        assert_eq!(c.grade.exposure, 1000);
    }
    assert_eq!(p.undo().unwrap().as_deref(), Some("Remove attributes"));
    let v = p.view();
    assert_eq!(v.clip(&a).unwrap().1.transform.x, 300);
    assert_eq!(v.clip(&b).unwrap().1.effects.blur, 500);

    p.remove_attributes(std::slice::from_ref(&a), &Attribute::ALL)
        .unwrap();
    let v = p.view();
    let c = v.clip(&a).unwrap().1;
    assert_eq!(c.volume_mb, 0);
    assert_eq!(c.grade, Grade::default());
}

#[test]
fn refuses_unknown_and_locked_clips_without_changing_anything() {
    let (mut p, a, b, t) = setup();
    p.set_clip_volume(&a, -600).unwrap();
    assert_eq!(
        p.remove_attributes(&[a.clone(), "nope".into()], &[Attribute::Audio]),
        Err(ProjectError::UnknownClip("nope".into()))
    );
    assert_eq!(p.view().clip(&a).unwrap().1.volume_mb, -600);
    p.set_track_flags(
        &t,
        TrackFlags {
            locked: true,
            ..TrackFlags::default()
        },
    )
    .unwrap();
    assert!(matches!(
        p.remove_attributes(&[b], &[Attribute::Audio]),
        Err(ProjectError::TrackLocked(_))
    ));
}
