use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

/// V1: a [0,10) and b [10,15), each with its detached sound on A1.
fn setup() -> (Project, [String; 4]) {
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
    p.add_track(TrackKind::Audio, "A1").unwrap();
    let a = p
        .insert_clip(&v1, &m, secs(0.0), secs(0.0), secs(10.0))
        .unwrap();
    let b = p
        .insert_clip(&v1, &m, secs(10.0), secs(30.0), secs(5.0))
        .unwrap();
    let sa = p.detach_audio(&a).unwrap();
    let sb = p.detach_audio(&b).unwrap();
    (p, [a, b, sa, sb])
}

/// Each track's clips as (start, duration, source in) in seconds, with link ids.
fn layout(p: &Project) -> Vec<Vec<(f64, f64, f64, String)>> {
    p.view()
        .tracks
        .iter()
        .map(|t| {
            let mut cs: Vec<_> = t
                .clips
                .iter()
                .map(|c| {
                    (
                        c.start.to_seconds_f64(),
                        c.duration.to_seconds_f64(),
                        c.source_in.to_seconds_f64(),
                        c.link.clone(),
                    )
                })
                .collect();
            cs.sort_by(|x, y| x.0.total_cmp(&y.0));
            cs
        })
        .collect()
}

#[test]
fn removing_pauses_cuts_the_linked_sound_too_and_pairs_the_pieces() {
    for from_sound in [false, true] {
        let (mut p, [a, _b, sa, _sb]) = setup();
        let which = if from_sound { &sa } else { &a };
        let removed = p
            .cut_ranges(which, &[(secs(2.0), secs(3.0)), (secs(5.0), secs(6.0))])
            .unwrap();
        assert_eq!(removed, secs(2.0));
        let l = layout(&p);
        let times = |row: &Vec<(f64, f64, f64, String)>| {
            row.iter().map(|c| (c.0, c.1, c.2)).collect::<Vec<_>>()
        };
        let want = vec![
            (0.0, 2.0, 0.0),
            (2.0, 2.0, 3.0),
            (4.0, 4.0, 6.0),
            (8.0, 5.0, 30.0),
        ];
        assert_eq!(times(&l[0]), want);
        assert_eq!(times(&l[1]), want);
        for k in 0..4 {
            assert!(!l[0][k].3.is_empty());
            assert_eq!(l[0][k].3, l[1][k].3, "piece {k} pairs up");
        }
        assert_ne!(l[0][1].3, l[0][2].3);
        assert_eq!(p.undo().unwrap().as_deref(), Some("Remove pauses"));
        assert_eq!(layout(&p)[1].len(), 2);
    }
}
