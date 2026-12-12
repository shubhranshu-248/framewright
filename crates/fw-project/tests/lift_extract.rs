use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackFlags, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

/// V1: a [0,10) b [10,20); A1: s [0,20); V2 (locked): l [0,20).
fn setup() -> (Project, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "shot.mp4".into(),
            fingerprint: "fp".into(),
            duration: secs(60),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    let v2 = p.add_track(TrackKind::Video, "V2").unwrap();
    p.insert_clip(&v1, &m, secs(0), secs(0), secs(10)).unwrap();
    p.insert_clip(&v1, &m, secs(10), secs(10), secs(10))
        .unwrap();
    p.insert_clip(&a1, &m, secs(0), secs(0), secs(20)).unwrap();
    p.insert_clip(&v2, &m, secs(0), secs(0), secs(20)).unwrap();
    p.set_track_flags(
        &v2,
        TrackFlags {
            locked: true,
            ..TrackFlags::default()
        },
    )
    .unwrap();
    (p, v1, a1, v2)
}

fn layout(p: &Project, track: &str) -> Vec<(i64, i64, i64)> {
    let s = Flicks::ONE_SECOND.raw();
    p.view()
        .track(track)
        .unwrap()
        .clips
        .iter()
        .map(|c| (c.start.raw() / s, c.end().raw() / s, c.source_in.raw() / s))
        .collect()
}

#[test]
fn lift_leaves_a_gap_on_every_unlocked_track() {
    let (mut p, v1, a1, v2) = setup();
    assert_eq!(p.remove_range(secs(8), secs(12), false).unwrap(), 3);
    assert_eq!(layout(&p, &v1), vec![(0, 8, 0), (12, 20, 12)]);
    assert_eq!(layout(&p, &a1), vec![(0, 8, 0), (12, 20, 12)]);
    assert_eq!(layout(&p, &v2), vec![(0, 20, 0)]);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Lift"));
    assert_eq!(layout(&p, &a1), vec![(0, 20, 0)]);
}

#[test]
fn extract_closes_the_gap() {
    let (mut p, v1, a1, v2) = setup();
    p.remove_range(secs(8), secs(12), true).unwrap();
    assert_eq!(layout(&p, &v1), vec![(0, 8, 0), (8, 16, 12)]);
    assert_eq!(layout(&p, &a1), vec![(0, 8, 0), (8, 16, 12)]);
    assert_eq!(layout(&p, &v2), vec![(0, 20, 0)]);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Extract"));
    assert_eq!(layout(&p, &v1), vec![(0, 10, 0), (10, 20, 10)]);
}

#[test]
fn a_range_inside_one_clip_and_bad_ranges() {
    let (mut p, v1, ..) = setup();
    p.remove_range(secs(2), secs(4), true).unwrap();
    assert_eq!(layout(&p, &v1), vec![(0, 2, 0), (2, 8, 4), (8, 18, 10)]);
    assert!(p.remove_range(secs(5), secs(5), false).is_err());
    assert!(p.remove_range(secs(-1), secs(5), false).is_err());
}
