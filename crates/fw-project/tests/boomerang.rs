use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn project() -> (Project, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "jump.mp4".into(),
            fingerprint: "fp-jump".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_clip(
            &v1,
            &m,
            Flicks::ZERO,
            Flicks::ONE_SECOND * 2,
            Flicks::ONE_SECOND,
        )
        .unwrap();
    let b = p
        .insert_clip(
            &v1,
            &m,
            Flicks::ONE_SECOND * 3,
            Flicks::ZERO,
            Flicks::ONE_SECOND,
        )
        .unwrap();
    (p, v1, a, b)
}

#[test]
fn a_boomerang_swings_back_and_forth_and_makes_room() {
    let (mut p, _, a, b) = project();
    let ids = p.boomerang(&a, 3).unwrap();
    assert_eq!(ids.len(), 3);
    let view = p.view();
    let (_, src) = view.clip(&a).unwrap();
    for (i, id) in ids.iter().enumerate() {
        let (_, c) = view.clip(id).unwrap();
        assert_eq!(c.start, Flicks::ONE_SECOND * (1 + i as i64));
        assert_eq!(c.duration, Flicks::ONE_SECOND);
        // Back, forwards, back.
        assert_eq!(c.reversed, i % 2 == 0, "copy {i}");
        // Every copy shows the same stretch of the media.
        assert_eq!(c.source_span(c.duration), src.source_span(src.duration));
    }
    // The clip that came after moved later by three seconds.
    assert_eq!(view.clip(&b).unwrap().1.start, Flicks::ONE_SECOND * 6);
    p.undo().unwrap();
    let view = p.view();
    assert!(view.clip(&ids[0]).is_none());
    assert_eq!(view.clip(&b).unwrap().1.start, Flicks::ONE_SECOND * 3);
}

#[test]
fn bounces_must_be_one_to_four() {
    let (mut p, _, a, _) = project();
    assert!(matches!(
        p.boomerang(&a, 0),
        Err(ProjectError::CannotBoomerang)
    ));
    assert!(matches!(
        p.boomerang(&a, 5),
        Err(ProjectError::CannotBoomerang)
    ));
}

#[test]
fn titles_cannot_boomerang() {
    let (mut p, v1, _, _) = project();
    let t = p
        .insert_title(&v1, Flicks::ONE_SECOND * 8, Flicks::ONE_SECOND, "Hi")
        .unwrap();
    assert!(matches!(
        p.boomerang(&t, 1),
        Err(ProjectError::CannotBoomerang)
    ));
}
