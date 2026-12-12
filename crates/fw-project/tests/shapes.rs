use fw_project::{Flicks, Project, ProjectError, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn a_shape_title_is_added_in_one_step_and_kept() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let bar = TitleStyle {
        text: "Shubh, editor".into(),
        shape: "rect".into(),
        shape_w: 520,
        shape_h: 110,
        shape_fill: "#16181b".into(),
        shape_stroke: 4,
        shape_stroke_color: "#f0a63a".into(),
        radius: 30,
        ..TitleStyle::default()
    };
    let c = p
        .insert_styled_title(&v1, Flicks::ZERO, Flicks::ONE_SECOND * 4, &bar, "Add shape")
        .unwrap();
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(
        reopened.view().clip(&c).unwrap().1.title.as_ref(),
        Some(&bar)
    );
    assert_eq!(p.history().last().map(String::as_str), Some("Add shape"));

    let plain = p
        .insert_title(&v1, Flicks::ONE_SECOND * 5, Flicks::ONE_SECOND, "Hi")
        .unwrap();
    assert_eq!(
        p.view()
            .clip(&plain)
            .unwrap()
            .1
            .title
            .as_ref()
            .unwrap()
            .shape,
        "none"
    );
}

#[test]
fn bad_shapes_are_refused() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let ok = TitleStyle {
        shape: "ellipse".into(),
        shape_fill: String::new(),
        ..TitleStyle::default()
    };
    let c = p
        .insert_styled_title(&v1, Flicks::ZERO, Flicks::ONE_SECOND, &ok, "Add shape")
        .unwrap();
    for bad in [
        TitleStyle {
            shape: "star".into(),
            ..ok.clone()
        },
        TitleStyle {
            shape_w: 1001,
            ..ok.clone()
        },
        TitleStyle {
            shape_fill: "orange".into(),
            ..ok.clone()
        },
        TitleStyle {
            radius: 101,
            ..ok.clone()
        },
    ] {
        assert!(matches!(
            p.set_title(&c, &bad),
            Err(ProjectError::InvalidTitle)
        ));
        assert!(matches!(
            p.insert_styled_title(&v1, Flicks::ONE_SECOND * 3, Flicks::ONE_SECOND, &bad, "x"),
            Err(ProjectError::InvalidTitle)
        ));
    }
}
