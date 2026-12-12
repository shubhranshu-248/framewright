use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackFx, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn setup() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "fp-talk".into(),
            duration: secs(20),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    (p, m, t)
}

fn voice() -> TrackFx {
    TrackFx {
        eq_low: -600,
        eq_mid: 200,
        eq_high: 300,
        compressor: true,
        clean: true,
        de_ess: true,
        reverb: false,
        limiter: true,
    }
}

#[test]
fn clips_get_their_own_sound_processing() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let b = p.insert_clip(&t, &m, secs(4), secs(4), secs(4)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.sound_fx, TrackFx::default());
    p.set_clip_sound_fx(&[a.clone(), b.clone()], &voice())
        .unwrap();
    let v = p.view();
    assert_eq!(v.clip(&a).unwrap().1.sound_fx, voice());
    assert_eq!(v.clip(&b).unwrap().1.sound_fx, voice());
    // The track's own processing is untouched.
    assert_eq!(v.tracks[0].fx, TrackFx::default());
    let bad = TrackFx {
        eq_high: 9000,
        ..voice()
    };
    assert_eq!(
        p.set_clip_sound_fx(std::slice::from_ref(&a), &bad),
        Err(ProjectError::InvalidEq)
    );
    assert_eq!(p.undo().unwrap().as_deref(), Some("Clip sound"));
    assert_eq!(p.view().clip(&b).unwrap().1.sound_fx, TrackFx::default());
}

#[test]
fn clip_sound_follows_splits_pastes_and_saving_and_clears() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(6)).unwrap();
    p.set_clip_sound_fx(std::slice::from_ref(&a), &voice())
        .unwrap();
    let right = p.split_clip(&a, secs(3)).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.sound_fx, voice());
    let ids = p.paste_clips(&[(a.clone(), t.clone(), secs(10))]).unwrap();
    assert_eq!(p.view().clip(&ids[0]).unwrap().1.sound_fx, voice());
    let q = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(q.view().clip(&right).unwrap().1.sound_fx, voice());
    p.set_clip_sound_fx(std::slice::from_ref(&a), &TrackFx::default())
        .unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.sound_fx, TrackFx::default());
}
