use fw_project::{Flicks, Grade, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn one_clip() -> (Project, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "dusk.mp4".into(),
            fingerprint: "fp-dusk".into(),
            duration: secs(10),
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    (p, c)
}

#[test]
fn wheels_start_centred_and_round_trip() {
    let (mut p, c) = one_clip();
    assert!(p.view().clip(&c).unwrap().1.grade.is_neutral());
    let g = Grade {
        offset: -40,
        lift_x: -120,
        lift_y: 300,
        gamma_x: 50,
        gain_x: 400,
        gain_y: -250,
        offset_y: 90,
        ..Grade::default()
    };
    p.set_clip_grade(&c, &g).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.grade, g);
    let back = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(back.view().clip(&c).unwrap().1.grade, g);
}

#[test]
fn wheels_outside_their_disc_range_are_refused() {
    let (mut p, c) = one_clip();
    for g in [
        Grade {
            lift_x: 1001,
            ..Grade::default()
        },
        Grade {
            gain_y: -1001,
            ..Grade::default()
        },
        Grade {
            offset: 501,
            ..Grade::default()
        },
    ] {
        assert_eq!(p.set_clip_grade(&c, &g), Err(ProjectError::InvalidGrade));
    }
    assert!(p.view().clip(&c).unwrap().1.grade.is_neutral());
}

#[test]
fn wheels_follow_a_split() {
    let (mut p, c) = one_clip();
    let g = Grade {
        gain_x: 600,
        ..Grade::default()
    };
    p.set_clip_grade(&c, &g).unwrap();
    let right = p.split_clip(&c, secs(2)).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.grade, g);
}
