use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

#[test]
fn many_transitions_land_in_one_step_or_not_at_all() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "shot.mp4".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 60,
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let s = Flicks::ONE_SECOND;
    let _a = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, s * 4)
        .unwrap();
    let b = p.insert_clip(&t, &m, s * 4, s * 4, s * 4).unwrap();
    let c = p.insert_clip(&t, &m, s * 8, s * 8, s * 4).unwrap();
    p.set_transitions(&[
        (b.clone(), s, "black".into()),
        (c.clone(), s * 2, "push-up".into()),
    ])
    .unwrap();
    let v = p.view();
    let got = |id: &str| {
        let c = v.clip(id).unwrap().1;
        (c.dissolve, c.dissolve_kind.clone())
    };
    assert_eq!(got(&b), (s, "black".to_string()));
    assert_eq!(got(&c), (s * 2, "push-up".to_string()));
    assert_eq!(
        p.set_transitions(&[
            (b.clone(), s, "cross".into()),
            (c.clone(), s * 9, "cross".into())
        ]),
        Err(ProjectError::InvalidDissolve)
    );
    assert_eq!(p.view().clip(&b).unwrap().1.dissolve_kind, "black");
    assert_eq!(p.undo().unwrap().as_deref(), Some("Transitions"));
    assert_eq!(p.view().clip(&c).unwrap().1.dissolve, Flicks::ZERO);
}
