use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

#[test]
fn voice_is_saved_split_checked_and_undone() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 4)
        .unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.voice, "");
    p.set_clip_voice(&c, "robot").unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.voice, "robot");
    let right = p.split_clip(&c, Flicks::ONE_SECOND * 2).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.voice, "robot");
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view().clip(&right).unwrap().1.voice, "robot");
    p.undo().unwrap();
    p.undo().unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.voice, "");
    p.set_clip_voice(&c, "deep").unwrap();
    p.set_clip_voice(&c, "").unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.voice, "");
    assert!(p.set_clip_voice(&c, "alien").is_err());
    assert!(p.set_clip_voice("nope", "deep").is_err());
}
