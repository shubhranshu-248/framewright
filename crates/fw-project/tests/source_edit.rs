use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackFlags, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn s(f: Flicks) -> f64 {
    (f.raw() as f64 / 705_600_000.0 * 100.0).round() / 100.0
}

/// V1: 0-10 of "a". A1: 0-10 of "a". Clip "b" in the pool.
fn project() -> (Project, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let info = |name: &str, fp: &str| MediaInfo {
        name: name.into(),
        fingerprint: fp.into(),
        duration: secs(60.0),
        has_video: true,
        has_audio: true,
        still: false,
    };
    let a = p.add_media(&info("a.mp4", "fa")).unwrap();
    let b = p.add_media(&info("b.mp4", "fb")).unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    p.insert_clip(&v1, &a, Flicks::ZERO, Flicks::ZERO, secs(10.0))
        .unwrap();
    p.insert_clip(&a1, &a, Flicks::ZERO, Flicks::ZERO, secs(10.0))
        .unwrap();
    (p, v1, a1, b)
}

fn spans(p: &Project, track: usize) -> Vec<(f64, f64, f64)> {
    p.view().tracks[track]
        .clips
        .iter()
        .map(|c| (s(c.start), s(c.end()), s(c.source_in)))
        .collect()
}

#[test]
fn insert_pushes_every_track_later() {
    let (mut p, v1, _, b) = project();
    p.place_source(&v1, &b, secs(4.0), secs(20.0), secs(3.0), false)
        .unwrap();
    assert_eq!(
        spans(&p, 0),
        [(0.0, 4.0, 0.0), (4.0, 7.0, 20.0), (7.0, 13.0, 4.0)]
    );
    assert_eq!(spans(&p, 1), [(0.0, 4.0, 0.0), (7.0, 13.0, 4.0)]);
    p.undo().unwrap();
    assert_eq!(spans(&p, 0), [(0.0, 10.0, 0.0)]);
    assert_eq!(spans(&p, 1), [(0.0, 10.0, 0.0)]);
}

#[test]
fn overwrite_replaces_only_on_its_track() {
    let (mut p, v1, _, b) = project();
    p.place_source(&v1, &b, secs(4.0), secs(20.0), secs(3.0), true)
        .unwrap();
    assert_eq!(
        spans(&p, 0),
        [(0.0, 4.0, 0.0), (4.0, 7.0, 20.0), (7.0, 10.0, 7.0)]
    );
    assert_eq!(spans(&p, 1), [(0.0, 10.0, 0.0)]);
    p.undo().unwrap();
    assert_eq!(spans(&p, 0), [(0.0, 10.0, 0.0)]);
}

#[test]
fn overwrite_past_the_end_and_over_whole_clips() {
    let (mut p, v1, _, b) = project();
    p.place_source(&v1, &b, Flicks::ZERO, Flicks::ZERO, secs(12.0), true)
        .unwrap();
    assert_eq!(spans(&p, 0), [(0.0, 12.0, 0.0)]);
}

#[test]
fn locked_tracks_and_bad_ranges_are_refused() {
    let (mut p, v1, _, b) = project();
    assert!(
        p.place_source(&v1, &b, secs(1.0), secs(59.0), secs(3.0), true)
            .is_err()
    );
    assert_eq!(spans(&p, 0), [(0.0, 10.0, 0.0)]);
    p.set_track_flags(
        &v1,
        TrackFlags {
            locked: true,
            ..TrackFlags::default()
        },
    )
    .unwrap();
    assert!(
        p.place_source(&v1, &b, secs(1.0), Flicks::ZERO, secs(3.0), false)
            .is_err()
    );
}
