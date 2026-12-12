use fw_project::{
    CLIP_LABELS, Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

#[test]
fn clips_carry_colour_labels_through_split_save_and_undo() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "shot.mp4".into(),
            fingerprint: "fp".into(),
            duration: secs(30),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(10)).unwrap();
    let b = p.insert_clip(&t, &m, secs(10), secs(10), secs(5)).unwrap();
    assert_eq!(CLIP_LABELS.len(), 8);
    assert_eq!(p.view().clip(&a).unwrap().1.label, "");
    p.set_clip_label(&[a.clone(), b.clone()], "green").unwrap();
    let right = p.split_clip(&a, secs(4)).unwrap();
    let v = p.view();
    for id in [&a, &b, &right] {
        assert_eq!(v.clip(id).unwrap().1.label, "green");
    }
    let again = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(again.view().clip(&b).unwrap().1.label, "green");
    assert_eq!(
        p.set_clip_label(std::slice::from_ref(&a), "plaid"),
        Err(ProjectError::InvalidLabel("plaid".into()))
    );
    p.set_clip_label(std::slice::from_ref(&b), "").unwrap();
    assert_eq!(p.view().clip(&b).unwrap().1.label, "");
    assert_eq!(p.undo().unwrap().as_deref(), Some("Clip colour"));
    assert_eq!(p.view().clip(&b).unwrap().1.label, "green");
}
