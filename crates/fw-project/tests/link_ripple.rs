use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind, TrimEdge};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

/// V1: a [0,5) and b [5,10), each with its detached sound on A1.
fn setup() -> (Project, [String; 4]) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "talk.mp4".into(),
            duration: secs(60.0),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    p.add_track(TrackKind::Audio, "A1").unwrap();
    let a = p
        .insert_clip(&v1, &m, secs(0.0), secs(0.0), secs(5.0))
        .unwrap();
    let b = p
        .insert_clip(&v1, &m, secs(5.0), secs(20.0), secs(5.0))
        .unwrap();
    let sa = p.detach_audio(&a).unwrap();
    let sb = p.detach_audio(&b).unwrap();
    (p, [a, b, sa, sb])
}

fn at(p: &Project, id: &str) -> (f64, f64, f64) {
    let v = p.view();
    let (_, c) = v.clip(id).unwrap();
    (
        c.start.to_seconds_f64(),
        c.duration.to_seconds_f64(),
        c.source_in.to_seconds_f64(),
    )
}

#[test]
fn ripple_trim_trims_the_linked_sound_and_keeps_later_pairs_in_sync() {
    let (mut p, [a, b, sa, sb]) = setup();
    p.ripple_trim(&a, TrimEdge::Tail, secs(-2.0)).unwrap();
    assert_eq!(at(&p, &a), (0.0, 3.0, 0.0));
    assert_eq!(at(&p, &sa), (0.0, 3.0, 0.0));
    assert_eq!(at(&p, &b), (3.0, 5.0, 20.0));
    assert_eq!(at(&p, &sb), (3.0, 5.0, 20.0));
    p.undo().unwrap();
    p.ripple_trim(&a, TrimEdge::Head, secs(1.0)).unwrap();
    assert_eq!(at(&p, &a), (0.0, 4.0, 1.0));
    assert_eq!(at(&p, &sa), (0.0, 4.0, 1.0));
    assert_eq!(at(&p, &sb), (4.0, 5.0, 20.0));
}

#[test]
fn ripple_delete_of_a_pair_closes_both_tracks() {
    let (mut p, [a, b, sa, sb]) = setup();
    p.ripple_delete_clips(&[a, sa]).unwrap();
    assert_eq!(at(&p, &b).0, 0.0);
    assert_eq!(at(&p, &sb).0, 0.0);
}

#[test]
fn linked_partners_follow_a_ripple_when_there_is_room() {
    let (mut p, [a, b, sa, sb]) = setup();
    p.delete_clip(&sa).unwrap();
    p.ripple_trim(&a, TrimEdge::Tail, secs(-2.0)).unwrap();
    assert_eq!(at(&p, &b).0, 3.0);
    assert_eq!(at(&p, &sb).0, 3.0);
    // With the picture's old sound still in the way, the partner stays put.
    let (mut q, [a, b, _sa, sb]) = setup();
    q.unlink_clips(std::slice::from_ref(&a)).unwrap();
    q.ripple_trim(&a, TrimEdge::Tail, secs(-2.0)).unwrap();
    assert_eq!(at(&q, &b).0, 3.0);
    assert_eq!(at(&q, &sb).0, 5.0);
}
