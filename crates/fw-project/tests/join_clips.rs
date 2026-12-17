use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn setup() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "talk.mp4".into(),
            duration: secs(60.0),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    (p, v1, m)
}

#[test]
fn joins_a_split_back_into_one_clip() {
    let (mut p, v1, m) = setup();
    let a = p
        .insert_clip(&v1, &m, secs(1.0), secs(2.0), secs(6.0))
        .unwrap();
    let b = p.split_clip(&a, secs(4.0)).unwrap();
    assert_eq!(p.join_clip(&a).unwrap(), a);
    let view = p.view();
    let t = &view.tracks[0];
    assert_eq!(t.clips.len(), 1);
    let c = &t.clips[0];
    assert_eq!(
        (c.id.as_str(), c.start, c.duration, c.source_in),
        (a.as_str(), secs(1.0), secs(6.0), secs(2.0))
    );
    assert!(view.clip(&b).is_none());
    // One undo step brings the cut back.
    p.undo().unwrap();
    assert_eq!(p.view().tracks[0].clips.len(), 2);
}

#[test]
fn joins_at_a_changed_speed_too() {
    let (mut p, v1, m) = setup();
    let a = p
        .insert_clip(&v1, &m, Flicks::ZERO, Flicks::ZERO, secs(8.0))
        .unwrap();
    p.set_clip_speed(&a, 2000).unwrap();
    p.split_clip(&a, secs(1.0)).unwrap();
    p.join_clip(&a).unwrap();
    let view = p.view();
    assert_eq!(view.tracks[0].clips.len(), 1);
    assert_eq!(view.tracks[0].clips[0].duration, secs(4.0));
}

#[test]
fn refuses_clips_that_are_not_one_cut_apart() {
    let (mut p, v1, m) = setup();
    let a = p
        .insert_clip(&v1, &m, Flicks::ZERO, Flicks::ZERO, secs(3.0))
        .unwrap();
    // Touching, same file, but its media jumps ahead: a real edit.
    p.insert_clip(&v1, &m, secs(3.0), secs(10.0), secs(3.0))
        .unwrap();
    assert!(matches!(p.join_clip(&a), Err(ProjectError::CannotJoin)));
    // Nothing after the last clip.
    let last = p.view().tracks[0].clips[1].id.clone();
    assert!(matches!(p.join_clip(&last), Err(ProjectError::CannotJoin)));
}
