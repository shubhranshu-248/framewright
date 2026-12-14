use fw_project::{Flicks, Grade, MediaInfo, Project, ProjectSettings, TrackKind};

#[test]
fn many_grades_are_one_step_and_all_or_nothing() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 2)
        .unwrap();
    let b = p
        .insert_clip(
            &t,
            &m,
            Flicks::ONE_SECOND * 2,
            Flicks::ZERO,
            Flicks::ONE_SECOND * 2,
        )
        .unwrap();
    let warm = Grade {
        exposure: 300,
        temperature: 200,
        ..Grade::default()
    };
    let cool = Grade {
        exposure: -100,
        temperature: -200,
        ..Grade::default()
    };
    p.set_clip_grades(&[(a.clone(), warm), (b.clone(), cool)], "Auto colour")
        .unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.grade, warm);
    assert_eq!(p.view().clip(&b).unwrap().1.grade, cool);
    p.undo().unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.grade, Grade::default());
    assert_eq!(p.view().clip(&b).unwrap().1.grade, Grade::default());
    assert!(
        p.set_clip_grades(&[(a.clone(), warm), ("nope".into(), cool)], "x")
            .is_err()
    );
    assert_eq!(p.view().clip(&a).unwrap().1.grade, Grade::default());
    let bad = Grade {
        exposure: 99_999,
        ..Grade::default()
    };
    assert!(p.set_clip_grades(&[(a.clone(), bad)], "x").is_err());
}
