use fw_project::{
    ClipCurves, ClipEffects, Flicks, Grade, MediaInfo, Project, ProjectError, ProjectSettings,
    TrackKind,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

#[test]
fn a_look_is_one_undo_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "street.mp4".into(),
            fingerprint: "fp-street".into(),
            duration: secs(10),
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let grade = Grade {
        saturation: 800,
        temperature: 200,
        ..Grade::default()
    };
    let curves = ClipCurves {
        master: vec![(0, 60), (1000, 940)],
        ..ClipCurves::default()
    };
    let fx = ClipEffects {
        vignette: 300,
        glow: 200,
        grain: 350,
        ..ClipEffects::default()
    };
    assert_eq!(
        p.apply_look(
            &c,
            &grade,
            &curves,
            ClipEffects { grain: 1001, ..fx },
            "Film look"
        ),
        Err(ProjectError::InvalidEffect)
    );
    p.apply_look(&c, &grade, &curves, fx, "Film look: Warm")
        .unwrap();
    let v = p.view().clip(&c).unwrap().1.clone();
    assert_eq!((v.grade, v.curves.clone(), v.effects), (grade, curves, fx));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Film look: Warm"));
    let v = p.view().clip(&c).unwrap().1.clone();
    assert_eq!(v.grade, Grade::default());
    assert_eq!(v.effects, ClipEffects::default());
}
