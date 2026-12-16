use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

#[test]
fn monster_echo_and_cave_voices_are_kept() {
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
    for voice in ["monster", "echo", "cave"] {
        p.set_clip_voice(&c, voice).unwrap();
        let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
        assert_eq!(reopened.view().clip(&c).unwrap().1.voice, voice);
    }
}
