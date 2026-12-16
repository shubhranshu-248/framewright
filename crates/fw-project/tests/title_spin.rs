use fw_project::{Flicks, Project, ProjectSettings, TitleStyle, TrackKind};

#[test]
fn spin_zoom_flicker_are_kept() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    for anim in ["spin", "zoom", "flicker"] {
        let style = TitleStyle {
            text: "Big news".into(),
            animation: anim.into(),
            ..TitleStyle::default()
        };
        let c = p
            .insert_styled_title(
                &v1,
                Flicks::ONE_SECOND * 2,
                Flicks::ONE_SECOND,
                &style,
                "Add title",
            )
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
            anim
        );
        p.undo().unwrap();
    }
}
