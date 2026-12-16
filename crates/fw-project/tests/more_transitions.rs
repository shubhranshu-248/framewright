use fw_project::{DISSOLVE_KINDS, Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

#[test]
fn whip_spin_and_blur_transitions_are_kept() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "fp-a".into(),
            duration: Flicks(Flicks::ONE_SECOND.raw() * 60),
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_clip(&v1, &m, Flicks(0), Flicks(0), Flicks::ONE_SECOND)
        .unwrap();
    for kind in [
        "whip-left",
        "whip-right",
        "whip-up",
        "whip-down",
        "spin",
        "blur",
        "zoom-out",
        "glitch",
        "iris",
        "flash",
        "pixelate",
        "door",
        "box",
        "diamond",
        "heart",
    ] {
        assert!(DISSOLVE_KINDS.contains(&kind), "{kind}");
        p.set_dissolve_kind(&a, kind).unwrap();
        let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
        assert_eq!(reopened.view().clip(&a).unwrap().1.dissolve_kind, kind);
    }
    assert!(p.set_dissolve_kind(&a, "whip").is_err());
}
