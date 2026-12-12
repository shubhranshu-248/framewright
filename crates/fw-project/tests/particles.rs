use fw_project::{Flicks, Project, ProjectError, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn particle_titles_are_kept_and_checked() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let snow = TitleStyle {
        text: String::new(),
        particles: "snow".into(),
        particle_count: 300,
        particle_color: "#dfe8ff".into(),
        ..TitleStyle::default()
    };
    let c = p
        .insert_styled_title(
            &v1,
            Flicks::ZERO,
            Flicks::ONE_SECOND * 5,
            &snow,
            "Add particles",
        )
        .unwrap();
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(
        reopened.view().clip(&c).unwrap().1.title.as_ref(),
        Some(&snow)
    );
    for bad in [
        TitleStyle {
            particles: "fire".into(),
            ..snow.clone()
        },
        TitleStyle {
            particle_count: 0,
            ..snow.clone()
        },
        TitleStyle {
            particle_count: 501,
            ..snow.clone()
        },
        TitleStyle {
            particle_color: "white".into(),
            ..snow.clone()
        },
    ] {
        assert!(matches!(
            p.set_title(&c, &bad),
            Err(ProjectError::InvalidTitle)
        ));
    }
    let plain = p
        .insert_title(&v1, Flicks::ONE_SECOND * 6, Flicks::ONE_SECOND, "Hi")
        .unwrap();
    let t = p.view().clip(&plain).unwrap().1.title.clone().unwrap();
    assert_eq!((t.particles.as_str(), t.particle_count), ("none", 120));
}
