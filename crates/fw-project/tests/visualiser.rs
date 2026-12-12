use fw_project::{Flicks, Project, ProjectError, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn visualiser_titles_are_kept_and_checked() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let bars = TitleStyle {
        text: String::new(),
        visual: "bars".into(),
        visual_color: "#f0a63a".into(),
        shape_w: 800,
        shape_h: 300,
        ..TitleStyle::default()
    };
    let c = p
        .insert_styled_title(
            &v1,
            Flicks::ZERO,
            Flicks::ONE_SECOND * 5,
            &bars,
            "Add visualiser",
        )
        .unwrap();
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(
        reopened.view().clip(&c).unwrap().1.title.as_ref(),
        Some(&bars)
    );
    assert_eq!(TitleStyle::default().visual, "none");
    for bad in [
        TitleStyle {
            visual: "laser".into(),
            ..bars.clone()
        },
        TitleStyle {
            visual_color: "orange".into(),
            ..bars.clone()
        },
    ] {
        assert!(matches!(
            p.set_title(&c, &bad),
            Err(ProjectError::InvalidTitle)
        ));
    }
    let ring = TitleStyle {
        visual: "ring".into(),
        visual_color: String::new(),
        ..bars
    };
    p.set_title(&c, &ring).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.title.as_ref(), Some(&ring));
}
