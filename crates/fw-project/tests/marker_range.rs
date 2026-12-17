use fw_project::{Flicks, Project, ProjectError, ProjectSettings};

fn s(x: f64) -> Flicks {
    Flicks::from_seconds_f64(x)
}

#[test]
fn range_marker_round_trip_and_undo() {
    let mut p = Project::new(&ProjectSettings::default());
    let id = p.add_range_marker(s(2.0), s(5.0), "Scene 1").unwrap();
    let m = p.view().markers.into_iter().find(|m| m.id == id).unwrap();
    assert_eq!(m.at, s(2.0));
    assert_eq!(m.length, s(3.0));
    assert_eq!(m.name, "Scene 1");

    p.set_marker_length(&id, s(1.0)).unwrap();
    assert_eq!(p.view().markers[0].length, s(1.0));
    p.set_marker_length(&id, Flicks::ZERO).unwrap();
    assert_eq!(p.view().markers[0].length, Flicks::ZERO);
    p.undo().unwrap();
    assert_eq!(p.view().markers[0].length, s(1.0));

    // Moving and renaming keeps the length.
    p.set_marker(&id, s(4.0), "Scene 1b").unwrap();
    let m = &p.view().markers[0];
    assert_eq!((m.at, m.length), (s(4.0), s(1.0)));

    // Point markers have no length.
    let k = p.add_marker(s(9.0), "pt").unwrap();
    let pt = p.view().markers.into_iter().find(|m| m.id == k).unwrap();
    assert_eq!(pt.length, Flicks::ZERO);
}

#[test]
fn range_marker_rejects_bad_ranges() {
    let mut p = Project::new(&ProjectSettings::default());
    assert!(matches!(
        p.add_range_marker(s(3.0), s(3.0), "x"),
        Err(ProjectError::InvalidMarkerLength)
    ));
    assert!(matches!(
        p.add_range_marker(s(-1.0), s(3.0), "x"),
        Err(ProjectError::NegativeStart)
    ));
    assert!(matches!(
        p.set_marker_length("nope", s(1.0)),
        Err(ProjectError::UnknownMarker(_))
    ));
    let id = p.add_marker(s(1.0), "a").unwrap();
    assert!(matches!(
        p.set_marker_length(&id, Flicks(-5)),
        Err(ProjectError::InvalidMarkerLength)
    ));
}
