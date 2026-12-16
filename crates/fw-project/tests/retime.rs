use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn setup() -> (Project, String, Vec<String>) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let s = Flicks::ONE_SECOND;
    let a = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, s * 3)
        .unwrap();
    let b = p.insert_clip(&t, &m, s * 3, s, s * 3).unwrap();
    let c = p.insert_clip(&t, &m, s * 6, s * 2, s * 3).unwrap();
    (p, t, vec![a, b, c])
}

#[test]
fn retimes_clips_together_in_one_step() {
    let (mut p, _, ids) = setup();
    let h = Flicks::ONE_SECOND / 2;
    let items = vec![
        (ids[0].clone(), Flicks::ZERO, h),
        (ids[1].clone(), h, h * 2),
        (ids[2].clone(), h * 3, h),
    ];
    p.retime_clips(&items, "Cut to the beat").unwrap();
    let v = p.view();
    let got: Vec<(Flicks, Flicks, Flicks)> = ids
        .iter()
        .map(|id| {
            let c = v.clip(id).unwrap().1;
            (c.start, c.duration, c.source_in)
        })
        .collect();
    assert_eq!(got[0], (Flicks::ZERO, h, Flicks::ZERO));
    assert_eq!(got[1], (h, h * 2, Flicks::ONE_SECOND));
    assert_eq!(got[2], (h * 3, h, Flicks::ONE_SECOND * 2));
    p.undo().unwrap();
    assert_eq!(
        p.view().clip(&ids[2]).unwrap().1.start,
        Flicks::ONE_SECOND * 6
    );
}

#[test]
fn refuses_overlaps_and_lengths_past_the_media() {
    let (mut p, _, ids) = setup();
    let s = Flicks::ONE_SECOND;
    // Only the first clip grows, into the second.
    let err = p.retime_clips(&[(ids[0].clone(), Flicks::ZERO, s * 4)], "x");
    assert_eq!(err, Err(ProjectError::Overlap(ids[1].clone())));
    // The third clip starts 2 s into a 10 s file: 9 s is too long.
    let err = p.retime_clips(&[(ids[2].clone(), s * 6, s * 9)], "x");
    assert_eq!(err, Err(ProjectError::OutsideSource));
    assert_eq!(p.view().clip(&ids[0]).unwrap().1.duration, s * 3);
}
