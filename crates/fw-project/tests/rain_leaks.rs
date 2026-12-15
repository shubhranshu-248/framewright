use fw_project::{Flicks, Project, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn rain_and_light_leaks_are_kept() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    for (i, kind) in ["rain", "leaks"].into_iter().enumerate() {
        let style = TitleStyle {
            text: String::new(),
            particles: kind.into(),
            particle_count: 4,
            ..TitleStyle::default()
        };
        let c = p
            .insert_styled_title(
                &v1,
                Flicks::ONE_SECOND * (10 * i as i64),
                Flicks::ONE_SECOND * 5,
                &style,
                "Add particles",
            )
            .unwrap();
        let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
        let view = reopened.view();
        assert_eq!(view.clip(&c).unwrap().1.title.as_ref(), Some(&style));
    }
}
