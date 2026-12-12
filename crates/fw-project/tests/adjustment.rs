use fw_project::{
    Flicks, Grade, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind, TrimEdge,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

#[test]
fn adjustment_layers_have_no_media_and_survive_edits() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "sky.mp4".into(),
            fingerprint: "fp-sky".into(),
            duration: secs(10),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let v2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    p.insert_clip(&v1, &m, secs(0), secs(0), secs(10)).unwrap();

    assert_eq!(
        p.insert_adjustment(&a1, secs(0), secs(4)),
        Err(ProjectError::TitleNeedsVideoTrack)
    );
    assert_eq!(
        p.insert_adjustment(&v2, secs(0), Flicks::ZERO),
        Err(ProjectError::EmptyClip)
    );
    let adj = p.insert_adjustment(&v2, secs(1), secs(4)).unwrap();
    let c = p.view().clip(&adj).unwrap().1.clone();
    assert!(c.adjustment && c.generated());
    assert_eq!(c.media, "");
    assert!(c.title.is_none());

    // No source to run out of: it can be made longer than any media.
    p.trim_clip(&adj, TrimEdge::Tail, secs(30)).unwrap();
    assert_eq!(p.view().clip(&adj).unwrap().1.duration, secs(34));
    assert_eq!(p.slip_clip(&adj, secs(1)), Err(ProjectError::CannotSlip));
    assert_eq!(
        p.move_clip(&adj, &a1, secs(0)),
        Err(ProjectError::TitleNeedsVideoTrack)
    );

    let warm = Grade {
        temperature: 400,
        ..Grade::default()
    };
    p.set_clip_grade(&adj, &warm).unwrap();
    let b = p.split_clip(&adj, secs(3)).unwrap();
    let right = p.view().clip(&b).unwrap().1.clone();
    assert!(right.adjustment);
    assert_eq!(right.grade, warm);
    assert_eq!(right.source_in, Flicks::ZERO);

    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    for _ in 0..3 {
        p.undo().unwrap();
    }
    assert_eq!(p.undo().unwrap().as_deref(), Some("Add adjustment layer"));
    assert!(p.view().clip(&adj).is_none());
}
