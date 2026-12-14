use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn ms(v: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() / 1000 * v)
}

fn talk() -> (Project, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "fp-talk".into(),
            duration: ms(60_000),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.insert_clip(&t, &m, ms(0), ms(0), ms(10_000)).unwrap();
    let b = p
        .insert_clip(&t, &m, ms(10_000), ms(20_000), ms(2_000))
        .unwrap();
    (p, t, a, b)
}

#[test]
fn pauses_play_faster_and_later_clips_move_up() {
    let (mut p, t, a, b) = talk();
    let saved = p
        .speed_up_ranges(
            &a,
            &[(ms(6_000), ms(7_000)), (ms(2_000), ms(4_000))],
            4000,
            "Speed up pauses",
        )
        .unwrap();
    assert_eq!(saved, ms(1_500 + 750));
    let view = p.view();
    let track = view.tracks.iter().find(|x| x.id == t).unwrap();
    let parts: Vec<_> = track
        .clips
        .iter()
        .map(|c| (c.start, c.duration, c.source_in, c.speed))
        .collect();
    assert_eq!(
        parts,
        vec![
            (ms(0), ms(2_000), ms(0), 1000),
            (ms(2_000), ms(500), ms(2_000), 4000),
            (ms(2_500), ms(2_000), ms(4_000), 1000),
            (ms(4_500), ms(250), ms(6_000), 4000),
            (ms(4_750), ms(3_000), ms(7_000), 1000),
            (ms(7_750), ms(2_000), ms(20_000), 1000),
        ]
    );
    assert_eq!(track.clips[0].id, a);
    assert_eq!(track.clips[5].id, b);
    assert_eq!(
        p.history().last().map(String::as_str),
        Some("Speed up pauses")
    );
    p.undo().unwrap();
    assert_eq!(p.view().tracks[0].clips.len(), 2);
}

#[test]
fn a_pause_at_the_start_and_end_and_bad_speeds() {
    let (mut p, _t, a, _b) = talk();
    assert!(matches!(
        p.speed_up_ranges(&a, &[(ms(0), ms(1_000))], 1000, "x"),
        Err(ProjectError::InvalidSpeed)
    ));
    assert!(matches!(
        p.speed_up_ranges(&a, &[(ms(20_000), ms(21_000))], 2000, "x"),
        Err(ProjectError::SplitOutside)
    ));
    let saved = p
        .speed_up_ranges(
            &a,
            &[(ms(0), ms(1_000)), (ms(9_000), ms(10_000))],
            2000,
            "x",
        )
        .unwrap();
    assert_eq!(saved, ms(1_000));
    let c = &p.view().tracks[0].clips;
    assert_eq!(c.len(), 4);
    assert_eq!(
        (c[0].id.as_str(), c[0].duration, c[0].speed),
        (a.as_str(), ms(500), 2000)
    );
    assert_eq!(
        (c[2].start, c[2].duration, c[2].speed),
        (ms(8_500), ms(500), 2000)
    );
    assert_eq!(c[3].start, ms(9_000));
}
