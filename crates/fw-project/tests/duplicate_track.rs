use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackFlags, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn media(p: &mut Project, name: &str, video: bool) -> String {
    p.add_media(&MediaInfo {
        name: name.into(),
        fingerprint: name.into(),
        duration: secs(60.0),
        has_video: video,
        has_audio: true,
        still: false,
    })
    .unwrap()
}

#[test]
fn copies_the_track_and_its_clips_next_to_it() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = media(&mut p, "talk.mp4", true);
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let v2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let a = p
        .insert_clip(&v1, &m, Flicks::ZERO, secs(2.0), secs(5.0))
        .unwrap();
    p.insert_clip(&v1, &m, secs(8.0), Flicks::ZERO, secs(3.0))
        .unwrap();
    p.set_clip_name(std::slice::from_ref(&a), "Take 1").unwrap();
    p.set_track_flags(
        &v1,
        TrackFlags {
            muted: true,
            solo: false,
            hidden: false,
            locked: false,
        },
    )
    .unwrap();

    let copy = p.duplicate_track(&v1).unwrap();
    let view = p.view();
    let ids: Vec<&str> = view.tracks.iter().map(|t| t.id.as_str()).collect();
    assert_eq!(ids, vec![v1.as_str(), copy.as_str(), v2.as_str()]);
    let t = view.track(&copy).unwrap();
    assert_eq!(t.name, "V1 copy");
    assert_eq!(t.kind, TrackKind::Video);
    assert!(t.flags.muted);
    let got: Vec<(Flicks, Flicks, Flicks, &str)> = t
        .clips
        .iter()
        .map(|c| (c.start, c.source_in, c.duration, c.name.as_str()))
        .collect();
    assert_eq!(
        got,
        vec![
            (Flicks::ZERO, secs(2.0), secs(5.0), "Take 1"),
            (secs(8.0), Flicks::ZERO, secs(3.0), ""),
        ]
    );
    // The original is untouched and the copies are new clips.
    assert_eq!(view.track(&v1).unwrap().clips.len(), 2);
    assert!(t.clips.iter().all(|c| c.id != a));

    // One undo step takes the copy away.
    p.undo().unwrap();
    assert_eq!(p.view().tracks.len(), 2);
}

#[test]
fn audio_copies_go_under_and_unknown_tracks_are_refused() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = media(&mut p, "music.wav", false);
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    p.insert_clip(&a1, &m, Flicks::ZERO, Flicks::ZERO, secs(4.0))
        .unwrap();
    let copy = p.duplicate_track(&a1).unwrap();
    let view = p.view();
    assert_eq!(view.tracks[1].id, copy);
    assert_eq!(view.tracks[1].clips.len(), 1);
    assert!(p.duplicate_track("nope").is_err());
}
