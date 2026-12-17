use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn s(x: f64) -> Flicks {
    Flicks::from_seconds_f64(x)
}

fn setup() -> (Project, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "loop.mp4".into(),
            fingerprint: "loop.mp4".into(),
            duration: s(10.0),
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let v = p.add_track(TrackKind::Video, "V9").unwrap();
    let c = p.insert_clip(&v, &m, s(0.0), s(1.0), s(2.0)).unwrap();
    (p, v, m, c)
}

fn spans(p: &Project, track: &str) -> Vec<(f64, f64, f64)> {
    p.view()
        .track(track)
        .unwrap()
        .clips
        .iter()
        .map(|c| {
            (
                c.start.to_seconds_f64(),
                c.duration.to_seconds_f64(),
                c.source_in.to_seconds_f64(),
            )
        })
        .collect()
}

#[test]
fn repeats_until_the_time_cutting_the_last_short() {
    let (mut p, v, _, c) = setup();
    p.set_clip_fades(&c, s(0.5), s(0.5)).unwrap();
    let ids = p.repeat_clip(&c, s(7.0)).unwrap();
    assert_eq!(ids.len(), 3);
    assert_eq!(
        spans(&p, &v),
        vec![
            (0.0, 2.0, 1.0),
            (2.0, 2.0, 1.0),
            (4.0, 2.0, 1.0),
            (6.0, 1.0, 1.0)
        ]
    );
    let view = p.view();
    let (_, last) = view.clip(&ids[2]).unwrap();
    assert_eq!((last.fade_in, last.fade_out), (s(0.5), s(0.5)));
    p.undo().unwrap();
    assert_eq!(spans(&p, &v).len(), 1);
}

#[test]
fn stops_at_the_next_clip_and_reports_no_room() {
    let (mut p, v, m, c) = setup();
    p.insert_clip(&v, &m, s(5.0), s(0.0), s(1.0)).unwrap();
    let ids = p.repeat_clip(&c, s(100.0)).unwrap();
    assert_eq!(ids.len(), 2);
    assert_eq!(
        spans(&p, &v),
        vec![
            (0.0, 2.0, 1.0),
            (2.0, 2.0, 1.0),
            (4.0, 1.0, 1.0),
            (5.0, 1.0, 0.0)
        ]
    );
    // No room after the clip now: nothing happens.
    assert!(p.repeat_clip(&ids[1], s(100.0)).unwrap().is_empty());
    assert!(p.repeat_clip(&c, s(1.0)).unwrap().is_empty());
    assert!(matches!(
        p.repeat_clip("nope", s(9.0)),
        Err(ProjectError::UnknownClip(_))
    ));
}

#[test]
fn refuses_a_huge_number_of_copies() {
    let (mut p, _, _, c) = setup();
    assert!(matches!(
        p.repeat_clip(&c, s(2.0 * 600.0)),
        Err(ProjectError::TooManyRepeats(500))
    ));
}
