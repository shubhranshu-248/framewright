use fw_project::{
    Flicks, ImportClip, ImportTrack, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn media(p: &mut Project, name: &str, video: bool, audio: bool, still: bool) -> String {
    p.add_media(&MediaInfo {
        name: name.into(),
        fingerprint: format!("fp-{name}"),
        duration: secs(10),
        has_video: video,
        has_audio: audio,
        still,
    })
    .unwrap()
}

fn clip(media: &str, start: i64, source_in: i64, duration: i64) -> ImportClip {
    ImportClip {
        media: media.into(),
        start: secs(start),
        source_in: secs(source_in),
        duration: secs(duration),
        speed: 1000,
        reversed: false,
        dissolve: Flicks::ZERO,
        silent: false,
    }
}

#[test]
fn a_timeline_comes_in_as_new_tracks_in_one_undo_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let a = media(&mut p, "a.mp4", true, true, false);
    let pic = media(&mut p, "logo.png", true, false, true);
    let w = media(&mut p, "music.wav", false, true, false);
    let before = p.view();
    let mut fast = clip(&a, 4, 2, 2);
    fast.speed = 2000;
    fast.dissolve = secs(1) / 2;
    let mut back = clip(&a, 8, 1, 3);
    back.reversed = true;
    let tracks = vec![
        ImportTrack {
            kind: TrackKind::Video,
            name: "V1".into(),
            clips: vec![clip(&a, 0, 5, 4), fast, back, clip(&pic, 12, 3, 5)],
        },
        ImportTrack {
            kind: TrackKind::Audio,
            name: "A1".into(),
            clips: vec![clip(&w, 1, 0, 9)],
        },
    ];
    let ids = p
        .import_timeline(&tracks, &[(secs(2), "Intro".into())])
        .unwrap();
    let v = p.view();
    assert_eq!(v.tracks.len(), 2);
    let v1 = v.track(&ids[0]).unwrap();
    assert_eq!(v1.kind, TrackKind::Video);
    assert_eq!(v1.clips.len(), 4);
    let c = |i: usize| &v1.clips[i];
    assert_eq!(
        (c(0).start, c(0).source_in, c(0).duration),
        (secs(0), secs(5), secs(4))
    );
    assert_eq!(c(1).speed, 2000);
    assert_eq!(c(1).dissolve, secs(1) / 2);
    assert!(c(2).reversed);
    assert!(c(3).freeze);
    assert_eq!(c(3).source_in, Flicks::ZERO);
    assert_eq!(v.track(&ids[1]).unwrap().clips[0].duration, secs(9));
    assert_eq!(v.markers.len(), 1);
    assert_eq!(v.markers[0].name, "Intro");
    assert_eq!(p.undo().unwrap().as_deref(), Some("Import timeline"));
    assert_eq!(p.view(), before);
}

#[test]
fn a_bad_timeline_changes_nothing() {
    let mut p = Project::new(&ProjectSettings::default());
    let a = media(&mut p, "a.mp4", true, true, false);
    let w = media(&mut p, "music.wav", false, true, false);
    let before = p.view();
    let one = |kind, clips| {
        vec![ImportTrack {
            kind,
            name: "T".into(),
            clips,
        }]
    };
    assert_eq!(
        p.import_timeline(&one(TrackKind::Video, vec![]), &[]),
        Err(ProjectError::NothingToImport)
    );
    assert_eq!(
        p.import_timeline(&one(TrackKind::Video, vec![clip(&w, 0, 0, 2)]), &[]),
        Err(ProjectError::WrongTrackKind("audio-only", "video"))
    );
    assert_eq!(
        p.import_timeline(&one(TrackKind::Video, vec![clip("zz", 0, 0, 2)]), &[]),
        Err(ProjectError::UnknownMedia("zz".into()))
    );
    // 2x speed over 6 s needs 12 s of a 10 s file.
    let mut fast = clip(&a, 0, 0, 6);
    fast.speed = 2000;
    assert_eq!(
        p.import_timeline(&one(TrackKind::Video, vec![fast]), &[]),
        Err(ProjectError::OutsideSource)
    );
    assert_eq!(
        p.import_timeline(
            &one(TrackKind::Video, vec![clip(&a, 0, 0, 4), clip(&a, 3, 0, 2)]),
            &[]
        ),
        Err(ProjectError::Overlap(a.clone()))
    );
    let mut d = clip(&a, 0, 0, 2);
    d.dissolve = secs(3);
    assert_eq!(
        p.import_timeline(&one(TrackKind::Video, vec![d]), &[]),
        Err(ProjectError::InvalidDissolve)
    );
    assert_eq!(
        p.import_timeline(
            &one(TrackKind::Video, vec![clip(&a, 0, 0, 2)]),
            &[(secs(-1), "x".into())]
        ),
        Err(ProjectError::NegativeStart)
    );
    assert_eq!(p.view(), before);
}
