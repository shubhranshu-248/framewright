use fw_project::{ClipMask, Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() * s)
}

const LIGHT: ClipMask = ClipMask {
    ellipse: true,
    x: 500,
    y: 450,
    width: 350,
    height: 500,
    feather: 120,
    invert: false,
};

#[test]
fn spotlight_darkens_a_copy_with_a_hole_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "fp-a".into(),
            duration: secs(60),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.insert_clip(&v1, &m, secs(0), secs(0), secs(10)).unwrap();
    let tracks_before = p.view().tracks.len();
    let (t, c) = p
        .spotlight_copy_above(&a, secs(2), secs(6), LIGHT, 1500, "Spotlight")
        .unwrap();
    let view = p.view();
    assert_eq!(view.tracks.len(), tracks_before + 1);
    assert_eq!(view.tracks.last().unwrap().id, t);
    let (_, copy) = view.clip(&c).unwrap();
    assert_eq!((copy.start, copy.duration), (secs(2), secs(4)));
    assert_eq!(copy.grade.exposure, -1500);
    assert_eq!(copy.grade.saturation, 700);
    let mask = copy.mask.unwrap();
    assert!(mask.invert && mask.ellipse);
    assert_eq!((mask.x, mask.y, mask.width), (500, 450, 350));
    assert_eq!(p.history().last().map(String::as_str), Some("Spotlight"));
    p.undo().unwrap();
    assert_eq!(p.view().tracks.len(), tracks_before);
}

#[test]
fn spotlight_checks_its_inputs() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "fp-a".into(),
            duration: secs(60),
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.insert_clip(&v1, &m, secs(0), secs(0), secs(10)).unwrap();
    assert_eq!(
        p.spotlight_copy_above(&a, secs(0), secs(5), LIGHT, 0, "Spotlight"),
        Err(ProjectError::InvalidGrade)
    );
    let inverted = ClipMask {
        invert: true,
        ..LIGHT
    };
    assert_eq!(
        p.spotlight_copy_above(&a, secs(0), secs(5), inverted, 1000, "Spotlight"),
        Err(ProjectError::InvalidMask)
    );
    assert!(
        p.spotlight_copy_above(&a, secs(20), secs(30), LIGHT, 1000, "Spotlight")
            .is_err()
    );
}
