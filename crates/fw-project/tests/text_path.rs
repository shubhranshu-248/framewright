use fw_project::{Flicks, Project, ProjectError, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn titles_keep_their_path_and_bend() {
    let mut p = Project::new(&ProjectSettings::default());
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_title(&t, Flicks::ZERO, Flicks::ONE_SECOND * 3, "Round we go")
        .unwrap();
    let before = p.view().clip(&c).unwrap().1.title.clone().unwrap();
    assert_eq!((before.path.as_str(), before.bend), ("none", 0));

    let arc = TitleStyle {
        path: "arc".into(),
        bend: -60,
        ..before.clone()
    };
    p.set_title(&c, &arc).unwrap();
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    let got = reopened.view().clip(&c).unwrap().1.title.clone().unwrap();
    assert_eq!((got.path.as_str(), got.bend), ("arc", -60));

    for bad in [
        TitleStyle {
            path: "spiral".into(),
            ..before.clone()
        },
        TitleStyle {
            bend: 101,
            ..before.clone()
        },
    ] {
        assert!(matches!(
            p.set_title(&c, &bad),
            Err(ProjectError::InvalidTitle)
        ));
    }
    p.undo().unwrap();
    assert_eq!(
        p.view().clip(&c).unwrap().1.title.clone().unwrap().path,
        "none"
    );
}
