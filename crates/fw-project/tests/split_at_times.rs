use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};

fn s(x: f64) -> Flicks {
    Flicks::from_seconds_f64(x)
}

#[test]
fn splits_every_unlocked_clip_at_each_time_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "a.mp4".into(),
            duration: s(20.0),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.add_track(TrackKind::Audio, "A1").unwrap();
    let tracks_before = p.view().tracks.len();
    p.insert_clip(&v, &m, Flicks::ZERO, Flicks::ZERO, s(10.0))
        .unwrap();
    p.insert_clip(&a, &m, Flicks::ZERO, Flicks::ZERO, s(6.0))
        .unwrap();
    let (vi, ai) = (tracks_before - 2, tracks_before - 1);
    // 8 s only cuts the video; 12 s is past every clip; repeats count once.
    let cuts = p
        .split_at_times(&[s(8.0), s(3.0), s(12.0), s(3.0), Flicks::ZERO])
        .unwrap();
    assert_eq!(cuts, 3);
    let view = p.view();
    let starts = |i: usize| {
        view.tracks[i]
            .clips
            .iter()
            .map(|c| c.start)
            .collect::<Vec<_>>()
    };
    assert_eq!(starts(vi), vec![Flicks::ZERO, s(3.0), s(8.0)]);
    assert_eq!(starts(ai), vec![Flicks::ZERO, s(3.0)]);
    p.undo().unwrap();
    assert_eq!(p.view().tracks[vi].clips.len(), 1);
    assert_eq!(p.view().tracks[ai].clips.len(), 1);
    // Nothing under the times: no change, no undo step.
    assert_eq!(p.split_at_times(&[s(15.0)]).unwrap(), 0);
}
