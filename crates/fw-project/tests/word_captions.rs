use fw_project::{Flicks, Project, ProjectError, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn titles_take_word_by_word_animations() {
    let mut p = Project::new(&ProjectSettings::default());
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_title(&t, Flicks::ZERO, Flicks::ONE_SECOND * 3, "one two three")
        .unwrap();
    for anim in ["words", "karaoke"] {
        let style = TitleStyle {
            text: "one two three".into(),
            animation: anim.into(),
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
            anim
        );
    }
    let bad = TitleStyle {
        animation: "bounce".into(),
        ..TitleStyle::default()
    };
    assert_eq!(p.set_title(&c, &bad), Err(ProjectError::InvalidTitle));
}

#[test]
fn a_caption_track_is_restyled_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let s = |n: i64| Flicks::ONE_SECOND * n;
    let cues = vec![
        (s(0), s(2), "first line".to_string()),
        (s(2), s(2), "second line".to_string()),
        (s(5), s(1), "third".to_string()),
    ];
    let track = p
        .import_subtitles("Subtitles", &cues, &TitleStyle::default())
        .unwrap();
    let ids: Vec<String> = p
        .view()
        .track(&track)
        .unwrap()
        .clips
        .iter()
        .map(|c| c.id.clone())
        .collect();
    let look = TitleStyle {
        text: "ignored".into(),
        animation: "karaoke".into(),
        size: 72,
        ..TitleStyle::default()
    };
    assert_eq!(p.restyle_titles_like(&ids[1], &look).unwrap(), 3);
    let view = p.view();
    for (id, (_, _, text)) in ids.iter().zip(&cues) {
        let t = view.clip(id).unwrap().1.title.clone().unwrap();
        assert_eq!(
            (t.text.as_str(), t.animation.as_str(), t.size),
            (text.as_str(), "karaoke", 72)
        );
    }
    assert_eq!(p.undo().unwrap().as_deref(), Some("Caption style"));
    assert_eq!(
        p.view()
            .clip(&ids[0])
            .unwrap()
            .1
            .title
            .clone()
            .unwrap()
            .animation,
        "none"
    );
}
