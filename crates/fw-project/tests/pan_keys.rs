use fw_project::{Flicks, Level, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn setup() -> (Project, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.wav".into(),
            fingerprint: "fp-talk".into(),
            duration: secs(20),
            has_video: false,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Audio, "A1").unwrap();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(10)).unwrap();
    (p, c)
}

#[test]
fn pan_is_a_keyable_level_from_left_to_right() {
    assert_eq!(Level::parse("pan"), Some(Level::Pan));
    assert!(Level::Pan.is_valid(-100) && Level::Pan.is_valid(100));
    assert!(!Level::Pan.is_valid(101) && !Level::Pan.is_valid(-101));
}

#[test]
fn pan_keys_animate_split_and_undo() {
    let (mut p, c) = setup();
    p.set_level_key(&c, Level::Pan, secs(0), -100).unwrap();
    p.set_level_key(&c, Level::Pan, secs(8), 100).unwrap();
    assert_eq!(
        p.set_level_key(&c, Level::Pan, secs(4), 150),
        Err(ProjectError::InvalidKeyValue(150))
    );
    let v = p.view();
    let keys = &v.clip(&c).unwrap().1.pan_keys;
    assert_eq!(
        keys.iter().map(|k| k.value).collect::<Vec<_>>(),
        vec![-100, 100]
    );
    let again = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(again.view().clip(&c).unwrap().1.pan_keys.len(), 2);
    p.delete_level_key(&c, Level::Pan, None).unwrap();
    assert!(p.view().clip(&c).unwrap().1.pan_keys.is_empty());
    p.undo().unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.pan_keys.len(), 2);
}
