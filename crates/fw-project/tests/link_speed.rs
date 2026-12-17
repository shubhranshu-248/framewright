use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

/// V1: a [0,4) and b [4,8), each with its detached sound on A1.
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
        .insert_clip(&v1, &m, secs(0.0), secs(10.0), secs(4.0))
        .unwrap();
    let b = p
        .insert_clip(&v1, &m, secs(4.0), secs(30.0), secs(4.0))
        .unwrap();
    let sa = p.detach_audio(&a).unwrap();
    let sb = p.detach_audio(&b).unwrap();
    (p, [a, b, sa, sb])
}

fn at(p: &Project, id: &str) -> (f64, f64, f64, u32, bool) {
    let v = p.view();
    let (_, c) = v.clip(id).unwrap();
    (
        c.start.to_seconds_f64(),
        c.duration.to_seconds_f64(),
        c.source_in.to_seconds_f64(),
        c.speed,
        c.reversed,
    )
}

#[test]
fn speed_changes_the_linked_sound_too_and_later_pairs_move_together() {
    let (mut p, [a, b, sa, sb]) = setup();
    p.set_clip_speed(&a, 2000).unwrap();
    assert_eq!(at(&p, &a), (0.0, 2.0, 10.0, 2000, false));
    assert_eq!(at(&p, &sa), (0.0, 2.0, 10.0, 2000, false));
    assert_eq!(at(&p, &b).0, 2.0);
    assert_eq!(at(&p, &sb).0, 2.0);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Speed"));
    assert_eq!(at(&p, &sa).3, 1000);
}

#[test]
fn reversing_turns_the_linked_sound_round_too() {
    let (mut p, [a, _b, sa, _sb]) = setup();
    p.set_clip_reversed(&sa, true).unwrap();
    assert_eq!(at(&p, &a), at(&p, &sa));
    assert!(at(&p, &a).4);
    assert_eq!(at(&p, &a).2, 46.0);
}

#[test]
fn slipping_the_picture_slips_its_linked_sound() {
    let (mut p, [a, _b, sa, _sb]) = setup();
    p.slip_clip(&a, secs(1.0)).unwrap();
    assert_eq!(at(&p, &a).2, 11.0);
    assert_eq!(at(&p, &sa).2, 11.0);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Slip"));
    assert_eq!(at(&p, &sa).2, 10.0);
}

#[test]
fn speeding_up_pauses_speeds_the_linked_sound_too() {
    let (mut p, [a, b, _sa, sb]) = setup();
    let saved = p
        .speed_up_ranges(&a, &[(secs(1.0), secs(3.0))], 2000, "Speed up pauses")
        .unwrap();
    assert_eq!(saved, secs(1.0));
    let v = p.view();
    let row = |i: usize| {
        let mut cs: Vec<_> = v.tracks[i]
            .clips
            .iter()
            .map(|c| {
                (
                    c.start.to_seconds_f64(),
                    c.duration.to_seconds_f64(),
                    c.speed,
                    c.link.clone(),
                )
            })
            .collect();
        cs.sort_by(|x, y| x.0.total_cmp(&y.0));
        cs
    };
    let (v1, a1) = (row(0), row(1));
    assert_eq!(v1.len(), 4);
    for k in 0..4 {
        assert_eq!((v1[k].0, v1[k].1, v1[k].2), (a1[k].0, a1[k].1, a1[k].2));
        assert_eq!(v1[k].3, a1[k].3);
    }
    assert_eq!(v1[1], (1.0, 1.0, 2000, v1[1].3.clone()));
    assert_eq!(at(&p, &b).0, 3.0);
    assert_eq!(at(&p, &sb).0, 3.0);
}
