use fw_project::{Flicks, Project, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn highlighter_animation_is_kept() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let style = TitleStyle {
        text: "Big news".into(),
        animation: "marker".into(),
        ..TitleStyle::default()
    };
    let c = p
        .insert_styled_title(&v1, Flicks::ZERO, Flicks::ONE_SECOND, &style, "Add title")
        .unwrap();
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(
        reopened
            .view()
            .clip(&c)
            .unwrap()
            .1
            .title
            .as_ref()
            .unwrap()
            .animation,
        "marker"
    );
}
