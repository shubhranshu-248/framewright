use fw_project::Ease;
use fw_project::{
    Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind, Transform, TransformKey,
};

fn ms(v: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() / 1000 * v)
}

fn media(p: &mut Project, name: &str, video: bool) -> String {
    p.add_media(&MediaInfo {
        name: name.into(),
        fingerprint: format!("fp-{name}"),
        duration: ms(20_000),
        has_video: video,
        has_audio: true,
        still: false,
    })
    .unwrap()
}

fn cell(x: i32) -> Transform {
    Transform {
        x,
        crop_left: 250,
        crop_right: 250,
        ..Transform::default()
    }
}

#[test]
fn two_clips_side_by_side_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let a = media(&mut p, "a.mp4", true);
    let b = media(&mut p, "b.mp4", true);
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let ca = p.insert_clip(&v1, &a, ms(0), ms(0), ms(5_000)).unwrap();
    let cb = p.insert_clip(&v1, &b, ms(5_000), ms(0), ms(5_000)).unwrap();
    let zoom = Transform {
        scale: 1200,
        ..Transform::default()
    };
    let keys = [
        TransformKey {
            at: ms(0),
            transform: Transform::default(),
            ease: Ease::Linear,
        },
        TransformKey {
            at: ms(4_000),
            transform: zoom,
            ease: Ease::Linear,
        },
    ];
    p.set_transform_keys(&cb, &keys, "Zoom").unwrap();
    let tracks = p
        .arrange_clips(
            &[(ca.clone(), cell(-250)), (cb.clone(), cell(250))],
            ms(0),
            "Side by side",
        )
        .unwrap();
    assert_eq!(tracks.len(), 1);
    let view = p.view();
    let (ta, a_view) = view.clip(&ca).unwrap();
    let (tb, b_view) = view.clip(&cb).unwrap();
    assert_eq!(ta.id, v1);
    assert_eq!(tb.id, tracks[0]);
    assert_eq!(tb.name, "Layout 2");
    assert_eq!((a_view.start, b_view.start), (ms(0), ms(0)));
    assert_eq!(a_view.transform, cell(-250));
    assert_eq!(b_view.transform, cell(250));
    assert!(b_view.transform_keys.is_empty());
    assert_eq!(p.history().last().map(String::as_str), Some("Side by side"));
    p.undo().unwrap();
    let view = p.view();
    assert_eq!(view.tracks.len(), 1);
    assert_eq!(view.clip(&cb).unwrap().1.start, ms(5_000));
}

#[test]
fn bad_layouts_change_nothing() {
    let mut p = Project::new(&ProjectSettings::default());
    let a = media(&mut p, "a.mp4", true);
    let s = media(&mut p, "song.mp3", false);
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    let ca = p.insert_clip(&v1, &a, ms(0), ms(0), ms(5_000)).unwrap();
    let cb = p.insert_clip(&v1, &a, ms(5_000), ms(0), ms(5_000)).unwrap();
    let cs = p.insert_clip(&a1, &s, ms(0), ms(0), ms(5_000)).unwrap();
    let id = Transform::default();
    assert!(matches!(
        p.arrange_clips(&[(ca.clone(), id)], ms(0), "x"),
        Err(ProjectError::LayoutSize)
    ));
    assert!(matches!(
        p.arrange_clips(&[(ca.clone(), id), (ca.clone(), id)], ms(0), "x"),
        Err(ProjectError::LayoutSize)
    ));
    assert!(
        p.arrange_clips(&[(ca.clone(), id), (cs, id)], ms(0), "x")
            .is_err()
    );
    // The first clip would land on the second one's place on V1.
    let other = p
        .insert_clip(&v1, &a, ms(12_000), ms(0), ms(2_000))
        .unwrap();
    assert!(matches!(
        p.arrange_clips(&[(ca.clone(), id), (cb.clone(), id)], ms(10_000), "x"),
        Err(ProjectError::Overlap(o)) if o == other
    ));
    assert_eq!(p.view().tracks.len(), 2);
}
