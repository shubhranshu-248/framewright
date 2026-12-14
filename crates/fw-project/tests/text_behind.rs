use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn ms(v: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() / 1000 * v)
}

#[test]
fn a_silent_cutout_copy_lands_on_top_for_the_title() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "walk.mp4".into(),
            fingerprint: "fp-walk".into(),
            duration: ms(30_000),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let v2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let c = p
        .insert_clip(&v1, &m, ms(1_000), ms(4_000), ms(10_000))
        .unwrap();
    p.set_clip_speed(&c, 2000).unwrap();
    let _title = p.insert_title(&v2, ms(2_000), ms(3_000), "BIG").unwrap();
    let (track, copy) = p
        .cutout_copy_above(&c, ms(2_000), ms(5_000), "people", "Text behind subject")
        .unwrap();
    let view = p.view();
    assert_eq!(view.tracks.last().unwrap().id, track);
    let (_, k) = view.clip(&copy).unwrap();
    assert_eq!((k.start, k.duration), (ms(2_000), ms(3_000)));
    // 1 s into a 2x clip is 2 s of media after its in-point.
    assert_eq!(k.source_in, ms(6_000));
    assert_eq!(k.speed, 2000);
    assert!(k.silent);
    assert_eq!(k.cutout, "people");
    assert_eq!(
        p.history().last().map(String::as_str),
        Some("Text behind subject")
    );
    p.undo().unwrap();
    assert_eq!(p.view().tracks.len(), 2);
    assert!(matches!(
        p.cutout_copy_above(&c, ms(20_000), ms(25_000), "people", "x"),
        Err(ProjectError::SplitOutside)
    ));
    assert!(matches!(
        p.cutout_copy_above(&c, ms(2_000), ms(3_000), "object", "x"),
        Err(ProjectError::InvalidCutout)
    ));
}
