use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

#[test]
fn sets_fades_on_many_clips_as_one_step_or_none() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "talk.mp4".into(),
            duration: secs(60.0),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    let a = p
        .insert_clip(&v1, &m, secs(0.0), secs(0.0), secs(10.0))
        .unwrap();
    let b = p
        .insert_clip(&a1, &m, secs(0.0), secs(0.0), secs(4.0))
        .unwrap();
    let fades = |p: &Project, id: &str| {
        let v = p.view();
        let (_, c) = v.clip(id).unwrap();
        (c.fade_in, c.fade_out)
    };
    assert!(matches!(
        p.set_many_fades(&[
            (a.clone(), secs(2.0), Flicks::ZERO),
            (b.clone(), secs(3.0), secs(2.0))
        ]),
        Err(ProjectError::InvalidFade)
    ));
    assert_eq!(fades(&p, &a), (Flicks::ZERO, Flicks::ZERO));
    p.set_many_fades(&[
        (a.clone(), secs(2.0), Flicks::ZERO),
        (b.clone(), secs(2.0), secs(1.0)),
    ])
    .unwrap();
    assert_eq!(fades(&p, &a), (secs(2.0), Flicks::ZERO));
    assert_eq!(fades(&p, &b), (secs(2.0), secs(1.0)));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Fades"));
    assert_eq!(fades(&p, &b), (Flicks::ZERO, Flicks::ZERO));
}
