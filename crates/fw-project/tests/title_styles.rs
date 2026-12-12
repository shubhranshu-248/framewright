use fw_project::{Flicks, Project, ProjectError, ProjectSettings, TitleStyle, TrackKind};

fn title() -> (Project, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_title(&t, Flicks::ZERO, Flicks::ONE_SECOND * 3, "Hello")
        .unwrap();
    (p, c)
}

#[test]
fn titles_keep_gradient_outline_colour_shadow_and_letters() {
    let (mut p, c) = title();
    let before = p.view().clip(&c).unwrap().1.title.clone().unwrap();
    assert_eq!(before.color2, "");
    assert_eq!(before.outline_color, "#000000");
    assert_eq!(before.shadow, TitleStyle::SHADOW_DEFAULT);
    let style = TitleStyle {
        text: "Hello".into(),
        color2: "#f0a63a".into(),
        outline_color: "#5fb4d6".into(),
        outline: 4,
        shadow: 0,
        animation: "letters".into(),
        ..TitleStyle::default()
    };
    p.set_title(&c, &style).unwrap();
    let after = p.view().clip(&c).unwrap().1.title.clone().unwrap();
    assert_eq!(after, style);
    let back = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(
        back.view().clip(&c).unwrap().1.title.clone().unwrap(),
        style
    );
}

#[test]
fn bad_text_looks_are_refused() {
    let (mut p, c) = title();
    for bad in [
        TitleStyle {
            color2: "orange".into(),
            ..TitleStyle::default()
        },
        TitleStyle {
            outline_color: "#12345".into(),
            ..TitleStyle::default()
        },
        TitleStyle {
            shadow: 101,
            ..TitleStyle::default()
        },
        TitleStyle {
            animation: "wobble".into(),
            ..TitleStyle::default()
        },
    ] {
        assert_eq!(p.set_title(&c, &bad), Err(ProjectError::InvalidTitle));
    }
}
