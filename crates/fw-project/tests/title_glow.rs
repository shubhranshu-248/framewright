use fw_project::{Flicks, Project, ProjectError, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn neon_glow_is_kept_checked_and_cleared() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let neon = TitleStyle {
        text: "OPEN".into(),
        color: "#ff4fd8".into(),
        glow: 80,
        ..TitleStyle::default()
    };
    let c = p
        .insert_styled_title(&v1, Flicks::ZERO, Flicks::ONE_SECOND, &neon, "Add title")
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
            .glow,
        80
    );
    let too_much = TitleStyle {
        glow: 101,
        ..neon.clone()
    };
    assert_eq!(p.set_title(&c, &too_much), Err(ProjectError::InvalidTitle));
    let plain = TitleStyle { glow: 0, ..neon };
    p.set_title(&c, &plain).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.title.as_ref().unwrap().glow, 0);
}
