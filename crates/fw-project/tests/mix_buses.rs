use fw_project::{
    MIX_BUSES_MAX, Project, ProjectError, ProjectSettings, TrackFx, TrackKind, TrackRouting,
};

fn routing(out: &str, send: &str, send_mb: i32) -> TrackRouting {
    TrackRouting {
        out: out.to_string(),
        send: send.to_string(),
        send_mb,
    }
}

#[test]
fn buses_are_added_set_and_saved() {
    let mut p = Project::new(&ProjectSettings::default());
    let dx = p.add_mix_bus(" Dialogue ").unwrap();
    let fx = p.add_mix_bus("Reverb").unwrap();
    let v = p.view();
    assert_eq!(v.mix_buses.len(), 2);
    assert_eq!(v.mix_buses[0].id, dx);
    assert_eq!(v.mix_buses[0].name, "Dialogue");
    assert_eq!(v.mix_buses[0].volume_mb, 0);
    assert!(!v.mix_buses[0].muted);

    p.set_mix_bus(&fx, "Room", -600, true).unwrap();
    let eq = TrackFx {
        eq_high: 300,
        reverb: true,
        ..TrackFx::default()
    };
    p.set_mix_bus_fx(&fx, &eq).unwrap();
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    let b = reopened.view().mix_buses[1].clone();
    assert_eq!(
        (b.name.as_str(), b.volume_mb, b.muted),
        ("Room", -600, true)
    );
    assert_eq!(b.fx, eq);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Bus EQ"));
    assert_eq!(p.view().mix_buses[1].fx, TrackFx::default());
}

#[test]
fn bad_buses_are_refused() {
    let mut p = Project::new(&ProjectSettings::default());
    assert!(matches!(p.add_mix_bus("  "), Err(ProjectError::InvalidBus)));
    let b = p.add_mix_bus("Music").unwrap();
    assert!(matches!(
        p.set_mix_bus(&b, "Music", 99_999, false),
        Err(ProjectError::InvalidVolume(_))
    ));
    assert!(matches!(
        p.set_mix_bus("nope", "X", 0, false),
        Err(ProjectError::UnknownBus(_))
    ));
    for i in 1..MIX_BUSES_MAX {
        p.add_mix_bus(&format!("B{i}")).unwrap();
    }
    assert!(matches!(
        p.add_mix_bus("One more"),
        Err(ProjectError::InvalidBus)
    ));
}

#[test]
fn tracks_route_to_buses_and_sends() {
    let mut p = Project::new(&ProjectSettings::default());
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    let dx = p.add_mix_bus("Dialogue").unwrap();
    let verb = p.add_mix_bus("Reverb").unwrap();
    assert_eq!(
        p.view().track(&a1).unwrap().routing,
        TrackRouting::default()
    );

    p.route_track(&a1, &routing(&dx, &verb, -1200)).unwrap();
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(
        reopened.view().track(&a1).unwrap().routing,
        routing(&dx, &verb, -1200)
    );

    assert!(matches!(
        p.route_track(&a1, &routing(&dx, &dx, 0)),
        Err(ProjectError::SendToOwnBus)
    ));
    assert!(matches!(
        p.route_track(&a1, &routing("gone", "", 0)),
        Err(ProjectError::UnknownBus(_))
    ));
    assert!(matches!(
        p.route_track("nope", &routing("", "", 0)),
        Err(ProjectError::UnknownTrack(_))
    ));
    assert_eq!(
        p.view().track(&a1).unwrap().routing,
        routing(&dx, &verb, -1200)
    );
}

#[test]
fn deleting_a_bus_sends_its_tracks_to_the_master_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    let dx = p.add_mix_bus("Dialogue").unwrap();
    let verb = p.add_mix_bus("Reverb").unwrap();
    p.route_track(&a1, &routing(&dx, &verb, -600)).unwrap();

    p.delete_mix_bus(&dx).unwrap();
    let v = p.view();
    assert_eq!(v.mix_buses.len(), 1);
    assert_eq!(v.track(&a1).unwrap().routing, routing("", &verb, -600));

    assert_eq!(p.undo().unwrap().as_deref(), Some("Delete bus"));
    let v = p.view();
    assert_eq!(v.mix_buses.len(), 2);
    assert_eq!(v.track(&a1).unwrap().routing, routing(&dx, &verb, -600));
}
