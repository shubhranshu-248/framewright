use fw_project::{CLIP_NAME_CHARS_MAX, Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn project() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "fp".into(),
            duration: secs(60.0),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_clip(&v1, &m, Flicks::ZERO, Flicks::ZERO, secs(10.0))
        .unwrap();
    (p, v1, c)
}

fn names(p: &Project) -> Vec<String> {
    p.view().tracks[0]
        .clips
        .iter()
        .map(|c| c.name.clone())
        .collect()
}

#[test]
fn rename_undo_and_clear() {
    let (mut p, _, c) = project();
    assert_eq!(names(&p), [""]);
    p.set_clip_name(std::slice::from_ref(&c), "  Interview A\n")
        .unwrap();
    assert_eq!(names(&p), ["Interview A"]);
    p.undo().unwrap();
    assert_eq!(names(&p), [""]);
    p.redo().unwrap();
    p.set_clip_name(std::slice::from_ref(&c), "").unwrap();
    assert_eq!(names(&p), [""]);
}

#[test]
fn name_is_cut_to_the_limit() {
    let (mut p, _, c) = project();
    p.set_clip_name(&[c], &"é".repeat(CLIP_NAME_CHARS_MAX + 20))
        .unwrap();
    assert_eq!(names(&p)[0].chars().count(), CLIP_NAME_CHARS_MAX);
}

#[test]
fn split_and_paste_keep_the_name() {
    let (mut p, v1, c) = project();
    p.set_clip_name(std::slice::from_ref(&c), "Intro").unwrap();
    p.split_clip(&c, secs(4.0)).unwrap();
    assert_eq!(names(&p), ["Intro", "Intro"]);
    p.paste_clips(&[(c.clone(), v1, secs(20.0))]).unwrap();
    assert_eq!(names(&p), ["Intro", "Intro", "Intro"]);
}

#[test]
fn unknown_clip_is_refused() {
    let (mut p, _, _) = project();
    assert!(p.set_clip_name(&["nope".into()], "x").is_err());
}
