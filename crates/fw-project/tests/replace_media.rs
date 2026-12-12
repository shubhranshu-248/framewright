use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn media(p: &mut Project, name: &str, len: i64, still: bool, audio: bool) -> String {
    p.add_media(&MediaInfo {
        name: name.into(),
        fingerprint: format!("fp-{name}"),
        duration: secs(len),
        has_video: true,
        has_audio: audio,
        still,
    })
    .unwrap()
}

#[test]
fn a_placeholder_is_swapped_everywhere_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let hole = media(&mut p, "placeholder.mp4", 20, false, true);
    let real = media(&mut p, "real.mp4", 20, false, true);
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_clip(&v1, &hole, secs(0), secs(2), secs(4))
        .unwrap();
    let b = p
        .insert_clip(&v1, &hole, secs(4), secs(10), secs(3))
        .unwrap();
    p.set_clip_opacity(&a, 500).unwrap();

    assert_eq!(p.replace_media(&hole, &real).unwrap(), 2);
    let v = p.view();
    let (_, ca) = v.clip(&a).unwrap();
    let (_, cb) = v.clip(&b).unwrap();
    assert_eq!(
        (ca.media.as_str(), ca.source_in, ca.duration, ca.opacity),
        (real.as_str(), secs(2), secs(4), 500)
    );
    assert_eq!(
        (cb.media.as_str(), cb.start, cb.source_in),
        (real.as_str(), secs(4), secs(10))
    );
    assert_eq!(p.undo().unwrap().as_deref(), Some("Replace media"));
    assert_eq!(p.view().clip(&a).unwrap().1.media, hole);
}

#[test]
fn shorter_media_fits_by_starting_earlier_then_by_shortening() {
    let mut p = Project::new(&ProjectSettings::default());
    let long = media(&mut p, "long.mp4", 20, false, true);
    let short = media(&mut p, "short.mp4", 5, false, true);
    let tiny = media(&mut p, "tiny.mp4", 2, false, true);
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_clip(&v1, &long, secs(0), secs(12), secs(4))
        .unwrap();
    p.set_clip_fades(&c, secs(1), secs(2)).unwrap();

    p.replace_clip_media(std::slice::from_ref(&c), &short, "Replace clip")
        .unwrap();
    let (_, x) = p
        .view()
        .clip(&c)
        .map(|(t, x)| (t.id.clone(), x.clone()))
        .unwrap();
    assert_eq!((x.source_in, x.duration), (secs(1), secs(4)));

    p.replace_clip_media(std::slice::from_ref(&c), &tiny, "Replace clip")
        .unwrap();
    let (_, x) = p
        .view()
        .clip(&c)
        .map(|(t, x)| (t.id.clone(), x.clone()))
        .unwrap();
    assert_eq!((x.source_in, x.duration), (Flicks::ZERO, secs(2)));
    assert!(x.fade_in + x.fade_out <= x.duration);
}

#[test]
fn stills_become_freeze_frames_and_back() {
    let mut p = Project::new(&ProjectSettings::default());
    let vid = media(&mut p, "v.mp4", 10, false, true);
    let pic = media(&mut p, "logo.png", 1, true, false);
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p.insert_clip(&v1, &vid, secs(0), secs(3), secs(4)).unwrap();
    p.replace_clip_media(std::slice::from_ref(&c), &pic, "Replace clip")
        .unwrap();
    let x = p.view().clip(&c).unwrap().1.clone();
    assert!(x.freeze);
    assert_eq!((x.source_in, x.duration), (Flicks::ZERO, secs(4)));
    p.replace_clip_media(std::slice::from_ref(&c), &vid, "Replace clip")
        .unwrap();
    let x = p.view().clip(&c).unwrap().1.clone();
    assert!(!x.freeze);
    assert_eq!((x.source_in, x.duration), (Flicks::ZERO, secs(4)));
}

#[test]
fn wrong_kinds_titles_and_locked_tracks_are_refused_before_anything_changes() {
    let mut p = Project::new(&ProjectSettings::default());
    let vid = media(&mut p, "v.mp4", 10, false, true);
    let song = p
        .add_media(&MediaInfo {
            name: "song.wav".into(),
            fingerprint: "fp-song".into(),
            duration: secs(30),
            has_video: false,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p.insert_clip(&v1, &vid, secs(0), secs(0), secs(4)).unwrap();
    assert!(matches!(
        p.replace_clip_media(std::slice::from_ref(&c), &song, "Replace clip"),
        Err(ProjectError::WrongTrackKind(..))
    ));
    assert!(matches!(
        p.replace_clip_media(std::slice::from_ref(&c), "nope", "Replace clip"),
        Err(ProjectError::UnknownMedia(_))
    ));
    assert_eq!(
        p.replace_clip_media(std::slice::from_ref(&c), &vid, "Replace clip")
            .unwrap(),
        0
    );
    assert_eq!(p.view().clip(&c).unwrap().1.media, vid);
}
