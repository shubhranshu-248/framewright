use fw_project::{
    EASES, Ease, Flicks, Level, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind,
    Transform,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn setup() -> (Project, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "shot.mp4".into(),
            fingerprint: "fp-shot".into(),
            duration: secs(20),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(10)).unwrap();
    (p, c)
}

fn moved(x: i32) -> Transform {
    Transform {
        x,
        ..Transform::default()
    }
}

#[test]
fn ease_names_round_trip() {
    for name in EASES {
        assert_eq!(Ease::parse(name).unwrap().name(), name);
    }
    assert_eq!(Ease::parse("wobble"), None);
    assert_eq!(Ease::default(), Ease::Linear);
    assert_eq!(Ease::In.mirrored(), Ease::Out);
    assert_eq!(Ease::Bounce.mirrored(), Ease::Bounce);
}

#[test]
fn transform_ease_is_set_kept_and_undone() {
    let (mut p, c) = setup();
    p.set_transform_key(&c, secs(1), &moved(0)).unwrap();
    p.set_transform_key(&c, secs(3), &moved(100)).unwrap();
    p.set_transform_key(&c, secs(5), &moved(0)).unwrap();
    p.set_transform_ease(&c, Some(secs(1)), Ease::InOut)
        .unwrap();
    let eases = |p: &Project| {
        p.view()
            .clip(&c)
            .unwrap()
            .1
            .transform_keys
            .iter()
            .map(|k| k.ease)
            .collect::<Vec<_>>()
    };
    assert_eq!(eases(&p), vec![Ease::InOut, Ease::Linear, Ease::Linear]);
    // Changing the key's value keeps its easing; moving it carries it along.
    p.set_transform_key(&c, secs(1), &moved(-50)).unwrap();
    p.move_transform_key(&c, secs(1), secs(2)).unwrap();
    let keys = p.view().clip(&c).unwrap().1.transform_keys.clone();
    assert_eq!(
        (keys[0].at, keys[0].transform.x, keys[0].ease),
        (secs(2), -50, Ease::InOut)
    );
    // Every key at once.
    p.set_transform_ease(&c, None, Ease::Hold).unwrap();
    assert_eq!(eases(&p), vec![Ease::Hold; 3]);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Easing"));
    assert_eq!(eases(&p), vec![Ease::InOut, Ease::Linear, Ease::Linear]);
    // The same easing again is no new step; a missing key is an error.
    p.set_transform_ease(&c, Some(secs(2)), Ease::InOut)
        .unwrap();
    assert_eq!(p.undo().unwrap().as_deref(), Some("Move keyframe"));
    assert_eq!(
        p.set_transform_ease(&c, Some(secs(9)), Ease::In),
        Err(ProjectError::NoKey)
    );
}

#[test]
fn level_ease_survives_save_and_load() {
    let (mut p, c) = setup();
    p.set_level_key(&c, Level::Opacity, secs(0), 0).unwrap();
    p.set_level_key(&c, Level::Opacity, secs(2), 1000).unwrap();
    p.set_level_key(&c, Level::Volume, secs(0), -600).unwrap();
    p.set_level_ease(&c, Level::Opacity, Some(secs(0)), Ease::Out)
        .unwrap();
    p.set_level_ease(&c, Level::Volume, None, Ease::Bounce)
        .unwrap();
    let bytes = p.to_bytes().unwrap();
    let q = Project::from_bytes(&bytes).unwrap();
    let v = q.view();
    let clip = v.clip(&c).unwrap().1;
    assert_eq!(clip.opacity_keys[0].ease, Ease::Out);
    assert_eq!(clip.opacity_keys[1].ease, Ease::Linear);
    assert_eq!(clip.volume_keys[0].ease, Ease::Bounce);
    assert_eq!(
        p.set_level_ease(&c, Level::Volume, Some(secs(4)), Ease::In),
        Err(ProjectError::NoKey)
    );
}

#[test]
fn reversing_a_clip_moves_each_easing_to_the_other_end() {
    let (mut p, c) = setup();
    p.set_transform_key(&c, secs(1), &moved(0)).unwrap();
    p.set_transform_key(&c, secs(3), &moved(100)).unwrap();
    p.set_transform_key(&c, secs(6), &moved(200)).unwrap();
    // 1→3 eases in, 3→6 holds.
    p.set_transform_ease(&c, Some(secs(1)), Ease::In).unwrap();
    p.set_transform_ease(&c, Some(secs(3)), Ease::Hold).unwrap();
    p.set_clip_reversed(&c, true).unwrap();
    let keys = p.view().clip(&c).unwrap().1.transform_keys.clone();
    let xs: Vec<_> = keys.iter().map(|k| (k.transform.x, k.ease)).collect();
    // Played backwards: 200→100 holds, 100→0 eases out.
    assert_eq!(
        xs,
        vec![(200, Ease::Hold), (100, Ease::Out), (0, Ease::Linear)]
    );
    p.set_clip_reversed(&c, false).unwrap();
    let back: Vec<_> = p
        .view()
        .clip(&c)
        .unwrap()
        .1
        .transform_keys
        .iter()
        .map(|k| (k.at, k.ease))
        .collect();
    assert_eq!(
        back,
        vec![
            (secs(1), Ease::In),
            (secs(3), Ease::Hold),
            (secs(6), Ease::Linear)
        ]
    );
}
