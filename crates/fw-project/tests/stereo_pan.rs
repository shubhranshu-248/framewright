use fw_project::{
    Flicks, MediaInfo, PAN_MAX, PAN_MIN, Project, ProjectError, ProjectSettings, TrackKind,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn setup() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.wav".into(),
            fingerprint: "fp-talk".into(),
            duration: secs(20),
            has_video: false,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Audio, "A1").unwrap();
    (p, m, t)
}

#[test]
fn tracks_pan_and_undo() {
    let (mut p, _, t) = setup();
    assert_eq!(p.view().tracks[0].pan, 0);
    p.set_track_pan(&t, PAN_MIN).unwrap();
    assert_eq!(p.view().tracks[0].pan, -100);
    assert_eq!(p.set_track_pan(&t, 101), Err(ProjectError::InvalidPan(101)));
    assert!(p.set_track_pan("nope", 0).is_err());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Track pan"));
    assert_eq!(p.view().tracks[0].pan, 0);
}

#[test]
fn clips_pan_together_and_keep_it_through_copies() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let b = p.insert_clip(&t, &m, secs(4), secs(4), secs(4)).unwrap();
    p.set_clip_pan(&[a.clone(), b.clone()], 40).unwrap();
    let v = p.view();
    assert!(v.tracks[0].clips.iter().all(|c| c.pan == 40));
    assert_eq!(
        p.set_clip_pan(std::slice::from_ref(&a), PAN_MAX + 1),
        Err(ProjectError::InvalidPan(101))
    );
    // Split and paste keep the pan.
    p.split_clip(&a, secs(2)).unwrap();
    let ids = p.paste_clips(&[(b.clone(), t.clone(), secs(10))]).unwrap();
    let v = p.view();
    assert_eq!(v.tracks[0].clips.len(), 4);
    assert!(v.tracks[0].clips.iter().all(|c| c.pan == 40));
    assert_eq!(v.clip(&ids[0]).unwrap().1.pan, 40);
    // Saved and loaded.
    let q = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(q.view().clip(&b).unwrap().1.pan, 40);
}
