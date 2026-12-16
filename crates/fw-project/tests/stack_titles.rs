use fw_project::{Flicks, Project, ProjectError, ProjectSettings, TitleStyle, TrackKind};

fn style(text: &str) -> TitleStyle {
    TitleStyle {
        text: text.into(),
        ..TitleStyle::default()
    }
}

#[test]
fn stacks_titles_on_free_then_new_tracks_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let s = Flicks::ONE_SECOND;
    // V1 is busy over the whole stack, so every title needs a new track.
    p.insert_title(&v1, Flicks::ZERO, s * 30, "busy").unwrap();
    let before = p.view().tracks.len();
    let ids = p
        .stack_titles(
            s * 10,
            s * 20,
            &[style("a"), style("b"), style("c")],
            "Add end screen",
        )
        .unwrap();
    let v = p.view();
    assert_eq!(v.tracks.len(), before + 3);
    let tracks: Vec<&str> = ids
        .iter()
        .map(|id| v.clip(id).unwrap().0.id.as_str())
        .collect();
    assert_eq!(tracks.len(), 3);
    assert!(tracks[0] != tracks[1] && tracks[1] != tracks[2]);
    assert!(tracks.iter().all(|t| *t != v1));
    assert_eq!(v.clip(&ids[1]).unwrap().1.start, s * 10);
    assert_eq!(v.clip(&ids[2]).unwrap().1.title.as_ref().unwrap().text, "c");
    let names: Vec<&str> = v.tracks.iter().map(|t| t.name.as_str()).collect();
    assert_eq!(names[before..], ["V2", "V3", "V4"]);
    p.undo().unwrap();
    assert_eq!(p.view().tracks.len(), before);
}

#[test]
fn uses_a_free_track_first_and_checks_its_input() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let ids = p
        .stack_titles(
            Flicks::ZERO,
            Flicks::ONE_SECOND,
            &[style("a"), style("b")],
            "x",
        )
        .unwrap();
    assert_eq!(p.view().clip(&ids[0]).unwrap().0.id, v1);
    assert_eq!(
        p.stack_titles(Flicks::ZERO, Flicks::ZERO, &[style("a")], "x"),
        Err(ProjectError::EmptyClip)
    );
    assert_eq!(
        p.stack_titles(Flicks::ZERO, Flicks::ONE_SECOND, &[], "x"),
        Err(ProjectError::InvalidTitle)
    );
}
