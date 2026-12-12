use fw_project::{Project, ProjectSettings, TrackFx, TrackKind};

#[test]
fn de_esser_reverb_and_limiter_are_saved_and_undone() {
    let mut p = Project::new(&ProjectSettings::default());
    let t = p.add_track(TrackKind::Audio, "A1").unwrap();
    let fx = TrackFx {
        de_ess: true,
        reverb: true,
        limiter: true,
        ..TrackFx::default()
    };
    p.set_track_fx(&t, &fx).unwrap();
    assert_eq!(p.view().track(&t).unwrap().fx, fx);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view().track(&t).unwrap().fx, fx);
    let only_limiter = TrackFx {
        limiter: true,
        ..TrackFx::default()
    };
    p.set_track_fx(&t, &only_limiter).unwrap();
    assert_eq!(p.view().track(&t).unwrap().fx, only_limiter);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Track EQ"));
    assert_eq!(p.view().track(&t).unwrap().fx, fx);
}
