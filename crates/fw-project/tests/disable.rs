use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn project() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "take.mp4".into(),
            fingerprint: "fp-take".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_clip(&v1, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 2)
        .unwrap();
    let b = p
        .insert_clip(
            &v1,
            &m,
            Flicks::ONE_SECOND * 2,
            Flicks::ZERO,
            Flicks::ONE_SECOND * 2,
        )
        .unwrap();
    (p, a, b)
}

fn off(p: &Project, id: &str) -> bool {
    p.view().clip(id).unwrap().1.disabled
}

#[test]
fn clips_switch_off_and_on_in_one_step_and_keep_it_through_a_split() {
    let (mut p, a, b) = project();
    assert!(!off(&p, &a));
    assert_eq!(
        p.set_clips_disabled(&[a.clone(), b.clone()], true).unwrap(),
        2
    );
    assert!(off(&p, &a) && off(&p, &b));
    assert_eq!(
        p.set_clips_disabled(std::slice::from_ref(&a), true)
            .unwrap(),
        0
    );
    let right = p.split_clip(&a, Flicks::ONE_SECOND).unwrap();
    assert!(off(&p, &right));
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert!(reopened.view().clip(&b).unwrap().1.disabled);
    p.undo().unwrap();
    assert_eq!(p.undo().unwrap().as_deref(), Some("Switch clips off"));
    assert!(!off(&p, &a) && !off(&p, &b));
    p.set_clips_disabled(std::slice::from_ref(&b), true)
        .unwrap();
    assert_eq!(
        p.set_clips_disabled(std::slice::from_ref(&b), false)
            .unwrap(),
        1
    );
    assert!(!off(&p, &b));
}
