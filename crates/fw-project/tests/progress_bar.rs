use fw_project::{Flicks, Project, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn a_progress_bar_is_a_shape_that_is_kept() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    assert!(TitleStyle::SHAPES.contains(&"progress"));
    let bar = TitleStyle {
        text: String::new(),
        y: 985,
        shape: "progress".into(),
        shape_w: 1000,
        shape_h: 12,
        shape_fill: "#f0a63a".into(),
        shape_stroke_color: "#ffffff".into(),
        ..TitleStyle::default()
    };
    let c = p
        .insert_styled_title(
            &v1,
            Flicks::ZERO,
            Flicks::ONE_SECOND * 60,
            &bar,
            "Add progress bar",
        )
        .unwrap();
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(
        reopened.view().clip(&c).unwrap().1.title.as_ref(),
        Some(&bar)
    );
}
