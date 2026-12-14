use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn s(x: i64) -> Flicks {
    Flicks::ONE_SECOND * x
}

fn song(p: &mut Project) -> (String, String, String) {
    let m = p
        .add_media(&MediaInfo {
            name: "song.wav".into(),
            fingerprint: "fp".into(),
            duration: s(20),
            has_video: false,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Audio, "A1").unwrap();
    let c = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, s(10))
        .unwrap();
    (m, t, c)
}

#[test]
fn shortens_and_lengthens_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let (_, t, c) = song(&mut p);
    p.set_clip_volume(&c, -300).unwrap();
    let fade = Flicks(Flicks::ONE_SECOND.0 / 50);
    let ids = p
        .remix_clip(
            &c,
            &[(Flicks::ZERO, s(4)), (s(6), s(4))],
            fade,
            s(1),
            "Fit music",
        )
        .unwrap();
    assert_eq!(ids.len(), 2);
    assert_eq!(ids[0], c);
    let v = p.view();
    let track = v.tracks.iter().find(|x| x.id == t).unwrap();
    let got: Vec<_> = track
        .clips
        .iter()
        .map(|x| {
            (
                x.start,
                x.source_in,
                x.duration,
                x.fade_in,
                x.fade_out,
                x.volume_mb,
            )
        })
        .collect();
    assert_eq!(
        got,
        vec![
            (Flicks::ZERO, Flicks::ZERO, s(4), Flicks::ZERO, fade, -300),
            (s(4), s(6), s(4), fade, s(1), -300),
        ]
    );
    p.undo().unwrap();
    let v = p.view();
    let track = v.tracks.iter().find(|x| x.id == t).unwrap();
    assert_eq!(track.clips.len(), 1);
    assert_eq!(track.clips[0].duration, s(10));

    // Longer: play 0-6 s, then 2-10 s again.
    let ids = p
        .remix_clip(
            &c,
            &[(Flicks::ZERO, s(6)), (s(2), s(8))],
            fade,
            s(1),
            "Fit music",
        )
        .unwrap();
    let v = p.view();
    let last = v.clip(&ids[1]).unwrap().1;
    assert_eq!(
        (last.start, last.source_in, last.duration),
        (s(6), s(2), s(8))
    );
}

#[test]
fn will_not_run_into_the_next_clip() {
    let mut p = Project::new(&ProjectSettings::default());
    let (m, t, c) = song(&mut p);
    p.insert_clip(&t, &m, s(12), Flicks::ZERO, s(2)).unwrap();
    assert!(
        p.remix_clip(
            &c,
            &[(Flicks::ZERO, s(8)), (s(2), s(8))],
            Flicks::ZERO,
            Flicks::ZERO,
            "x"
        )
        .is_err()
    );
    assert_eq!(p.view().clip(&c).unwrap().1.duration, s(10));
    assert!(
        p.remix_clip(&c, &[], Flicks::ZERO, Flicks::ZERO, "x")
            .is_err()
    );
}
