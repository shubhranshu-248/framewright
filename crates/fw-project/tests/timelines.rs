use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(n: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() * n)
}

fn project() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let cam = p
        .add_media(&MediaInfo {
            name: "cam.mp4".into(),
            fingerprint: "fp-cam".into(),
            duration: secs(60),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    (p, v1, cam)
}

#[test]
fn a_new_timeline_has_its_own_tracks_and_grows_with_its_clips() {
    let (mut p, _v1, cam) = project();
    let s = p.new_sequence("Vertical cut").unwrap();
    let view = p.view();
    let seq = view.sequence(&s).unwrap();
    assert!(seq.timeline);
    assert_eq!(seq.name, "Vertical cut");
    let kinds: Vec<_> = seq
        .tracks
        .iter()
        .map(|t| (t.kind, t.name.as_str()))
        .collect();
    assert_eq!(kinds, [(TrackKind::Video, "V1"), (TrackKind::Audio, "A1")]);
    // The main timeline is untouched.
    assert_eq!(view.tracks.len(), 1);
    let sv1 = seq.tracks[0].id.clone();
    p.insert_clip(&sv1, &cam, secs(0), secs(5), secs(8))
        .unwrap();
    let view = p.view();
    let m = view.media(&view.sequence(&s).unwrap().media).unwrap();
    assert_eq!(m.duration, secs(8));
    // One undo takes the clip away, a second the timeline.
    p.undo().unwrap();
    p.undo().unwrap();
    assert!(p.view().sequence(&s).is_none());
}

#[test]
fn a_timeline_can_play_inside_another_but_never_inside_itself() {
    let (mut p, v1, cam) = project();
    let a = p.new_sequence("A").unwrap();
    let b = p.new_sequence("B").unwrap();
    let view = p.view();
    let (a_v1, a_media) = {
        let s = view.sequence(&a).unwrap();
        (s.tracks[0].id.clone(), s.media.clone())
    };
    let (b_v1, b_media) = {
        let s = view.sequence(&b).unwrap();
        (s.tracks[0].id.clone(), s.media.clone())
    };
    p.insert_clip(&a_v1, &cam, secs(0), secs(0), secs(4))
        .unwrap();
    p.insert_clip(&b_v1, &cam, secs(0), secs(0), secs(4))
        .unwrap();
    // B inside A is fine, and A on the main timeline too.
    p.insert_clip(&a_v1, &b_media, secs(4), secs(0), secs(4))
        .unwrap();
    p.insert_clip(&v1, &a_media, secs(0), secs(0), secs(8))
        .unwrap();
    // A inside itself, or inside B (which A plays), is not.
    assert!(matches!(
        p.insert_clip(&a_v1, &a_media, secs(10), secs(0), secs(2)),
        Err(ProjectError::NestsItself)
    ));
    assert!(matches!(
        p.insert_clip(&b_v1, &a_media, secs(10), secs(0), secs(2)),
        Err(ProjectError::NestsItself)
    ));
    // Pasting a copy of the A clip into B is refused the same way.
    let on_main = p.view().tracks[0].clips[0].id.clone();
    assert!(matches!(
        p.paste_clips(&[(on_main, b_v1.clone(), secs(10))]),
        Err(ProjectError::NestsItself)
    ));
}

#[test]
fn deleting_a_timeline_removes_its_clips_and_every_copy_placed_elsewhere() {
    let (mut p, v1, cam) = project();
    let s = p.new_sequence("Teaser").unwrap();
    let view = p.view();
    let seq = view.sequence(&s).unwrap();
    let (sv1, media) = (seq.tracks[0].id.clone(), seq.media.clone());
    p.insert_clip(&sv1, &cam, secs(0), secs(0), secs(3))
        .unwrap();
    p.insert_clip(&v1, &media, secs(0), secs(0), secs(3))
        .unwrap();
    p.insert_clip(&v1, &cam, secs(5), secs(0), secs(3)).unwrap();
    p.delete_sequence(&s).unwrap();
    let view = p.view();
    assert!(view.sequence(&s).is_none());
    assert!(view.media(&media).is_none());
    assert_eq!(view.tracks[0].clips.len(), 1);
    assert!(view.track(&sv1).is_none());
    assert!(matches!(
        p.delete_sequence(&s),
        Err(ProjectError::UnknownSequence(_))
    ));
    p.undo().unwrap();
    assert_eq!(p.view().tracks[0].clips.len(), 2);
    assert!(p.view().sequence(&s).is_some());
}
