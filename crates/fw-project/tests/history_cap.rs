use fw_project::{MAX_UNDO_STEPS, Project, ProjectSettings, TrackKind};

#[test]
fn history_keeps_naming_new_edits_once_undo_is_full() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    for i in 0..MAX_UNDO_STEPS + 5 {
        p.rename_track(&v1, &format!("V1 take {i}")).unwrap();
    }
    assert_eq!(p.history().len(), MAX_UNDO_STEPS);
    // A different edit past the cap still gets its own History entry.
    p.add_track(TrackKind::Audio, "A1").unwrap();
    assert_eq!(p.history().len(), MAX_UNDO_STEPS);
    let newest = p.history().last().unwrap().clone();
    assert!(newest.contains("A1"), "newest step is {newest}");
    assert!(!p.history()[0].contains("A1"));
    assert_eq!(p.view().tracks.len(), 2);
    assert_eq!(p.undo().unwrap().as_deref(), Some(newest.as_str()));
    assert_eq!(p.view().tracks.len(), 1);
    // Every listed step can be undone, and nothing past them.
    let mut undone = 1;
    while p.undo().unwrap().is_some() {
        undone += 1;
    }
    assert_eq!(undone, MAX_UNDO_STEPS);
    assert!(p.history().is_empty());
}
