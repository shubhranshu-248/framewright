use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

#[test]
fn saves_keep_the_state_not_the_history() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "cam.mp4".into(),
            fingerprint: "fp".into(),
            duration: secs(60),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p.insert_clip(&v1, &m, secs(0), secs(0), secs(10)).unwrap();
    let small = p.to_bytes().unwrap().len();
    // A long session of slider drags.
    for i in 0..2_000u32 {
        p.set_clip_opacity(&c, 1 + i % 1000).unwrap();
    }
    p.set_clip_opacity(&c, 640).unwrap();
    let bytes = p.to_bytes().unwrap();
    assert!(bytes.len() < small * 3, "{} vs {small}", bytes.len());

    // It opens, edits, undoes and saves again like any project.
    let mut q = Project::from_bytes(&bytes).unwrap();
    assert_eq!(q.view(), p.view());
    q.set_clip_opacity(&c, 100).unwrap();
    q.split_clip(&c, secs(4)).unwrap();
    assert_eq!(q.undo().unwrap().as_deref(), Some("Split clip"));
    assert_eq!(q.undo().unwrap().as_deref(), Some("Opacity"));
    assert_eq!(q.view().clip(&c).unwrap().1.opacity, 640);
    let again = Project::from_bytes(&q.to_bytes().unwrap()).unwrap();
    assert_eq!(again.view(), q.view());
}
