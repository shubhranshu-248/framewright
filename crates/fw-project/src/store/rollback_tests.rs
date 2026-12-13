//! A failed edit's partial writes are thrown away.

use loro::LoroMap;

use super::{Project, TrackKind};
use crate::model::ProjectSettings;

#[test]
fn rollback_drops_a_failed_edits_writes_without_an_undo_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    p.rename_track(&v1, "Main").unwrap();
    let before = p.view();
    // A failed edit that wrote before it gave up.
    p.track_map(&v1)
        .unwrap()
        .insert("name", "half-done")
        .unwrap();
    p.doc
        .get_map("clips")
        .insert_container("junk", LoroMap::new())
        .unwrap();
    assert!(p.rollback_pending());
    assert!(!p.rollback_pending());
    assert_eq!(p.view(), before);
    // History is untouched and undo still steps back through real edits.
    assert_eq!(p.history(), ["Add track V1", "Rename track"]);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Rename track"));
    assert_eq!(p.view().track(&v1).unwrap().name, "V1");
    assert_eq!(p.undo().unwrap().as_deref(), Some("Add track V1"));
    assert!(p.view().tracks.is_empty());
    assert!(p.doc.get_map("clips").get("junk").is_none());
    p.redo().unwrap();
    p.redo().unwrap();
    assert_eq!(p.view(), before);
}

#[test]
fn rollback_restores_a_deleted_container_and_keeps_redo_honest() {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    p.rename_track(&v1, "Main").unwrap();
    p.undo().unwrap();
    let before = p.view();
    p.doc.get_map("track_info").delete(&v1).unwrap();
    assert!(p.rollback_pending());
    assert_eq!(p.view(), before);
    // A failed edit ends redo like any edit, and never redoes the junk.
    assert_eq!(p.redo().unwrap(), None);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Add track V1"));
    assert!(p.view().tracks.is_empty());
    p.rename_track("nope", "x").unwrap_err();
    assert_eq!(p.redo().unwrap().as_deref(), Some("Add track V1"));
    assert_eq!(p.view(), before);
}
