use fw_project::{Flicks, LevelKey, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn project() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let talk = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "fp-talk".into(),
            duration: secs(20.0),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let tone = p
        .add_media(&MediaInfo {
            name: "bleep.wav".into(),
            fingerprint: "fp-bleep".into(),
            duration: secs(2.0),
            has_video: false,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_clip(&v1, &talk, Flicks::ZERO, Flicks::ZERO, secs(10.0))
        .unwrap();
    (p, tone, c)
}

fn key(at: f64, value: i32) -> LevelKey {
    LevelKey {
        at: secs(at),
        value,
        ease: Default::default(),
    }
}

#[test]
fn bleeps_lay_tones_and_dip_the_speech_in_one_step() {
    let (mut p, tone, c) = project();
    let mutes = vec![(
        c.clone(),
        vec![key(0.99, 0), key(1.0, -6000), key(1.5, -6000), key(1.51, 0)],
    )];
    // 1.0-1.5 s, and 4.0-7.0 s which is longer than the 2 s tone.
    let ids = p
        .bleep(
            &tone,
            &[(secs(1.0), secs(1.5)), (secs(4.0), secs(7.0))],
            &mutes,
        )
        .unwrap();
    assert_eq!(ids.len(), 3);
    let view = p.view();
    let track = view.tracks.iter().find(|t| t.name == "Bleeps").unwrap();
    assert_eq!(track.kind, TrackKind::Audio);
    let spans: Vec<(Flicks, Flicks)> = track.clips.iter().map(|c| (c.start, c.duration)).collect();
    assert_eq!(
        spans,
        vec![
            (secs(1.0), secs(0.5)),
            (secs(4.0), secs(2.0)),
            (secs(6.0), secs(1.0))
        ]
    );
    let keys = view.clip(&c).unwrap().1.volume_keys.clone();
    assert_eq!(keys.len(), 4);
    assert_eq!(keys[1].value, -6000);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Bleep"));
    let view = p.view();
    assert!(view.tracks.iter().all(|t| t.name != "Bleeps"));
    assert!(view.clip(&c).unwrap().1.volume_keys.is_empty());
}

#[test]
fn bad_bleeps_change_nothing() {
    let (mut p, tone, c) = project();
    let before = p.view();
    assert_eq!(p.bleep(&tone, &[], &[]), Err(ProjectError::InvalidBleeps));
    assert_eq!(
        p.bleep(
            &tone,
            &[(secs(2.0), secs(3.0)), (secs(1.0), secs(1.5))],
            &[]
        ),
        Err(ProjectError::InvalidBleeps)
    );
    assert_eq!(
        p.bleep(&tone, &[(secs(1.0), secs(1.0))], &[]),
        Err(ProjectError::InvalidBleeps)
    );
    assert!(
        p.bleep(
            &tone,
            &[(secs(1.0), secs(2.0))],
            &[(c.clone(), vec![key(1.0, -9999)])]
        )
        .is_err()
    );
    assert!(p.bleep(&c, &[(secs(1.0), secs(2.0))], &[]).is_err());
    assert_eq!(p.view(), before);
}

#[test]
fn a_second_bleep_reuses_the_bleeps_track_when_it_is_free() {
    let (mut p, tone, _) = project();
    p.bleep(&tone, &[(secs(1.0), secs(1.5))], &[]).unwrap();
    p.bleep(&tone, &[(secs(3.0), secs(3.5))], &[]).unwrap();
    assert_eq!(
        p.view()
            .tracks
            .iter()
            .filter(|t| t.kind == TrackKind::Audio)
            .count(),
        1
    );
    // Busy under the new stretch: a new track.
    p.bleep(&tone, &[(secs(1.2), secs(1.4))], &[]).unwrap();
    let names: Vec<String> = p
        .view()
        .tracks
        .iter()
        .filter(|t| t.kind == TrackKind::Audio)
        .map(|t| t.name.clone())
        .collect();
    assert_eq!(names, vec!["Bleeps".to_string(), "A2".to_string()]);
}
