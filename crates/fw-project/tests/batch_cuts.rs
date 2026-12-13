use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};
use std::time::Instant;

fn ms(v: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() / 1000 * v)
}

fn long_talk() -> (Project, String, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "fp-talk".into(),
            duration: ms(3_600_000),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    // A 20 minute talk, then an outro clip after it.
    let a = p.insert_clip(&t, &m, ms(0), ms(0), ms(1_200_000)).unwrap();
    p.insert_clip(&t, &m, ms(1_200_000), ms(0), ms(10_000))
        .unwrap();
    (p, m, t, a)
}

#[test]
fn hundreds_of_pauses_cut_in_one_quick_step() {
    let (mut p, _m, t, a) = long_talk();
    // A 300 ms pause every 2 s: 600 pauses.
    let pauses: Vec<(Flicks, Flicks)> = (0..600)
        .map(|k| (ms(2_000 * k + 1_000), ms(2_000 * k + 1_300)))
        .collect();
    let clock = Instant::now();
    let removed = p.cut_ranges(&a, &pauses).unwrap();
    let took = clock.elapsed();
    assert_eq!(removed, ms(180_000));

    let view = p.view();
    let track = view.track(&t).unwrap();
    // 601 pieces of the talk plus the outro, packed with no gaps.
    assert_eq!(track.clips.len(), 602);
    let mut at = Flicks::ZERO;
    for c in &track.clips {
        assert_eq!(c.start, at, "gap before {}", c.id);
        at = c.end();
    }
    assert_eq!(at, ms(1_200_000 - 180_000 + 10_000));
    // The first piece keeps the clip's id; the source follows the cuts.
    assert_eq!(track.clips[0].id, a);
    assert_eq!(track.clips[1].source_in, ms(1_300));
    // One undo step puts it all back.
    p.undo().unwrap();
    assert_eq!(p.view().track(&t).unwrap().clips.len(), 2);
    // Well under a second even in a debug build.
    assert!(took.as_secs_f64() < 5.0, "took {took:?}");
    eprintln!("600 pauses cut in {took:?}");
}
