use fw_project::{ClipMask, Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn ms(v: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() / 1000 * v)
}

fn plate() -> ClipMask {
    ClipMask {
        ellipse: false,
        x: 600,
        y: 700,
        width: 200,
        height: 100,
        feather: 20,
        invert: false,
    }
}

#[test]
fn part_of_the_picture_is_blurred_on_a_copy_above() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "car.mp4".into(),
            fingerprint: "fp-car".into(),
            duration: ms(30_000),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_clip(&v1, &m, ms(0), ms(2_000), ms(10_000))
        .unwrap();
    let (track, copy) = p
        .blur_copy_above(&c, ms(3_000), ms(6_000), plate(), 700, "Blur part")
        .unwrap();
    let view = p.view();
    assert_eq!(view.tracks.last().unwrap().id, track);
    assert_eq!(view.tracks.last().unwrap().name, "Blurred part");
    let (_, k) = view.clip(&copy).unwrap();
    assert_eq!(
        (k.start, k.duration, k.source_in),
        (ms(3_000), ms(3_000), ms(5_000))
    );
    assert!(k.silent);
    assert_eq!(k.mask, Some(plate()));
    assert_eq!(k.effects.blur, 700);
    assert_eq!(p.history().last().map(String::as_str), Some("Blur part"));
    p.undo().unwrap();
    assert_eq!(p.view().tracks.len(), 1);
    assert!(matches!(
        p.blur_copy_above(&c, ms(3_000), ms(6_000), plate(), 0, "x"),
        Err(ProjectError::InvalidEffect)
    ));
    let mut inv = plate();
    inv.invert = true;
    assert!(matches!(
        p.blur_copy_above(&c, ms(3_000), ms(6_000), inv, 500, "x"),
        Err(ProjectError::InvalidMask)
    ));
}
