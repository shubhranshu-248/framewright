use fw_project::{Flicks, Project, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn titles_can_roll_up_like_credits() {
    let mut p = Project::new(&ProjectSettings::default());
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_title(&t, Flicks::ZERO, Flicks::ONE_SECOND * 20, "Cast")
        .unwrap();
    let style = TitleStyle {
        text: "Directed by\nAsha".into(),
        animation: "roll".into(),
        ..TitleStyle::default()
    };
    p.set_title(&c, &style).unwrap();
    assert_eq!(
        p.view()
            .clip(&c)
            .unwrap()
            .1
            .title
            .as_ref()
            .unwrap()
            .animation,
        "roll"
    );
}
