use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

#[test]
fn faces_pixelate_or_hide_behind_a_bar() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "street.mp4".into(),
            fingerprint: "fp-street".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 5)
        .unwrap();
    p.set_clip_face_blur(&c, 60).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.face_style, "");
    p.set_clip_face_style(&c, "pixelate").unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.face_style, "pixelate");
    assert_eq!(
        p.history().last().map(String::as_str),
        Some("Pixelate faces")
    );
    p.set_clip_face_style(&c, "bar").unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.face_style, "bar");
    // Copies keep the look.
    let ids = p
        .paste_clips(&[(c.clone(), t.clone(), Flicks::ONE_SECOND * 6)])
        .unwrap();
    assert_eq!(p.view().clip(&ids[0]).unwrap().1.face_style, "bar");
    p.undo().unwrap();
    p.set_clip_face_style(&c, "blur").unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.face_style, "");
    assert!(matches!(
        p.set_clip_face_style(&c, "swirl"),
        Err(ProjectError::InvalidFaceStyle)
    ));
    p.undo().unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.face_style, "bar");
}
