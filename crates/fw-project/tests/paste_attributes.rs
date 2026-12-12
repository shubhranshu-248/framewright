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

#[test]
fn attribute_names_round_trip() {
    for a in Attribute::ALL {
        assert_eq!(Attribute::parse(a.name()), Some(a));
    }
    assert_eq!(Attribute::parse("smell"), None);
}

#[test]
fn pastes_only_the_chosen_groups_with_keys_moved_to_the_target() {
    let (mut p, a, b, _) = setup();
    let t = Transform {
        x: 300,
        ..Transform::default()
    };
    p.set_clip_transform(&a, &t).unwrap();
    p.set_level_key(&a, Level::Opacity, secs(2), 200).unwrap();
    p.set_level_key(&a, Level::Opacity, secs(4), 900).unwrap();
    p.set_clip_volume(&a, -600).unwrap();
    let g = Grade {
        exposure: 1000,
        ..Grade::default()
    };
    p.set_clip_grade(&a, &g).unwrap();
    p.set_clip_effects(
        &b,
        ClipEffects {
            blur: 500,
            ..ClipEffects::default()
        },
    )
    .unwrap();

    p.paste_attributes(
        &a,
        std::slice::from_ref(&b),
        &[Attribute::Motion, Attribute::Opacity, Attribute::Effects],
    )
    .unwrap();
    let v = p.view();
    let c = v.clip(&b).unwrap().1;
    assert_eq!(c.transform.x, 300);
    // b starts 30 s into its media, so keys 2 s and 4 s into a land at 32 s and 34 s.
    assert_eq!(
        c.opacity_keys
            .iter()
            .map(|k| (k.at, k.value))
            .collect::<Vec<_>>(),
        vec![(secs(32), 200), (secs(34), 900)]
    );
    // a has no effects, so b's blur is cleared; volume and grade were not chosen.
    assert_eq!(c.effects.blur, 0);
    assert_eq!(c.volume_mb, 0);
    assert_eq!(c.grade.exposure, 0);

    assert_eq!(p.undo().unwrap().as_deref(), Some("Paste attributes"));
    let v = p.view();
    let c = v.clip(&b).unwrap().1;
    assert_eq!(c.effects.blur, 500);
    assert!(c.opacity_keys.is_empty());

    p.paste_attributes(
        &a,
        std::slice::from_ref(&b),
        &[Attribute::Audio, Attribute::Color],
    )
    .unwrap();
    let v = p.view();
    let c = v.clip(&b).unwrap().1;
    assert_eq!(c.volume_mb, -600);
    assert_eq!(c.grade.exposure, 1000);
    assert_eq!(c.transform.x, 0);
}

#[test]
fn refuses_unknown_and_locked_targets_without_changing_anything() {
    let (mut p, a, b, t) = setup();
    p.set_clip_volume(&a, -600).unwrap();
    assert_eq!(
        p.paste_attributes(&a, &[b.clone(), "nope".into()], &[Attribute::Audio]),
        Err(ProjectError::UnknownClip("nope".into()))
    );
    assert_eq!(p.view().clip(&b).unwrap().1.volume_mb, 0);
    p.set_track_flags(
        &t,
        TrackFlags {
            locked: true,
            ..TrackFlags::default()
        },
    )
    .unwrap();
    assert!(matches!(
        p.paste_attributes(&a, std::slice::from_ref(&b), &[Attribute::Audio]),
        Err(ProjectError::TrackLocked(_))
    ));
}
