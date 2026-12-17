use fw_project::{
    FAVOURITE_NAME_CHARS_MAX, Flicks, MediaInfo, Project, ProjectError, ProjectSettings,
};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn project() -> (Project, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "take.mp4".into(),
            fingerprint: "fp".into(),
            duration: secs(30.0),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    (p, m)
}

#[test]
fn add_rename_delete_and_undo() {
    let (mut p, m) = project();
    assert!(p.view().favourites.is_empty());
    let b = p
        .add_favourite(&m, secs(10.0), secs(12.0), "Laugh")
        .unwrap();
    let a = p.add_favourite(&m, secs(2.0), secs(5.0), "  ").unwrap();
    let v = p.view();
    assert_eq!(
        v.favourites
            .iter()
            .map(|f| f.id.clone())
            .collect::<Vec<_>>(),
        [a.clone(), b.clone()]
    );
    assert_eq!(v.favourites[0].name, "");
    assert_eq!(v.favourites[1].name, "Laugh");
    assert_eq!(v.favourites[1].from, secs(10.0));

    p.rename_favourite(&a, "Best line").unwrap();
    assert_eq!(p.view().favourites[0].name, "Best line");
    p.undo().unwrap();
    assert_eq!(p.view().favourites[0].name, "");

    p.delete_favourite(&b).unwrap();
    assert_eq!(p.view().favourites.len(), 1);
    p.undo().unwrap();
    assert_eq!(p.view().favourites.len(), 2);
}

#[test]
fn bad_ranges_and_ids_are_refused() {
    let (mut p, m) = project();
    for (from, to) in [(5.0, 5.0), (6.0, 5.0), (-1.0, 2.0), (20.0, 31.0)] {
        assert!(matches!(
            p.add_favourite(&m, secs(from), secs(to), ""),
            Err(ProjectError::InvalidFavourite)
        ));
    }
    assert!(p.add_favourite("nope", secs(0.0), secs(1.0), "").is_err());
    assert!(p.rename_favourite("nope", "x").is_err());
    assert!(p.delete_favourite("nope").is_err());
}

#[test]
fn long_names_are_cut() {
    let (mut p, m) = project();
    p.add_favourite(
        &m,
        secs(0.0),
        secs(1.0),
        &"a".repeat(FAVOURITE_NAME_CHARS_MAX + 5),
    )
    .unwrap();
    assert_eq!(p.view().favourites[0].name.len(), FAVOURITE_NAME_CHARS_MAX);
}

#[test]
fn favourites_of_removed_media_are_hidden() {
    let (mut p, m) = project();
    p.add_favourite(&m, secs(0.0), secs(1.0), "x").unwrap();
    p.remove_media(&m).unwrap();
    assert!(p.view().favourites.is_empty());
}
