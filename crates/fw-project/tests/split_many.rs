use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn setup() -> (Project, String, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "talk.mp4".into(),
            duration: secs(60.0),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    let a = p
        .insert_clip(&v1, &m, secs(0.0), secs(0.0), secs(10.0))
        .unwrap();
    let b = p
        .insert_clip(&a1, &m, secs(2.0), secs(0.0), secs(10.0))
        .unwrap();
    (p, v1, a1, a, b)
}

fn count(p: &Project) -> usize {
    p.view().tracks.iter().map(|t| t.clips.len()).sum()
}

#[test]
fn splits_clips_on_several_tracks_as_one_undo_step() {
    let (mut p, _, _, a, b) = setup();
    let ids = p
        .split_clips(&[a.clone(), b.clone(), a.clone()], secs(5.0))
        .unwrap();
    assert_eq!(ids.len(), 2);
    assert_eq!(count(&p), 4);
    let (_, right) = p
        .view()
        .clip(&ids[1])
        .map(|(t, c)| (t.id.clone(), c.clone()))
        .unwrap();
    assert_eq!(right.start, secs(5.0));
    assert_eq!(right.source_in, secs(3.0));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Split clips"));
    assert_eq!(count(&p), 2);
}

#[test]
fn changes_nothing_when_any_clip_cannot_split() {
    let (mut p, _, _, a, b) = setup();
    assert!(matches!(
        p.split_clips(&[a.clone(), b.clone()], secs(1.0)),
        Err(ProjectError::SplitOutside)
    ));
    assert!(matches!(
        p.split_clips(&[a, "nope".into()], secs(5.0)),
        Err(ProjectError::UnknownClip(_))
    ));
    assert!(matches!(
        p.split_clips(&[], secs(5.0)),
        Err(ProjectError::SplitOutside)
    ));
    assert_eq!(count(&p), 2);
}
