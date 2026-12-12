use fw_project::{
    ClipMask, Flicks, MaskKey, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn key(s: i64, x: u16, y: u16) -> MaskKey {
    MaskKey { at: secs(s), x, y }
}

#[test]
fn mask_paths_are_checked_split_reversed_and_cleared() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "run.mp4".into(),
            fingerprint: "fp-run".into(),
            duration: secs(10),
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(10)).unwrap();
    p.set_clip_mask(
        &a,
        Some(ClipMask {
            ellipse: true,
            x: 200,
            y: 500,
            width: 200,
            height: 300,
            feather: 20,
            invert: false,
        }),
    )
    .unwrap();
    assert_eq!(
        p.set_mask_path(&a, &[key(0, 1001, 0)]),
        Err(ProjectError::InvalidMask)
    );
    // Out of order and doubled keys are sorted and merged.
    p.set_mask_path(&a, &[key(4, 600, 500), key(0, 200, 500), key(4, 600, 500)])
        .unwrap();
    let path = p.view().clip(&a).unwrap().1.mask_path.clone();
    assert_eq!(path, vec![key(0, 200, 500), key(4, 600, 500)]);

    let b = p.split_clip(&a, secs(5)).unwrap();
    assert_eq!(p.view().clip(&b).unwrap().1.mask_path, path);

    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());

    // Played backwards, the same moments of the media keep their positions.
    p.set_clip_reversed(&a, true).unwrap();
    assert_eq!(
        p.view().clip(&a).unwrap().1.mask_path,
        vec![key(6, 600, 500), key(10, 200, 500)]
    );
    p.undo().unwrap();

    p.set_mask_path(&a, &[]).unwrap();
    assert!(p.view().clip(&a).unwrap().1.mask_path.is_empty());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Stop mask tracking"));
    p.set_clip_mask(&b, None).unwrap();
    assert!(p.view().clip(&b).unwrap().1.mask_path.is_empty());
}
