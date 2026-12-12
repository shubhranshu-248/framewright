use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

/// Two 4 s clips of a 20 s file with sound, cut together at 4 s; the right
/// one starts 6 s into the file.
fn two_clips() -> (Project, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "interview.mp4".into(),
            fingerprint: "fp-interview".into(),
            duration: secs(20),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.insert_clip(&t, &m, secs(0), secs(2), secs(4)).unwrap();
    let b = p.insert_clip(&t, &m, secs(4), secs(6), secs(4)).unwrap();
    (p, t, a, b)
}

#[test]
fn an_l_cut_runs_the_left_sound_on() {
    let (mut p, _t, a, b) = two_clips();
    let (la, ra) = p.split_edit(&a, &b, secs(1)).unwrap();
    let v = p.view();
    let (lt, l) = v.clip(&la).unwrap();
    let (rt, r) = v.clip(&ra).unwrap();
    assert_eq!(lt.id, rt.id);
    assert_eq!(lt.kind, TrackKind::Audio);
    assert_eq!(
        (l.start, l.source_in, l.duration),
        (secs(0), secs(2), secs(5))
    );
    assert_eq!(
        (r.start, r.source_in, r.duration),
        (secs(5), secs(7), secs(3))
    );
    assert!(v.clip(&a).unwrap().1.silent);
    assert!(v.clip(&b).unwrap().1.silent);
    assert_eq!(p.undo().unwrap().as_deref(), Some("L cut"));
    let v = p.view();
    assert!(!v.clip(&a).unwrap().1.silent);
    assert!(v.clip(&la).is_none());
}

#[test]
fn a_j_cut_starts_the_right_sound_early() {
    let (mut p, _t, a, b) = two_clips();
    let half = Flicks::ONE_SECOND / 2;
    let (la, ra) = p.split_edit(&a, &b, Flicks::ZERO - half * 3).unwrap();
    let v = p.view();
    let l = v.clip(&la).unwrap().1;
    let r = v.clip(&ra).unwrap().1;
    assert_eq!(l.duration, secs(4) - half * 3);
    assert_eq!(r.start, secs(4) - half * 3);
    assert_eq!(r.source_in, secs(6) - half * 3);
    assert_eq!(r.duration, secs(4) + half * 3);
    assert_eq!(p.undo().unwrap().as_deref(), Some("J cut"));
}

#[test]
fn split_edits_need_media_and_neighbours() {
    let (mut p, t, a, b) = two_clips();
    // Not neighbours the other way round.
    assert_eq!(
        p.split_edit(&b, &a, secs(1)),
        Err(ProjectError::CannotSplitEdit)
    );
    // The left clip's media ends at 20 s: 14 s of handle, so 15 s is too far.
    assert_eq!(
        p.split_edit(&a, &b, secs(3) * 5),
        Err(ProjectError::CannotSplitEdit)
    );
    // The right clip's sound would vanish.
    assert_eq!(
        p.split_edit(&a, &b, secs(4)),
        Err(ProjectError::CannotSplitEdit)
    );
    // The right clip starts 6 s into its file: a 7 s J cut has no media.
    assert_eq!(
        p.split_edit(&a, &b, Flicks::ZERO - secs(7)),
        Err(ProjectError::CannotSplitEdit)
    );
    assert_eq!(
        p.split_edit(&a, &b, Flicks::ZERO),
        Err(ProjectError::CannotSplitEdit)
    );
    p.set_clip_speed(&b, 2000).unwrap();
    assert_eq!(
        p.split_edit(&a, &b, secs(1)),
        Err(ProjectError::CannotSplitEdit)
    );
    let _ = t;
}

#[test]
fn the_sound_goes_on_a_track_free_across_both_clips() {
    let (mut p, _t, a, b) = two_clips();
    let m = p.view().clip(&a).unwrap().1.media.clone();
    let busy = p.add_track(TrackKind::Audio, "A1").unwrap();
    // Something already sits on A1 under the right clip.
    p.insert_clip(&busy, &m, secs(6), secs(0), secs(1)).unwrap();
    let (la, ra) = p.split_edit(&a, &b, secs(1)).unwrap();
    let v = p.view();
    let lt = v.clip(&la).unwrap().0.id.clone();
    assert_ne!(lt, busy);
    assert_eq!(v.clip(&ra).unwrap().0.id, lt);
}
