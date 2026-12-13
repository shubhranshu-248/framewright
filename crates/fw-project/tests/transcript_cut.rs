use fw_project::{
    Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TitleStyle, TrackKind,
};

fn ms(n: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() / 1000 * n)
}

/// V1: talk [0,10 s); a caption track with one caption [1,4 s) "a b\nc".
fn setup() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "talk.mp4".into(),
            fingerprint: "fp".into(),
            duration: ms(60_000),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    p.insert_clip(&v1, &m, ms(0), ms(0), ms(10_000)).unwrap();
    let cues = vec![(
        ms(1000),
        ms(3000),
        "a b\nc".to_string(),
        vec![(0, 500), (1000, 1500), (2000, 2500)],
    )];
    let caps = p
        .import_captions("Captions", &cues, &TitleStyle::default())
        .unwrap();
    (p, v1, caps)
}

fn layout(p: &Project, track: &str) -> Vec<(i64, i64)> {
    p.view()
        .track(track)
        .unwrap()
        .clips
        .iter()
        .map(|c| (c.start.raw() / ms(1).raw(), c.duration.raw() / ms(1).raw()))
        .collect()
}

fn caption(p: &Project, track: &str) -> TitleStyle {
    p.view().track(track).unwrap().clips[0]
        .title
        .clone()
        .unwrap()
}

#[test]
fn captions_keep_their_word_times() {
    let (p, _, caps) = setup();
    let t = caption(&p, &caps);
    assert_eq!(t.words, vec![(0, 500), (1000, 1500), (2000, 2500)]);
    assert_eq!(t.text, "a b\nc");
}

#[test]
fn restyling_a_caption_track_keeps_each_captions_words() {
    let (mut p, _, caps) = setup();
    let id = p.view().track(&caps).unwrap().clips[0].id.clone();
    let look = TitleStyle {
        animation: "karaoke".into(),
        ..TitleStyle::default()
    };
    p.restyle_titles_like(&id, &look).unwrap();
    let t = caption(&p, &caps);
    assert_eq!(t.animation, "karaoke");
    assert_eq!(t.words.len(), 3);
}

#[test]
fn bad_word_times_are_refused() {
    let (mut p, _, _) = setup();
    let backwards = vec![(
        ms(0),
        ms(1000),
        "x y".to_string(),
        vec![(500, 600), (100, 200)],
    )];
    assert_eq!(
        p.import_captions("C", &backwards, &TitleStyle::default()),
        Err(ProjectError::InvalidTitle)
    );
    let inside_out = vec![(ms(0), ms(1000), "x".to_string(), vec![(600, 500)])];
    assert_eq!(
        p.import_captions("C", &inside_out, &TitleStyle::default()),
        Err(ProjectError::InvalidTitle)
    );
}

#[test]
fn cutting_a_word_closes_up_the_picture_and_the_caption() {
    let (mut p, v1, caps) = setup();
    // "b" is said 2.0-2.5 s; cut 2.0-2.6 s.
    let removed = p
        .remove_ranges(&[(ms(2000), ms(2600))], "Cut words")
        .unwrap();
    assert_eq!(removed, ms(600));
    assert_eq!(layout(&p, &v1), vec![(0, 2000), (2000, 7400)]);
    assert_eq!(layout(&p, &caps), vec![(1000, 2400)]);
    let t = caption(&p, &caps);
    assert_eq!(t.text, "a\nc");
    assert_eq!(t.words, vec![(0, 500), (1400, 1900)]);
    // One undo step brings it all back.
    p.undo().unwrap();
    assert_eq!(layout(&p, &v1), vec![(0, 10_000)]);
    assert_eq!(caption(&p, &caps).text, "a b\nc");
}

#[test]
fn several_cuts_merge_and_land_in_one_step() {
    let (mut p, v1, caps) = setup();
    let removed = p
        .remove_ranges(
            &[
                (ms(3000), ms(3600)),
                (ms(1000), ms(1500)),
                (ms(3500), ms(3700)),
            ],
            "Remove filler words",
        )
        .unwrap();
    assert_eq!(removed, ms(1200));
    assert_eq!(layout(&p, &v1).iter().map(|c| c.1).sum::<i64>(), 8800);
    let t = caption(&p, &caps);
    assert_eq!(t.text, "b");
    // The pause before "b" stays: it is said half a second in.
    assert_eq!(t.words, vec![(500, 1000)]);
    assert_eq!(layout(&p, &caps), vec![(1000, 1800)]);
    p.undo().unwrap();
    assert_eq!(layout(&p, &v1), vec![(0, 10_000)]);
}

#[test]
fn a_caption_with_every_word_cut_goes() {
    let (mut p, _, caps) = setup();
    p.remove_ranges(&[(ms(900), ms(4100))], "Cut words")
        .unwrap();
    assert!(p.view().track(&caps).unwrap().clips.is_empty());
}

#[test]
fn empty_or_backwards_ranges_are_refused() {
    let (mut p, _, _) = setup();
    assert_eq!(p.remove_ranges(&[], "x"), Err(ProjectError::EmptyClip));
    assert_eq!(
        p.remove_ranges(&[(ms(5), ms(1))], "x"),
        Err(ProjectError::EmptyClip)
    );
}
