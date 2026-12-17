use fw_project::{
    Flicks, MARKER_NOTE_CHARS_MAX, MarkerView, Project, ProjectError, ProjectSettings,
};

#[test]
fn marker_notes_round_trip_and_undo() {
    let mut p = Project::new(&ProjectSettings::default());
    let id = p.add_marker(Flicks(705_600_000), "Intro").unwrap();
    let plain = p.view().markers[0].clone();
    assert_eq!(plain.colour, None);
    assert_eq!(plain.note, "");
    assert!(!plain.done);

    p.set_marker_note(&id, "red", "Logo is cut off here", false)
        .unwrap();
    let m = &p.view().markers[0];
    assert_eq!(m.colour.as_deref(), Some("red"));
    assert_eq!(m.note, "Logo is cut off here");
    assert!(!m.done);

    p.set_marker_note(&id, "green", "Logo is cut off here", true)
        .unwrap();
    assert!(p.view().markers[0].done);

    // Moving or renaming keeps the note.
    p.set_marker(&id, Flicks(2 * 705_600_000), "Intro card")
        .unwrap();
    assert_eq!(p.view().markers[0].note, "Logo is cut off here");

    p.undo().unwrap();
    p.undo().unwrap();
    assert!(!p.view().markers[0].done);
    assert_eq!(p.view().markers[0].colour.as_deref(), Some("red"));

    p.set_marker_note(&id, "", "", false).unwrap();
    let back = &p.view().markers[0];
    let want = MarkerView {
        length: Flicks::ZERO,
        at: back.at,
        name: back.name.clone(),
        ..plain
    };
    assert_eq!(*back, want);
}

#[test]
fn marker_notes_refuse_bad_input() {
    let mut p = Project::new(&ProjectSettings::default());
    let id = p.add_marker(Flicks(0), "A").unwrap();
    assert!(matches!(
        p.set_marker_note(&id, "teal", "", false),
        Err(ProjectError::InvalidLabel(_))
    ));
    let long = "x".repeat(MARKER_NOTE_CHARS_MAX + 1);
    assert!(matches!(
        p.set_marker_note(&id, "", &long, false),
        Err(ProjectError::MarkerNoteTooLong(_))
    ));
    assert!(matches!(
        p.set_marker_note("nope", "", "", false),
        Err(ProjectError::UnknownMarker(_))
    ));
}
