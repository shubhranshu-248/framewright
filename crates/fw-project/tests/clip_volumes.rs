use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

#[test]
fn several_volumes_change_in_one_step_or_not_at_all() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.wav".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 20,
            has_video: false,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Audio, "A1").unwrap();
    let s = Flicks::ONE_SECOND;
    let a = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, s * 5)
        .unwrap();
    let b = p.insert_clip(&t, &m, s * 5, s * 5, s * 5).unwrap();
    p.set_clip_volumes(&[(a.clone(), -450), (b.clone(), 300)], "Normalise loudness")
        .unwrap();
    let vol = |p: &Project, id: &str| p.view().clip(id).unwrap().1.volume_mb;
    assert_eq!((vol(&p, &a), vol(&p, &b)), (-450, 300));
    assert_eq!(
        p.set_clip_volumes(&[(a.clone(), 0), (b.clone(), 99_999)], "x"),
        Err(ProjectError::InvalidVolume(99_999))
    );
    assert_eq!(vol(&p, &a), -450);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Normalise loudness"));
    assert_eq!((vol(&p, &a), vol(&p, &b)), (0, 0));
}
