use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

#[test]
fn cleaned_speech_replaces_detached_sound_in_one_undo_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let cam = p
        .add_media(&MediaInfo {
            name: "cam.mp4".into(),
            fingerprint: "fp-cam".into(),
            duration: secs(20),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let clean = p
        .add_media(&MediaInfo {
            name: "cam (enhanced).flac".into(),
            fingerprint: "fp-clean".into(),
            duration: secs(20),
            has_video: false,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let clip = p.insert_clip(&v1, &cam, secs(1), secs(3), secs(5)).unwrap();
    let steps = p.history().len();
    let sound = p
        .detach_and_replace_media(&clip, &clean, "Enhance speech")
        .unwrap();
    assert_eq!(p.history().len(), steps + 1);
    let v = p.view();
    let (t, s) = v.clip(&sound).unwrap();
    assert_eq!(t.kind, TrackKind::Audio);
    assert_eq!(
        (s.media.as_str(), s.start, s.source_in),
        (clean.as_str(), secs(1), secs(3))
    );
    assert!(v.clip(&clip).unwrap().1.silent);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Enhance speech"));
    let v = p.view();
    assert!(v.clip(&sound).is_none());
    assert!(!v.clip(&clip).unwrap().1.silent);
}
