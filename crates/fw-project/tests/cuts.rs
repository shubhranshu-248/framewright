use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn setup() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "fp-talk".into(),
            duration: secs(60),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    (p, m, t)
}

#[test]
fn cutting_pauses_closes_the_gaps_in_one_step() {
    let (mut p, m, t) = setup();
    // A 10 s clip playing 20..30 s of the file, then another clip at 10 s.
    let a = p.insert_clip(&t, &m, secs(0), secs(20), secs(10)).unwrap();
    let b = p.insert_clip(&t, &m, secs(10), secs(40), secs(5)).unwrap();
    // Pauses at 2..3 s and 6..8 s (given out of order, one overlapping the
    // clip's end is clamped; one outside is ignored).
    let removed = p
        .cut_ranges(
            &a,
            &[
                (secs(6), secs(8)),
                (secs(2), secs(3)),
                (secs(9), secs(12)),
                (secs(30), secs(31)),
            ],
        )
        .unwrap();
    assert_eq!(removed, secs(4));
    let v = p.view();
    let parts: Vec<_> = v
        .track(&t)
        .unwrap()
        .clips
        .iter()
        .map(|c| (c.start, c.source_in, c.duration))
        .collect();
    assert_eq!(
        parts,
        vec![
            (secs(0), secs(20), secs(2)),
            (secs(2), secs(23), secs(3)),
            (secs(5), secs(28), secs(1)),
            (secs(6), secs(40), secs(5)),
        ]
    );
    assert_eq!(v.clip(&b).unwrap().1.start, secs(6));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Remove pauses"));
    assert_eq!(p.view().track(&t).unwrap().clips.len(), 2);
    // A pause at the very start removes the head.
    p.cut_ranges(&a, &[(secs(0), secs(1))]).unwrap();
    let v = p.view();
    let first = &v.track(&t).unwrap().clips[0];
    assert_eq!(
        (first.start, first.source_in, first.duration),
        (secs(0), secs(21), secs(9))
    );
    // Nothing inside, or everything, is refused.
    assert_eq!(
        p.cut_ranges(&b, &[(secs(30), secs(31))]),
        Err(ProjectError::SplitOutside)
    );
    assert_eq!(
        p.cut_ranges(&b, &[(secs(0), secs(60))]),
        Err(ProjectError::SplitOutside)
    );
}
