use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

#[test]
fn clips_mute_and_unmute_in_one_step_and_stay_muted_through_a_split() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "take.mp4".into(),
            fingerprint: "fp-take".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_clip(&v1, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 4)
        .unwrap();
    let muted = |p: &Project, id: &str| p.view().clip(id).unwrap().1.muted;
    assert!(!muted(&p, &a));
    assert_eq!(
        p.set_clips_muted(std::slice::from_ref(&a), true).unwrap(),
        1
    );
    assert_eq!(
        p.set_clips_muted(std::slice::from_ref(&a), true).unwrap(),
        0
    );
    assert!(muted(&p, &a));
    let b = p.split_clip(&a, Flicks::ONE_SECOND * 2).unwrap();
    assert!(muted(&p, &b));
    p.undo().unwrap();
    assert_eq!(p.undo().unwrap().as_deref(), Some("Mute clips"));
    assert!(!muted(&p, &a));
    p.redo().unwrap();
    assert_eq!(
        p.set_clips_muted(std::slice::from_ref(&a), false).unwrap(),
        1
    );
    assert!(!muted(&p, &a));
}
