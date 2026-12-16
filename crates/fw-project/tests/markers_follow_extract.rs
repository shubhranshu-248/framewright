use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn project() -> Project {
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
    p.insert_clip(&v1, &m, Flicks::ZERO, Flicks::ZERO, secs(60.0))
        .unwrap();
    p
}

fn marker_times(p: &Project) -> Vec<(String, f64)> {
    p.view()
        .markers
        .iter()
        .map(|m| {
            (
                m.name.clone(),
                (m.at.raw() as f64 / 705_600_000.0 * 100.0).round() / 100.0,
            )
        })
        .collect()
}

#[test]
fn markers_close_up_with_an_extract() {
    let mut p = project();
    p.add_marker(secs(5.0), "Before").unwrap();
    p.add_marker(secs(12.0), "Inside").unwrap();
    p.add_marker(secs(30.0), "After").unwrap();
    p.remove_range(secs(10.0), secs(20.0), true).unwrap();
    assert_eq!(
        marker_times(&p),
        vec![
            ("Before".into(), 5.0),
            ("Inside".into(), 10.0),
            ("After".into(), 20.0)
        ]
    );
    p.undo().unwrap();
    assert_eq!(marker_times(&p)[2], ("After".into(), 30.0));
}

#[test]
fn markers_stay_put_on_a_lift() {
    let mut p = project();
    p.add_marker(secs(30.0), "After").unwrap();
    p.remove_range(secs(10.0), secs(20.0), false).unwrap();
    assert_eq!(marker_times(&p), vec![("After".into(), 30.0)]);
}

#[test]
fn markers_follow_several_transcript_cuts() {
    let mut p = project();
    p.add_marker(secs(40.0), "Chapter 2").unwrap();
    p.remove_ranges(
        &[
            (secs(2.0), secs(4.0)),
            (secs(20.0), secs(25.0)),
            (secs(3.0), secs(6.0)),
        ],
        "Cut words",
    )
    .unwrap();
    // 2-6 s (4 s) and 20-25 s (5 s) go: 40 - 9 = 31.
    assert_eq!(marker_times(&p), vec![("Chapter 2".into(), 31.0)]);
}
