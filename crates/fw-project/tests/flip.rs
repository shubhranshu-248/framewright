use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn project() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "flip.mp4".into(),
            fingerprint: "fp-flip".into(),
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

fn flip_of(p: &Project, id: &str) -> u8 {
    p.view()
        .tracks
        .iter()
        .flat_map(|t| t.clips.iter())
        .find(|c| c.id == id)
        .unwrap()
        .flip
}

#[test]
fn flipping_sets_mirror_and_upside_down_in_one_undo_step() {
    let (mut p, a, b) = project();
    assert_eq!(flip_of(&p, &a), 0);
    assert_eq!(p.set_clips_flip(&[a.clone(), b.clone()], 1).unwrap(), 2);
    assert_eq!(flip_of(&p, &a), 1);
    assert_eq!(flip_of(&p, &b), 1);
    assert_eq!(p.set_clips_flip(std::slice::from_ref(&a), 3).unwrap(), 1);
    assert_eq!(flip_of(&p, &a), 3);
    // Same value again changes nothing.
    assert_eq!(p.set_clips_flip(std::slice::from_ref(&a), 3).unwrap(), 0);
    // Out of range bits are dropped.
    assert_eq!(p.set_clips_flip(std::slice::from_ref(&b), 6).unwrap(), 1);
    assert_eq!(flip_of(&p, &b), 2);
    p.undo().unwrap();
    assert_eq!(flip_of(&p, &b), 1);
    assert_eq!(p.set_clips_flip(std::slice::from_ref(&a), 0).unwrap(), 1);
    assert_eq!(flip_of(&p, &a), 0);
}

#[test]
fn a_split_clip_keeps_its_flip() {
    let (mut p, a, _) = project();
    p.set_clips_flip(std::slice::from_ref(&a), 2).unwrap();
    let right = p.split_clip(&a, Flicks::ONE_SECOND).unwrap();
    assert_eq!(flip_of(&p, &a), 2);
    assert_eq!(flip_of(&p, &right), 2);
}
