use fw_project::{Flicks, ImportClip, ImportTrack, MediaInfo, Project, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

#[test]
fn a_multicam_cut_adds_a_silent_program_track_as_one_named_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let cam = |p: &mut Project, n: &str| {
        p.add_media(&MediaInfo {
            name: n.into(),
            fingerprint: format!("fp-{n}"),
            duration: secs(20),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap()
    };
    let a = cam(&mut p, "a.mp4");
    let b = cam(&mut p, "b.mp4");
    let clip = |media: &str, start: i64, source_in: i64, duration: i64| ImportClip {
        media: media.into(),
        start: secs(start),
        source_in: secs(source_in),
        duration: secs(duration),
        speed: 1000,
        reversed: false,
        dissolve: Flicks::ZERO,
        silent: true,
    };
    let before = p.view().tracks.len();
    let ids = p
        .add_tracks(
            &[ImportTrack {
                kind: TrackKind::Video,
                name: "Multicam".into(),
                clips: vec![clip(&a, 0, 0, 3), clip(&b, 3, 5, 4)],
            }],
            &[],
            "Multicam cut",
        )
        .unwrap();
    let v = p.view();
    let t = v.track(&ids[0]).unwrap();
    assert_eq!(t.name, "Multicam");
    assert!(t.clips.iter().all(|c| c.silent));
    assert_eq!(t.clips[1].source_in, secs(5));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Multicam cut"));
    assert_eq!(p.view().tracks.len(), before);
}
