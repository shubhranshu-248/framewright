use fw_project::{
    Ease, Flicks, Level, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn setup() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "shot.mp4".into(),
            fingerprint: "fp-shot".into(),
            duration: secs(20),
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(10)).unwrap();
    (p, c, t)
}

#[test]
fn effect_levels_parse_and_check_their_range() {
    for l in Level::ALL {
        assert_eq!(Level::parse(l.name()), Some(l));
    }
    assert_eq!(Level::parse("wobble"), None);
    assert!(Level::Blur.is_valid(1000));
    assert!(!Level::Glow.is_valid(1001));
    assert!(!Level::Grain.is_valid(-1));
}

#[test]
fn effects_animate_with_keys_easing_and_undo() {
    let (mut p, c, _) = setup();
    p.set_level_key(&c, Level::Blur, secs(0), 1000).unwrap();
    p.set_level_key(&c, Level::Blur, secs(2), 0).unwrap();
    p.set_level_key(&c, Level::Vignette, secs(1), 600).unwrap();
    p.set_level_ease(&c, Level::Blur, Some(secs(0)), Ease::Out)
        .unwrap();
    assert_eq!(
        p.set_level_key(&c, Level::Glow, secs(1), 2000),
        Err(ProjectError::InvalidKeyValue(2000))
    );
    let v = p.view();
    let k = &v.clip(&c).unwrap().1.effect_keys;
    assert_eq!(
        k.blur.iter().map(|k| (k.value, k.ease)).collect::<Vec<_>>(),
        vec![(1000, Ease::Out), (0, Ease::Linear)]
    );
    assert_eq!(k.vignette.len(), 1);
    assert!(k.sharpen.is_empty() && k.glow.is_empty() && k.grain.is_empty());
    assert!(!k.is_empty());
    p.move_level_key(&c, Level::Vignette, secs(1), secs(3))
        .unwrap();
    p.delete_level_key(&c, Level::Blur, None).unwrap();
    assert!(p.view().clip(&c).unwrap().1.effect_keys.blur.is_empty());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Delete keyframes"));
    assert_eq!(p.view().clip(&c).unwrap().1.effect_keys.blur.len(), 2);
}

#[test]
fn effect_keys_follow_splits_reversal_and_saving() {
    let (mut p, c, _) = setup();
    p.set_level_key(&c, Level::Grain, secs(1), 200).unwrap();
    p.set_level_key(&c, Level::Grain, secs(8), 900).unwrap();
    let right = p.split_clip(&c, secs(5)).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.effect_keys.grain.len(), 2);
    p.set_clip_reversed(&c, true).unwrap();
    let g = p.view().clip(&c).unwrap().1.effect_keys.grain.clone();
    assert_eq!(
        g.iter().map(|k| k.value).collect::<Vec<_>>(),
        vec![900, 200]
    );
    let q = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(q.view().clip(&c).unwrap().1.effect_keys.grain, g);
}
