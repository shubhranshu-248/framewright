use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn project() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "walk.mp4".into(),
            fingerprint: "fp-walk".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let v2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let clip = p
        .insert_clip(&v1, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 6)
        .unwrap();
    let title = p
        .insert_title(&v2, Flicks::ZERO, Flicks::ONE_SECOND * 2, "Hi")
        .unwrap();
    (p, clip, title)
}

#[test]
fn clips_step_to_a_stop_motion_rate_and_back() {
    let (mut p, clip, title) = project();
    assert_eq!(p.view().clip(&clip).unwrap().1.stop_fps, 0);
    let n = p
        .set_clips_stop_motion(&[clip.clone(), title.clone()], 8)
        .unwrap();
    // Titles are skipped.
    assert_eq!(n, 1);
    assert_eq!(p.view().clip(&clip).unwrap().1.stop_fps, 8);
    assert_eq!(p.view().clip(&title).unwrap().1.stop_fps, 0);
    // Setting the same rate again changes nothing.
    assert_eq!(
        p.set_clips_stop_motion(std::slice::from_ref(&clip), 8)
            .unwrap(),
        0
    );
    p.undo().unwrap();
    assert_eq!(p.view().clip(&clip).unwrap().1.stop_fps, 0);
    p.redo().unwrap();
    assert_eq!(p.view().clip(&clip).unwrap().1.stop_fps, 8);
    assert_eq!(
        p.set_clips_stop_motion(std::slice::from_ref(&clip), 0)
            .unwrap(),
        1
    );
    assert_eq!(p.view().clip(&clip).unwrap().1.stop_fps, 0);
}

#[test]
fn only_the_listed_rates_are_allowed() {
    let (mut p, clip, _) = project();
    assert!(matches!(
        p.set_clips_stop_motion(std::slice::from_ref(&clip), 10),
        Err(ProjectError::InvalidStopMotion(10))
    ));
    assert_eq!(p.view().clip(&clip).unwrap().1.stop_fps, 0);
}

#[test]
fn both_halves_of_a_cut_keep_stepping() {
    let (mut p, clip, _) = project();
    p.set_clips_stop_motion(std::slice::from_ref(&clip), 12)
        .unwrap();
    let right = p.split_clip(&clip, Flicks::ONE_SECOND * 3).unwrap();
    assert_eq!(p.view().clip(&clip).unwrap().1.stop_fps, 12);
    assert_eq!(p.view().clip(&right).unwrap().1.stop_fps, 12);
}
