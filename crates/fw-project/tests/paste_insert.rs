use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackFlags, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn s(f: Flicks) -> f64 {
    (f.raw() as f64 / 705_600_000.0 * 100.0).round() / 100.0
}

/// V1: a 0-4, b 4-10. A1: m 0-10. Marker at 6.
fn project() -> (Project, String, String, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "fp".into(),
            duration: secs(60.0),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    let a = p
        .insert_clip(&v1, &m, Flicks::ZERO, Flicks::ZERO, secs(4.0))
        .unwrap();
    let b = p
        .insert_clip(&v1, &m, secs(4.0), secs(10.0), secs(6.0))
        .unwrap();
    let au = p
        .insert_clip(&a1, &m, Flicks::ZERO, Flicks::ZERO, secs(10.0))
        .unwrap();
    p.add_marker(secs(6.0), "Chapter").unwrap();
    (p, v1, a1, a, b, au)
}

fn spans(p: &Project, track: usize) -> Vec<(f64, f64)> {
    p.view().tracks[track]
        .clips
        .iter()
        .map(|c| (s(c.start), s(c.end())))
        .collect()
}

#[test]
fn pastes_and_pushes_everything_later() {
    let (mut p, v1, _, a, _, _) = project();
    // Copy clip a (4 s) and paste-insert it at 6 s, inside clip b.
    let ids = p
        .paste_insert(&[(a.clone(), v1, secs(6.0))], secs(6.0))
        .unwrap();
    assert_eq!(ids.len(), 1);
    assert_eq!(
        spans(&p, 0),
        [(0.0, 4.0), (4.0, 6.0), (6.0, 10.0), (10.0, 14.0)]
    );
    // The other track is cut and pushed the same way, the marker too.
    assert_eq!(spans(&p, 1), [(0.0, 6.0), (10.0, 14.0)]);
    assert_eq!(s(p.view().markers[0].at), 10.0);
    // One undo step.
    p.undo().unwrap();
    assert_eq!(spans(&p, 0), [(0.0, 4.0), (4.0, 10.0)]);
    assert_eq!(spans(&p, 1), [(0.0, 10.0)]);
    assert_eq!(s(p.view().markers[0].at), 6.0);
}

#[test]
fn a_source_cut_at_the_playhead_is_still_copied_whole() {
    let (mut p, v1, _, a, _, _) = project();
    p.paste_insert(&[(a, v1, secs(2.0))], secs(2.0)).unwrap();
    assert_eq!(
        spans(&p, 0),
        [(0.0, 2.0), (2.0, 6.0), (6.0, 8.0), (8.0, 14.0)]
    );
}

#[test]
fn several_clips_on_two_tracks() {
    let (mut p, v1, a1, a, _, au) = project();
    p.paste_insert(&[(a, v1, secs(10.0)), (au, a1, secs(10.0))], secs(10.0))
        .unwrap();
    assert_eq!(spans(&p, 0), [(0.0, 4.0), (4.0, 10.0), (10.0, 14.0)]);
    assert_eq!(spans(&p, 1), [(0.0, 10.0), (10.0, 20.0)]);
}

#[test]
fn locked_tracks_are_refused() {
    let (mut p, v1, _, a, _, _) = project();
    p.set_track_flags(
        &v1,
        TrackFlags {
            locked: true,
            ..TrackFlags::default()
        },
    )
    .unwrap();
    assert!(p.paste_insert(&[(a, v1, secs(6.0))], secs(6.0)).is_err());
}
