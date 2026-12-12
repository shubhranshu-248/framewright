use fw_project::{
    ClipCurves, Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn one_clip() -> (Project, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "garden.mp4".into(),
            fingerprint: "fp-garden".into(),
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
fn hue_curves_round_trip_and_split() {
    let (mut p, c) = one_clip();
    let curves = ClipCurves {
        hue_hue: vec![(0, 500), (333, 560), (1000, 500)],
        hue_sat: vec![(0, 500), (600, 200), (1000, 500)],
        hue_lum: vec![(100, 700), (900, 500)],
        ..ClipCurves::default()
    };
    p.set_clip_curves(&c, &curves).unwrap();
    assert!(!p.view().clip(&c).unwrap().1.curves.is_identity());
    let right = p.split_clip(&c, secs(2)).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.curves, curves);
    let back = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(back.view().clip(&c).unwrap().1.curves, curves);
    p.set_clip_curves(&c, &ClipCurves::default()).unwrap();
    assert!(p.view().clip(&c).unwrap().1.curves.is_identity());
}

#[test]
fn bad_hue_curves_are_refused() {
    let (mut p, c) = one_clip();
    for curves in [
        ClipCurves {
            hue_sat: vec![(500, 500)],
            ..ClipCurves::default()
        },
        ClipCurves {
            hue_hue: vec![(600, 500), (400, 500)],
            ..ClipCurves::default()
        },
        ClipCurves {
            hue_lum: vec![(0, 1001), (1000, 500)],
            ..ClipCurves::default()
        },
    ] {
        assert_eq!(
            p.set_clip_curves(&c, &curves),
            Err(ProjectError::InvalidCurves)
        );
    }
}
