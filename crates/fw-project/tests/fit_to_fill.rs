use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn ms(v: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() / 1000 * v)
}

fn setup() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "fp-a".into(),
            duration: ms(60_000),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.insert_clip(&v1, &m, ms(0), ms(0), ms(4_000)).unwrap();
    let b = p
        .insert_clip(&v1, &m, ms(6_000), ms(10_000), ms(2_000))
        .unwrap();
    (p, a, b)
}

#[test]
fn a_clip_slows_to_fill_the_gap_and_nothing_moves() {
    let (mut p, a, b) = setup();
    let speed = p.fit_to_fill(&a, ms(6_000)).unwrap();
    assert_eq!(speed, 667);
    let view = p.view();
    let (_, ca) = view.clip(&a).unwrap();
    assert_eq!((ca.start, ca.duration, ca.speed), (ms(0), ms(6_000), 667));
    assert_eq!(view.clip(&b).unwrap().1.start, ms(6_000));
    assert_eq!(p.history().last().map(String::as_str), Some("Fit to fill"));
    // Faster to fit a shorter slot (speeds are whole thousandths, so a
    // second fit can be one off).
    let again = p.fit_to_fill(&a, ms(2_000)).unwrap();
    assert!((1999..=2001).contains(&again), "{again}");
    assert_eq!(p.view().clip(&a).unwrap().1.duration, ms(2_000));
    p.undo().unwrap();
    p.undo().unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.duration, ms(4_000));
}

#[test]
fn it_will_not_run_into_the_next_clip_or_past_the_speed_limits() {
    let (mut p, a, b) = setup();
    assert!(matches!(p.fit_to_fill(&a, ms(7_000)), Err(ProjectError::Overlap(o)) if o == b));
    assert!(matches!(
        p.fit_to_fill(&a, ms(100)),
        Err(ProjectError::InvalidSpeed)
    ));
    assert!(matches!(
        p.fit_to_fill(&a, ms(0)),
        Err(ProjectError::InvalidSpeed)
    ));
}
