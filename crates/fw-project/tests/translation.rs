use fw_project::{Flicks, Project, ProjectSettings, TitleStyle};

fn ms(n: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() / 1000 * n)
}

#[test]
fn translated_captions_land_on_a_new_track_as_one_undo_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let cues = vec![
        (ms(1000), ms(2000), "नमस्ते".to_string(), vec![]),
        (ms(3500), ms(1500), "आप कैसे हैं?".to_string(), vec![]),
    ];
    let english = p
        .import_captions("Captions", &cues, &TitleStyle::default())
        .unwrap();
    assert_eq!(
        p.import_translation("X", &cues, &TitleStyle::default(), "t-none"),
        Err(fw_project::ProjectError::UnknownTrack("t-none".into()))
    );
    let track = p
        .import_translation("Captions (Hindi)", &cues, &TitleStyle::default(), &english)
        .unwrap();
    let view = p.view();
    let t = view.track(&track).unwrap();
    assert_eq!(t.name, "Captions (Hindi)");
    assert_eq!(t.clips.len(), 2);
    assert_eq!(t.clips[1].start, ms(3500));
    assert_eq!(t.clips[0].title.as_ref().unwrap().text, "नमस्ते");
    assert!(t.clips[0].title.as_ref().unwrap().words.is_empty());
    assert!(view.track(&english).unwrap().flags.hidden);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Translate captions"));
    assert!(p.view().track(&track).is_none());
    assert!(!p.view().track(&english).unwrap().flags.hidden);
}
