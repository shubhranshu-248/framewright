use fw_project::{ClipMask, Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

#[test]
fn a_title_follows_a_masked_clip() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "run.mp4".into(),
            fingerprint: "fp-run".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let v2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let clip = p
        .insert_clip(&v1, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 5)
        .unwrap();
    let title = p
        .insert_title(&v2, Flicks::ZERO, Flicks::ONE_SECOND * 5, "Runner")
        .unwrap();
    // No mask yet: nothing to follow.
    assert!(matches!(
        p.set_clip_follow(&title, &clip),
        Err(ProjectError::CannotFollow)
    ));
    let mask = ClipMask {
        ellipse: true,
        x: 500,
        y: 500,
        width: 200,
        height: 200,
        feather: 0,
        invert: false,
    };
    p.set_clip_mask(&clip, Some(mask)).unwrap();
    p.set_clip_follow(&title, &clip).unwrap();
    assert_eq!(p.view().clip(&title).unwrap().1.follow, clip);
    assert_eq!(
        p.history().last().map(String::as_str),
        Some("Follow object")
    );
    // Only titles follow.
    assert!(p.set_clip_follow(&clip, &clip).is_err());
    // Split keeps it on both halves.
    let right = p.split_clip(&title, Flicks::ONE_SECOND * 2).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.follow, clip);
    p.set_clip_follow(&title, "").unwrap();
    assert_eq!(p.view().clip(&title).unwrap().1.follow, "");
    p.undo().unwrap();
    assert_eq!(p.view().clip(&title).unwrap().1.follow, clip);
}
