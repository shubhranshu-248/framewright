use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn add(p: &mut Project, name: &str) -> String {
    p.add_media(&MediaInfo {
        name: name.into(),
        fingerprint: format!("fp-{name}"),
        duration: Flicks::from_seconds_f64(4.0),
        has_video: true,
        has_audio: false,
        still: false,
    })
    .unwrap()
}

#[test]
fn removes_unused_media_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let a = add(&mut p, "a.mp4");
    let b = add(&mut p, "b.mp4");
    let c = add(&mut p, "c.mp4");
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    p.insert_clip(
        &v1,
        &a,
        Flicks::ZERO,
        Flicks::ZERO,
        Flicks::from_seconds_f64(2.0),
    )
    .unwrap();

    assert_eq!(
        p.remove_media_many(&[b.clone(), a.clone()]),
        Err(ProjectError::MediaInUse("a.mp4".into()))
    );
    assert_eq!(p.view().media.len(), 3);
    assert!(matches!(
        p.remove_media_many(&["nope".into()]),
        Err(ProjectError::UnknownMedia(_))
    ));

    assert_eq!(p.remove_media_many(&[b, c]).unwrap(), 2);
    assert_eq!(
        p.view()
            .media
            .iter()
            .map(|m| m.1.name.as_str())
            .collect::<Vec<_>>(),
        ["a.mp4"]
    );
    assert_eq!(p.undo().unwrap().as_deref(), Some("Remove unused media"));
    assert_eq!(p.view().media.len(), 3);
    assert_eq!(p.remove_media_many(&[]).unwrap(), 0);
}
