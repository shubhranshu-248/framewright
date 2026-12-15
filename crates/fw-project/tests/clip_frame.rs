use fw_project::{ClipFrame, Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn media(p: &mut Project, video: bool) -> String {
    p.add_media(&MediaInfo {
        name: "a.mp4".into(),
        fingerprint: "fp-a".into(),
        duration: Flicks::ONE_SECOND * 10,
        has_video: video,
        has_audio: true,
        still: false,
    })
    .unwrap()
}

fn setup() -> (Project, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = media(&mut p, true);
    let v = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_clip(&v, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 5)
        .unwrap();
    let b = p
        .insert_clip(
            &v,
            &m,
            Flicks::ONE_SECOND * 5,
            Flicks::ZERO,
            Flicks::ONE_SECOND * 5,
        )
        .unwrap();
    (p, v, a, b)
}

fn bubble() -> ClipFrame {
    ClipFrame {
        radius: 1000,
        border: 20,
        border_color: "#F0A63A".into(),
        shadow: 500,
    }
}

#[test]
fn frame_is_set_kept_on_split_and_removed() {
    let (mut p, _v, a, b) = setup();
    let n = p
        .set_clip_frames(&[a.clone(), b.clone()], &bubble(), "Frame")
        .unwrap();
    assert_eq!(n, 2);
    let view = p.view();
    let f = view.clip(&a).unwrap().1.frame.clone().unwrap();
    assert_eq!(f.border_color, "#f0a63a");
    assert_eq!(f.radius, 1000);
    // The same frame again changes nothing.
    assert_eq!(
        p.set_clip_frames(std::slice::from_ref(&a), &bubble(), "Frame")
            .unwrap(),
        0
    );
    // A split keeps it on both halves.
    let right = p.split_clip(&a, Flicks::ONE_SECOND * 4).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.frame, Some(f.clone()));
    // A plain frame takes it off, in one undo step.
    let plain = ClipFrame {
        radius: 0,
        border: 0,
        border_color: "#ffffff".into(),
        shadow: 0,
    };
    assert_eq!(
        p.set_clip_frames(&[a.clone(), b.clone()], &plain, "No frame")
            .unwrap(),
        2
    );
    assert!(p.view().clip(&a).unwrap().1.frame.is_none());
    p.undo().unwrap();
    assert_eq!(p.view().clip(&b).unwrap().1.frame, Some(f));
}

#[test]
fn bad_frames_are_refused() {
    let (mut p, _v, a, _b) = setup();
    for f in [
        ClipFrame {
            radius: 1001,
            ..bubble()
        },
        ClipFrame {
            border: 101,
            ..bubble()
        },
        ClipFrame {
            shadow: 1001,
            ..bubble()
        },
        ClipFrame {
            border_color: "orange".into(),
            ..bubble()
        },
    ] {
        assert!(
            p.set_clip_frames(std::slice::from_ref(&a), &f, "Frame")
                .is_err()
        );
    }
    assert!(p.view().clip(&a).unwrap().1.frame.is_none());
    assert!(ClipFrame::decode("10,2,3,zzzzzz").is_none());
    assert_eq!(
        ClipFrame::decode(&bubble().encode()).unwrap().border_color,
        "#f0a63a"
    );
}

#[test]
fn audio_clips_are_skipped() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = media(&mut p, false);
    let t = p.add_track(TrackKind::Audio, "A1").unwrap();
    let c = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 5)
        .unwrap();
    assert_eq!(p.set_clip_frames(&[c], &bubble(), "Frame").unwrap(), 0);
}

#[test]
fn blurred_background_fill() {
    let (mut p, _v, a, b) = setup();
    assert_eq!(
        p.set_clips_blur_fill(&[a.clone(), b.clone()], true, "Blur fill")
            .unwrap(),
        2
    );
    assert!(p.view().clip(&a).unwrap().1.blur_fill);
    assert_eq!(
        p.set_clips_blur_fill(std::slice::from_ref(&a), true, "Blur fill")
            .unwrap(),
        0
    );
    let right = p.split_clip(&a, Flicks::ONE_SECOND * 2).unwrap();
    assert!(p.view().clip(&right).unwrap().1.blur_fill);
    assert_eq!(
        p.set_clips_blur_fill(std::slice::from_ref(&b), false, "No fill")
            .unwrap(),
        1
    );
    assert!(!p.view().clip(&b).unwrap().1.blur_fill);
    p.undo().unwrap();
    assert!(p.view().clip(&b).unwrap().1.blur_fill);
}
