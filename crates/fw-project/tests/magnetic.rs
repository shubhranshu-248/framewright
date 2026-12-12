use fw_project::{
    Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackFlags, TrackKind, magnetic_slot,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

/// V1 with clips a [0,2) b [2,5) c [7,8) (a gap before c) and V2 empty.
fn setup() -> (Project, [String; 3], String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "shot.mp4".into(),
            fingerprint: "fp".into(),
            duration: secs(60),
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let v2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let a = p.insert_clip(&v1, &m, secs(0), secs(0), secs(2)).unwrap();
    let b = p.insert_clip(&v1, &m, secs(2), secs(10), secs(3)).unwrap();
    let c = p.insert_clip(&v1, &m, secs(7), secs(20), secs(1)).unwrap();
    (p, [a, b, c], v1, v2)
}

fn starts(p: &Project, ids: &[String]) -> Vec<(String, i64)> {
    let v = p.view();
    ids.iter()
        .map(|id| {
            let (t, c) = v.clip(id).unwrap();
            (t.name.clone(), c.start.raw() / Flicks::ONE_SECOND.raw())
        })
        .collect()
}

#[test]
fn a_drop_inside_a_clip_snaps_to_its_nearer_edge() {
    let clips = [(secs(0), secs(2)), (secs(2), secs(6))];
    assert_eq!(magnetic_slot(&clips, secs(3)), secs(2));
    assert_eq!(magnetic_slot(&clips, secs(5)), secs(6));
    assert_eq!(magnetic_slot(&clips, secs(9)), secs(9));
    assert_eq!(magnetic_slot(&clips, secs(-1)), secs(0));
}

#[test]
fn moving_a_clip_earlier_inserts_it_and_pushes_the_rest() {
    let (mut p, [a, b, c], ..) = setup();
    // b to the very start: a moves after it; c keeps its place (b's gap closed, b's length added).
    assert_eq!(
        p.magnetic_move(&b, &p.view().tracks[0].id.clone(), secs(0))
            .unwrap(),
        secs(0)
    );
    assert_eq!(
        starts(&p, &[a.clone(), b.clone(), c.clone()]),
        vec![("V1".into(), 3), ("V1".into(), 0), ("V1".into(), 7)]
    );
    assert_eq!(p.undo().unwrap().as_deref(), Some("Move clip"));
    assert_eq!(
        starts(&p, &[a, b, c]),
        vec![("V1".into(), 0), ("V1".into(), 2), ("V1".into(), 7)]
    );
}

#[test]
fn moving_a_clip_later_closes_its_old_place() {
    let (mut p, [a, b, c], v1, _) = setup();
    // a dropped into the middle of c (now at 5..6 once a has left): nearer edge is c's end.
    p.magnetic_move(&a, &v1, secs(6)).unwrap();
    assert_eq!(
        starts(&p, &[a, b, c]),
        vec![("V1".into(), 6), ("V1".into(), 0), ("V1".into(), 5)]
    );
}

#[test]
fn moving_to_another_track_closes_up_here_and_makes_room_there() {
    let (mut p, [a, b, c], _, v2) = setup();
    p.magnetic_move(&b, &v2, secs(1)).unwrap();
    assert_eq!(
        starts(&p, &[a, b, c]),
        vec![("V1".into(), 0), ("V2".into(), 1), ("V1".into(), 4)]
    );
}

#[test]
fn ripple_delete_of_several_clips_closes_every_gap() {
    let (mut p, [a, b, c], ..) = setup();
    p.ripple_delete_clips(std::slice::from_ref(&a)).unwrap();
    assert_eq!(
        starts(&p, &[b.clone(), c.clone()]),
        vec![("V1".into(), 0), ("V1".into(), 5)]
    );
    p.undo().unwrap();
    p.ripple_delete_clips(&[a.clone(), b.clone()]).unwrap();
    assert_eq!(starts(&p, std::slice::from_ref(&c)), vec![("V1".into(), 2)]);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Ripple delete clips"));
    assert_eq!(
        p.ripple_delete_clips(&[a, "x".into()]),
        Err(ProjectError::UnknownClip("x".into()))
    );
}

#[test]
fn a_locked_track_refuses_without_changing_anything() {
    let (mut p, [a, b, c], v1, _) = setup();
    p.set_track_flags(
        &v1,
        TrackFlags {
            locked: true,
            ..TrackFlags::default()
        },
    )
    .unwrap();
    assert!(matches!(
        p.magnetic_move(&a, &v1, secs(7)),
        Err(ProjectError::TrackLocked(_))
    ));
    assert!(matches!(
        p.ripple_delete_clips(std::slice::from_ref(&a)),
        Err(ProjectError::TrackLocked(_))
    ));
    assert_eq!(
        starts(&p, &[a, b, c]),
        vec![("V1".into(), 0), ("V1".into(), 2), ("V1".into(), 7)]
    );
}
