use fw_project::{Flicks, MediaInfo, MediaMeta, Project, ProjectError, ProjectSettings};

fn setup() -> (Project, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "interview.mp4".into(),
            fingerprint: "fp-i".into(),
            duration: Flicks::ONE_SECOND * 30,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    (p, m)
}

#[test]
fn media_gets_a_rating_tags_and_a_note() {
    let (mut p, m) = setup();
    assert_eq!(p.view().meta(&m), MediaMeta::default());
    assert!(p.view().media_meta.is_empty());
    p.set_media_meta(
        &m,
        &MediaMeta {
            rating: 4,
            tags: vec![
                " Interview ".into(),
                "b-roll".into(),
                "interview".into(),
                "".into(),
            ],
            note: "  Good take at 0:12 ".into(),
        },
    )
    .unwrap();
    let meta = p.view().meta(&m);
    assert_eq!(meta.rating, 4);
    assert_eq!(meta.tags, vec!["Interview", "b-roll"]);
    assert_eq!(meta.note, "Good take at 0:12");
    // Survives save and load.
    let back = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(back.view().meta(&m), meta);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Media info"));
    assert_eq!(p.view().meta(&m), MediaMeta::default());
}

#[test]
fn bad_media_info_is_refused() {
    let (mut p, m) = setup();
    let bad = |rating: u8, tags: Vec<&str>, note: &str| MediaMeta {
        rating,
        tags: tags.into_iter().map(String::from).collect(),
        note: note.into(),
    };
    for meta in [
        bad(6, vec![], ""),
        bad(0, vec!["a,b"], ""),
        bad(0, vec!["x".repeat(41).as_str()], ""),
        bad(0, (0..21).map(|_| "t").collect::<Vec<_>>(), ""),
        bad(0, vec![], &"n".repeat(2001)),
    ] {
        let meta = if meta.tags.len() == 21 {
            MediaMeta {
                tags: (0..21).map(|i| format!("t{i}")).collect(),
                ..meta
            }
        } else {
            meta
        };
        assert_eq!(
            p.set_media_meta(&m, &meta),
            Err(ProjectError::InvalidMediaMeta)
        );
    }
    assert_eq!(
        p.set_media_meta("nope", &MediaMeta::default()),
        Err(ProjectError::UnknownMedia("nope".into()))
    );
}

#[test]
fn smart_bins_are_saved_searches() {
    let (mut p, _) = setup();
    let b = p
        .add_bin(" Best interviews ", "tag:interview rating>=4")
        .unwrap();
    let a = p.add_bin("All sound", "kind:audio").unwrap();
    let v = p.view();
    assert_eq!(
        v.bins.iter().map(|b| b.name.as_str()).collect::<Vec<_>>(),
        ["All sound", "Best interviews"]
    );
    assert_eq!(v.bins[1].query, "tag:interview rating>=4");
    p.set_bin(&b, "Selects", "rating>=5").unwrap();
    assert_eq!(p.view().bins[1].name, "Selects");
    p.delete_bin(&a).unwrap();
    assert_eq!(p.view().bins.len(), 1);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Delete smart bin"));
    assert_eq!(p.view().bins.len(), 2);
    assert_eq!(p.add_bin("", "x"), Err(ProjectError::InvalidBin));
    assert_eq!(p.add_bin("x", "  "), Err(ProjectError::InvalidBin));
    assert_eq!(
        p.add_bin(&"n".repeat(61), "x"),
        Err(ProjectError::InvalidBin)
    );
    assert_eq!(
        p.set_bin("b-none", "x", "y"),
        Err(ProjectError::UnknownBin("b-none".into()))
    );
    assert_eq!(
        p.delete_bin("b-none"),
        Err(ProjectError::UnknownBin("b-none".into()))
    );
}
