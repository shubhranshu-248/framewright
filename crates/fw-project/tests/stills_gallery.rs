use fw_project::{
    ClipCurves, ClipEffects, ClipQualifier, Flicks, Grade, Look, MediaInfo, Project, ProjectError,
    ProjectSettings, TrackKind,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn setup() -> (Project, Vec<String>, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "street.mp4".into(),
            fingerprint: "fp-street".into(),
            duration: secs(30),
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let clips = (0..3)
        .map(|i| {
            p.insert_clip(&t, &m, secs(i * 4), secs(0), secs(4))
                .unwrap()
        })
        .collect();
    let mut data = Vec::new();
    for b in 0..2u16 {
        for g in 0..2u16 {
            for r in 0..2u16 {
                data.extend([r * 65535, g * 65535, b * 65535]);
            }
        }
    }
    let lut = p.add_lut("Film", 2, &data).unwrap();
    (p, clips, lut)
}

fn look(lut: &str) -> Look {
    Look {
        grade: Grade {
            saturation: 1200,
            lift_x: 40,
            ..Grade::default()
        },
        curves: ClipCurves {
            master: vec![(0, 50), (1000, 950)],
            ..ClipCurves::default()
        },
        effects: ClipEffects {
            vignette: 250,
            ..ClipEffects::default()
        },
        qualifier: Some(ClipQualifier {
            hue: 120,
            hue_width: 40,
            sat_min: 100,
            sat_max: 1000,
            luma_min: 0,
            luma_max: 1000,
            soft: 100,
            hue_shift: 10,
            sat: 900,
            luma: 0,
        }),
        lut: lut.to_string(),
        lut_mix: 700,
    }
}

#[test]
fn a_still_goes_onto_many_clips_in_one_undo_step() {
    let (mut p, clips, lut) = setup();
    let ids: Vec<&str> = clips.iter().map(String::as_str).collect();
    let before = p.view();
    p.apply_look_to(&ids[..2], &look(&lut), "Apply still")
        .unwrap();
    let v = p.view();
    for id in &ids[..2] {
        let c = v.clip(id).unwrap().1;
        assert_eq!(c.grade.saturation, 1200);
        assert_eq!(c.grade.lift_x, 40);
        assert_eq!(c.curves.master, vec![(0, 50), (1000, 950)]);
        assert_eq!(c.effects.vignette, 250);
        assert_eq!(c.qualifier.map(|q| q.hue_shift), Some(10));
        assert_eq!(c.lut, lut);
        assert_eq!(c.lut_mix, 700);
    }
    assert_eq!(v.clip(ids[2]).unwrap().1.grade, Grade::default());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Apply still"));
    assert_eq!(p.view(), before);
}

#[test]
fn applying_a_plain_look_clears_what_was_there() {
    let (mut p, clips, lut) = setup();
    p.apply_look_to(&[&clips[0]], &look(&lut), "Apply still")
        .unwrap();
    p.apply_look_to(&[&clips[0]], &Look::default(), "Apply still")
        .unwrap();
    let v = p.view();
    let c = v.clip(&clips[0]).unwrap().1;
    assert_eq!(c.grade, Grade::default());
    assert!(c.qualifier.is_none());
    assert!(c.lut.is_empty());
    assert_eq!(c.curves, ClipCurves::default());
}

#[test]
fn bad_looks_change_nothing() {
    let (mut p, clips, lut) = setup();
    let before = p.view();
    let ids = [clips[0].as_str(), "nope"];
    assert_eq!(
        p.apply_look_to(&ids, &look(&lut), "x"),
        Err(ProjectError::UnknownClip("nope".into()))
    );
    assert_eq!(
        p.apply_look_to(&[&clips[0]], &look("gone"), "x"),
        Err(ProjectError::UnknownLut("gone".into()))
    );
    let mut bad = look(&lut);
    bad.lut_mix = 2000;
    assert_eq!(
        p.apply_look_to(&[&clips[0]], &bad, "x"),
        Err(ProjectError::InvalidLut)
    );
    let mut bad = look(&lut);
    bad.qualifier.as_mut().unwrap().hue = 400;
    assert_eq!(
        p.apply_look_to(&[&clips[0]], &bad, "x"),
        Err(ProjectError::InvalidQualifier)
    );
    assert_eq!(p.view(), before);
    assert!(p.apply_look_to(&[], &look(&lut), "x").is_ok());
    assert_eq!(p.view(), before);
}
