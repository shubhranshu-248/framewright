use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn setup() -> (Project, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "fp".into(),
            duration: secs(20.0),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V9").unwrap();
    (p, (m + "|" + &v1))
}

#[test]
fn insert_space_cuts_and_pushes_later() {
    let (mut p, ids) = setup();
    let (m, v1) = ids.split_once('|').unwrap();
    p.insert_clip(v1, m, secs(0.0), secs(0.0), secs(4.0))
        .unwrap();
    p.insert_clip(v1, m, secs(4.0), secs(4.0), secs(2.0))
        .unwrap();
    p.add_marker(secs(5.0), "late").unwrap();
    p.add_marker(secs(1.0), "early").unwrap();
    p.insert_space(secs(2.0), secs(3.0)).unwrap();
    let view = p.view();
    let mut spans: Vec<(f64, f64)> = view
        .track(v1)
        .unwrap()
        .clips
        .iter()
        .map(|c| (c.start.to_seconds_f64(), c.end().to_seconds_f64()))
        .collect();
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    assert_eq!(spans.len(), 3);
    assert!((spans[0].0 - 0.0).abs() < 1e-6 && (spans[0].1 - 2.0).abs() < 1e-6);
    assert!((spans[1].0 - 5.0).abs() < 1e-6 && (spans[1].1 - 7.0).abs() < 1e-6);
    assert!((spans[2].0 - 7.0).abs() < 1e-6 && (spans[2].1 - 9.0).abs() < 1e-6);
    let mut at: Vec<f64> = view.markers.iter().map(|m| m.at.to_seconds_f64()).collect();
    at.sort_by(f64::total_cmp);
    assert!((at[0] - 1.0).abs() < 1e-6 && (at[1] - 8.0).abs() < 1e-6);
    p.undo().unwrap();
    assert_eq!(p.view().track(v1).unwrap().clips.len(), 2);
}

#[test]
fn insert_space_rejects_bad_input() {
    let (mut p, _) = setup();
    assert!(p.insert_space(secs(1.0), Flicks::ZERO).is_err());
    assert!(p.insert_space(secs(-1.0), secs(1.0)).is_err());
}
