use fw_project::{
    ChromaKey, ClipCurves, ClipEffects, ClipMask, Flicks, Grade, Level, LevelKey, MediaInfo,
    Project, ProjectError, ProjectSettings, TrackFlags, TrackFx, TrackKind, Transform, TrimEdge,
};
use proptest::prelude::*;

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn clip_media(name: &str, len: i64) -> MediaInfo {
    MediaInfo {
        name: name.to_string(),
        fingerprint: format!("fp-{name}"),
        duration: secs(len),
        has_video: true,
        has_audio: true,
        still: false,
    }
}

/// A project with one 60 s clip file and one video track.
fn setup() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p.add_media(&clip_media("interview.mp4", 60)).unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    (p, m, t)
}

#[test]
fn inserts_and_reads_back_clips_in_time_order() {
    let (mut p, m, t) = setup();
    let b = p.insert_clip(&t, &m, secs(10), secs(0), secs(5)).unwrap();
    let a = p.insert_clip(&t, &m, secs(0), secs(20), secs(4)).unwrap();
    let v = p.view();
    let ids: Vec<_> = v
        .track(&t)
        .unwrap()
        .clips
        .iter()
        .map(|c| c.id.clone())
        .collect();
    assert_eq!(ids, vec![a, b]);
    assert_eq!(v.settings, ProjectSettings::default());
}

#[test]
fn refuses_overlaps_and_out_of_source_ranges() {
    let (mut p, m, t) = setup();
    let first = p.insert_clip(&t, &m, secs(0), secs(0), secs(10)).unwrap();
    assert_eq!(
        p.insert_clip(&t, &m, secs(9), secs(0), secs(5)),
        Err(ProjectError::Overlap(first.clone()))
    );
    // Touching end to start is fine.
    p.insert_clip(&t, &m, secs(10), secs(0), secs(5)).unwrap();
    assert_eq!(
        p.insert_clip(&t, &m, secs(30), secs(58), secs(5)),
        Err(ProjectError::OutsideSource)
    );
    assert_eq!(
        p.insert_clip(&t, &m, secs(30), secs(0), Flicks::ZERO),
        Err(ProjectError::EmptyClip)
    );
    assert_eq!(
        p.move_clip(&first, &t, Flicks(-1)),
        Err(ProjectError::NegativeStart)
    );
}

#[test]
fn refuses_audio_only_media_on_a_video_track() {
    let (mut p, _, t) = setup();
    let mut music = clip_media("music.wav", 30);
    music.has_video = false;
    let m = p.add_media(&music).unwrap();
    assert!(matches!(
        p.insert_clip(&t, &m, secs(0), secs(0), secs(5)),
        Err(ProjectError::WrongTrackKind(..))
    ));
    let a = p.add_track(TrackKind::Audio, "A1").unwrap();
    p.insert_clip(&a, &m, secs(0), secs(0), secs(5)).unwrap();
}

#[test]
fn head_trim_moves_start_and_source_together() {
    let (mut p, m, t) = setup();
    let c = p.insert_clip(&t, &m, secs(5), secs(10), secs(10)).unwrap();
    p.trim_clip(&c, TrimEdge::Head, secs(2)).unwrap();
    let v = p.view();
    let (_, clip) = v.clip(&c).unwrap();
    assert_eq!(
        (clip.start, clip.source_in, clip.duration),
        (secs(7), secs(12), secs(8))
    );
    // The frame that was at 7 s on the timeline still shows source 12 s.
    p.trim_clip(&c, TrimEdge::Tail, secs(-3)).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.duration, secs(5));
}

#[test]
fn ripple_delete_closes_the_gap_on_that_track_only() {
    let (mut p, m, t) = setup();
    let t2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let b = p.insert_clip(&t, &m, secs(4), secs(0), secs(6)).unwrap();
    let other = p.insert_clip(&t2, &m, secs(20), secs(0), secs(2)).unwrap();
    p.ripple_delete(&a).unwrap();
    let v = p.view();
    assert_eq!(v.clip(&b).unwrap().1.start, secs(0));
    assert_eq!(v.clip(&other).unwrap().1.start, secs(20));
}

#[test]
fn undo_and_redo_walk_the_named_history() {
    let (mut p, m, t) = setup();
    let base = p.view();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    p.move_clip(&c, &t, secs(3)).unwrap();
    let edited = p.view();
    assert_eq!(p.history().last().map(String::as_str), Some("Move clip"));

    assert_eq!(p.undo().unwrap().as_deref(), Some("Move clip"));
    assert_eq!(p.view().clip(&c).unwrap().1.start, secs(0));
    p.undo().unwrap();
    // Back to just after setup (import and track are undoable too).
    assert_eq!(p.view().tracks[0].clips.len(), base.tracks[0].clips.len());

    p.redo().unwrap();
    p.redo().unwrap();
    assert_eq!(p.view(), edited);
}

#[test]
fn saves_and_opens_projects_and_refuses_newer_or_foreign_files() {
    let (mut p, m, t) = setup();
    p.insert_clip(&t, &m, secs(1), secs(0), secs(4)).unwrap();
    let bytes = p.to_bytes().unwrap();
    let q = Project::from_bytes(&bytes).unwrap();
    assert_eq!(q.view(), p.view());

    let mut newer = bytes.clone();
    newer[4..12].copy_from_slice(&99i64.to_le_bytes());
    assert_eq!(
        Project::from_bytes(&newer).err(),
        Some(ProjectError::NewerSchema(99))
    );
    assert_eq!(
        Project::from_bytes(b"PK\x03\x04 not ours").err(),
        Some(ProjectError::NotAProject)
    );
}

#[test]
fn ids_stay_unique_after_reopening() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(1)).unwrap();
    let mut q = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    let b = q.insert_clip(&t, &m, secs(2), secs(0), secs(1)).unwrap();
    assert_ne!(a, b);
    assert_eq!(q.view().track(&t).unwrap().clips.len(), 2);
}

// ---- properties ------------------------------------------------------------

#[derive(Clone, Debug)]
enum Op {
    Insert {
        track: usize,
        start: i64,
        source_in: i64,
        len: i64,
    },
    Move {
        clip: usize,
        track: usize,
        start: i64,
    },
    Trim {
        clip: usize,
        head: bool,
        delta: i64,
    },
    Delete {
        clip: usize,
    },
    Ripple {
        clip: usize,
    },
}

fn op() -> impl Strategy<Value = Op> {
    prop_oneof![
        (0..2usize, 0..120i64, 0..60i64, 1..20i64).prop_map(|(track, start, source_in, len)| {
            Op::Insert {
                track,
                start,
                source_in,
                len,
            }
        }),
        (0..16usize, 0..2usize, 0..120i64).prop_map(|(clip, track, start)| Op::Move {
            clip,
            track,
            start
        }),
        (0..16usize, any::<bool>(), -10..10i64).prop_map(|(clip, head, delta)| Op::Trim {
            clip,
            head,
            delta
        }),
        (0..16usize).prop_map(|clip| Op::Delete { clip }),
        (0..16usize).prop_map(|clip| Op::Ripple { clip }),
    ]
}

fn check_invariants(p: &Project) {
    let v = p.view();
    for t in &v.tracks {
        for pair in t.clips.windows(2) {
            assert!(
                pair[0].end() <= pair[1].start,
                "overlap on {}: {:?}",
                t.name,
                pair
            );
        }
        for c in &t.clips {
            let m = v.media(&c.media).expect("clip media exists");
            assert!(c.start >= Flicks::ZERO);
            assert!(c.duration > Flicks::ZERO);
            assert!(c.source_in >= Flicks::ZERO && c.source_in + c.duration <= m.duration);
        }
    }
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 64, ..ProptestConfig::default() })]

    /// Any sequence of edits (valid or refused) keeps the timeline legal,
    /// undoing everything returns to the start, and redoing everything
    /// returns to the end: undo(redo(x)) == x.
    #[test]
    fn edits_never_corrupt_the_timeline(ops in prop::collection::vec(op(), 1..40)) {
        let (mut p, m, t1) = setup();
        let t2 = p.add_track(TrackKind::Video, "V2").unwrap();
        let tracks = [t1, t2];
        let start_view = p.view();
        let start_steps = p.history().len();

        for o in ops {
            let clips: Vec<String> = p.view().tracks.iter().flat_map(|t| t.clips.iter().map(|c| c.id.clone())).collect();
            let pick = |i: usize| clips.get(i % clips.len().max(1)).cloned();
            let _ = match o {
                Op::Insert { track, start, source_in, len } =>
                    p.insert_clip(&tracks[track], &m, secs(start), secs(source_in), secs(len)).map(|_| ()),
                Op::Move { clip, track, start } => match pick(clip) {
                    Some(c) => p.move_clip(&c, &tracks[track], secs(start)),
                    None => Ok(()),
                },
                Op::Trim { clip, head, delta } => match pick(clip) {
                    Some(c) => p.trim_clip(&c, if head { TrimEdge::Head } else { TrimEdge::Tail }, secs(delta)),
                    None => Ok(()),
                },
                Op::Delete { clip } => match pick(clip) { Some(c) => p.delete_clip(&c), None => Ok(()) },
                Op::Ripple { clip } => match pick(clip) { Some(c) => p.ripple_delete(&c), None => Ok(()) },
            };
            check_invariants(&p);
        }

        let end_view = p.view();
        let steps = p.history().len() - start_steps;
        for _ in 0..steps { p.undo().unwrap(); }
        prop_assert_eq!(&p.view(), &start_view);
        for _ in 0..steps { p.redo().unwrap(); }
        prop_assert_eq!(&p.view(), &end_view);
    }
}

#[test]
fn opacity_and_blend_are_undoable_and_saved() {
    use fw_project::{BlendMode, OPACITY_FULL};
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "v1:aa".into(),
            duration: Flicks::ONE_SECOND * 5,
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND)
        .unwrap();
    let clip = |p: &Project| p.view().clip(&c).unwrap().1.clone();
    assert_eq!(clip(&p).opacity, OPACITY_FULL);
    assert_eq!(clip(&p).blend, BlendMode::Normal);

    p.set_clip_opacity(&c, 400).unwrap();
    p.set_clip_blend(&c, BlendMode::Screen).unwrap();
    assert!(p.set_clip_opacity(&c, 1001).is_err());
    assert_eq!((clip(&p).opacity, clip(&p).blend), (400, BlendMode::Screen));

    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());

    assert_eq!(p.undo().unwrap().as_deref(), Some("Blend mode"));
    assert_eq!(clip(&p).blend, BlendMode::Normal);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Opacity"));
    assert_eq!(clip(&p).opacity, OPACITY_FULL);
}

#[test]
fn split_cuts_at_the_playhead_and_undoes_in_one_step() {
    use fw_project::BlendMode;
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "v1:aa".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let s = Flicks::ONE_SECOND;
    let c = p.insert_clip(&t, &m, s, s * 2, s * 4).unwrap();
    p.set_clip_blend(&c, BlendMode::Add).unwrap();
    let before = p.view();

    assert_eq!(p.split_clip(&c, s), Err(ProjectError::SplitOutside));
    assert_eq!(p.split_clip(&c, s * 5), Err(ProjectError::SplitOutside));
    let r = p.split_clip(&c, s * 2).unwrap();
    let v = p.view();
    let (_, left) = v.clip(&c).unwrap();
    let (_, right) = v.clip(&r).unwrap();
    assert_eq!((left.start, left.source_in, left.duration), (s, s * 2, s));
    assert_eq!(
        (right.start, right.source_in, right.duration),
        (s * 2, s * 3, s * 3)
    );
    assert_eq!(right.blend, BlendMode::Add);

    assert_eq!(p.undo().unwrap().as_deref(), Some("Split clip"));
    assert_eq!(p.view(), before);
}

#[test]
fn volume_and_fades_validate_split_and_survive_trims() {
    use fw_project::{TrimEdge, VOLUME_MAX_MB};
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "v1:aa".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let s = Flicks::ONE_SECOND;
    let c = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, s * 4)
        .unwrap();
    let clip = |p: &Project, id: &str| p.view().clip(id).unwrap().1.clone();
    assert_eq!(clip(&p, &c).volume_mb, 0);

    assert_eq!(
        p.set_clip_volume(&c, VOLUME_MAX_MB + 1),
        Err(ProjectError::InvalidVolume(1201))
    );
    p.set_clip_volume(&c, -600).unwrap();
    assert_eq!(
        p.set_clip_fades(&c, s * 3, s * 2),
        Err(ProjectError::InvalidFade)
    );
    p.set_clip_fades(&c, s, s * 2).unwrap();

    // Split at 2 s: the fade-in stays left, the fade-out goes right.
    let r = p.split_clip(&c, s * 2).unwrap();
    assert_eq!(
        (clip(&p, &c).fade_in, clip(&p, &c).fade_out),
        (s, Flicks::ZERO)
    );
    assert_eq!(
        (
            clip(&p, &r).fade_in,
            clip(&p, &r).fade_out,
            clip(&p, &r).volume_mb
        ),
        (Flicks::ZERO, s * 2, -600)
    );

    // Trimming the right part shorter than its fade shortens the fade.
    p.trim_clip(&r, TrimEdge::Tail, -(s + s / 2)).unwrap();
    assert_eq!(clip(&p, &r).duration, s / 2);
    assert_eq!(clip(&p, &r).fade_out, s / 2);

    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
}

#[test]
fn titles_live_on_video_tracks_and_keep_their_style() {
    use fw_project::TitleStyle;
    let mut p = Project::new(&ProjectSettings::default());
    let v = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.add_track(TrackKind::Audio, "A1").unwrap();
    let s = Flicks::ONE_SECOND;
    assert_eq!(
        p.insert_title(&a, Flicks::ZERO, s, "Hi"),
        Err(ProjectError::TitleNeedsVideoTrack)
    );
    let c = p.insert_title(&v, Flicks::ZERO, s * 3, "Hello").unwrap();
    let clip = |p: &Project| p.view().clip(&c).unwrap().1.clone();
    assert_eq!(clip(&p).title.unwrap().text, "Hello");

    let style = TitleStyle {
        text: "Chapter one".into(),
        size: 140,
        color: "#f0a63a".into(),
        x: 500,
        y: 500,
        backdrop: true,
        font: "serif".into(),
        weight: 700,
        align: "left".into(),
        outline: 6,
        animation: "rise".into(),
        ..TitleStyle::default()
    };
    p.set_title(&c, &style).unwrap();
    assert_eq!(
        p.set_title(
            &c,
            &TitleStyle {
                color: "orange".into(),
                ..style.clone()
            }
        ),
        Err(ProjectError::InvalidTitle)
    );
    for bad in [
        TitleStyle {
            font: "comic".into(),
            ..style.clone()
        },
        TitleStyle {
            weight: 650,
            ..style.clone()
        },
        TitleStyle {
            align: "justify".into(),
            ..style.clone()
        },
        TitleStyle {
            outline: 41,
            ..style.clone()
        },
        TitleStyle {
            animation: "teleport".into(),
            ..style.clone()
        },
    ] {
        assert_eq!(p.set_title(&c, &bad), Err(ProjectError::InvalidTitle));
    }
    assert_eq!(clip(&p).title.as_ref(), Some(&style));

    // Titles trim freely (no source), move only between video tracks, and split.
    p.trim_clip(&c, TrimEdge::Tail, s * 7).unwrap();
    assert_eq!(clip(&p).duration, s * 10);
    assert_eq!(
        p.move_clip(&c, &a, Flicks::ZERO),
        Err(ProjectError::TitleNeedsVideoTrack)
    );
    let r = p.split_clip(&c, s * 4).unwrap();
    assert_eq!(p.view().clip(&r).unwrap().1.title.as_ref(), Some(&style));

    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Split clip"));
}

#[test]
fn dissolves_are_checked_kept_short_and_not_copied_by_split() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p.add_media(&clip_media("a", 10)).unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let b = p.insert_clip(&t, &m, secs(4), secs(5), secs(4)).unwrap();
    let clip = |p: &Project, id: &str| p.view().clip(id).unwrap().1.clone();
    assert_eq!(clip(&p, &b).dissolve, Flicks::ZERO);

    assert_eq!(
        p.set_clip_dissolve(&b, secs(5)),
        Err(ProjectError::InvalidDissolve)
    );
    assert_eq!(
        p.set_clip_dissolve(&b, secs(-1)),
        Err(ProjectError::InvalidDissolve)
    );
    p.set_clip_dissolve(&b, secs(1)).unwrap();
    assert_eq!(clip(&p, &b).dissolve, secs(1));
    assert_eq!(clip(&p, &a).dissolve, Flicks::ZERO);

    // The right part of a split starts with a straight cut.
    let r = p.split_clip(&b, secs(6)).unwrap();
    assert_eq!(clip(&p, &b).dissolve, secs(1));
    assert_eq!(clip(&p, &r).dissolve, Flicks::ZERO);

    // Trimming the clip shorter than its dissolve shortens the dissolve.
    p.trim_clip(
        &b,
        TrimEdge::Tail,
        Flicks(-(Flicks::ONE_SECOND.raw() * 3 / 2)),
    )
    .unwrap();
    assert_eq!(clip(&p, &b).dissolve, Flicks::ONE_SECOND / 2);

    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Trim end"));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Split clip"));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Dissolve"));
    assert_eq!(clip(&p, &b).dissolve, Flicks::ZERO);
}

#[test]
fn colour_grades_are_checked_saved_split_and_undone() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p.add_media(&clip_media("a", 10)).unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let clip = |p: &Project, id: &str| p.view().clip(id).unwrap().1.clone();
    assert!(clip(&p, &c).grade.is_neutral());

    let warm = Grade {
        exposure: 500,
        saturation: 1300,
        temperature: 400,
        ..Grade::default()
    };
    let bad = Grade {
        gamma: 100,
        ..Grade::default()
    };
    assert_eq!(p.set_clip_grade(&c, &bad), Err(ProjectError::InvalidGrade));
    p.set_clip_grade(&c, &warm).unwrap();
    assert_eq!(clip(&p, &c).grade, warm);

    let r = p.split_clip(&c, secs(2)).unwrap();
    assert_eq!(clip(&p, &r).grade, warm);

    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Split clip"));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Colour"));
    assert!(clip(&p, &c).grade.is_neutral());
}

#[test]
fn track_switches_are_saved_and_undone() {
    let mut p = Project::new(&ProjectSettings::default());
    let v = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p.add_track(TrackKind::Audio, "A1").unwrap();
    let flags = |p: &Project, id: &str| p.view().tracks.iter().find(|t| t.id == id).unwrap().flags;
    assert_eq!(flags(&p, &v), TrackFlags::default());
    let on = TrackFlags {
        muted: true,
        solo: false,
        hidden: true,
        locked: false,
    };
    p.set_track_flags(&v, on).unwrap();
    p.set_track_flags(
        &a,
        TrackFlags {
            solo: true,
            ..TrackFlags::default()
        },
    )
    .unwrap();
    assert_eq!(flags(&p, &v), on);
    assert!(flags(&p, &a).solo);
    assert_eq!(
        p.set_track_flags("nope", on),
        Err(ProjectError::UnknownTrack("nope".into()))
    );
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Track switches"));
    assert!(!flags(&p, &a).solo);

    // The fader is checked, saved and undoable too.
    let vol = |p: &Project| {
        p.view()
            .tracks
            .iter()
            .find(|t| t.id == a)
            .unwrap()
            .volume_mb
    };
    assert_eq!(vol(&p), 0);
    assert_eq!(
        p.set_track_volume(&a, 1300),
        Err(ProjectError::InvalidVolume(1300))
    );
    p.set_track_volume(&a, -1200).unwrap();
    assert_eq!(vol(&p), -1200);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Track volume"));
    assert_eq!(vol(&p), 0);
}

#[test]
fn markers_are_sorted_edited_saved_and_undone() {
    let mut p = Project::new(&ProjectSettings::default());
    let b = p.add_marker(secs(30), "Setup").unwrap();
    let a = p.add_marker(secs(0), "Intro").unwrap();
    assert_eq!(
        p.add_marker(secs(-1), "x"),
        Err(ProjectError::NegativeStart)
    );
    let names = |p: &Project| {
        p.view()
            .markers
            .iter()
            .map(|m| m.name.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(names(&p), ["Intro", "Setup"]);
    p.set_marker(&b, secs(90), "Build").unwrap();
    assert_eq!(p.view().markers[1].at, secs(90));
    assert_eq!(
        p.set_marker("nope", secs(1), "x"),
        Err(ProjectError::UnknownMarker("nope".into()))
    );
    p.delete_marker(&a).unwrap();
    assert_eq!(names(&p), ["Build"]);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Delete marker"));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Edit marker"));
    assert_eq!(names(&p), ["Intro", "Setup"]);
}

#[test]
fn ripple_trim_shifts_later_clips_by_the_change() {
    let (mut p, m, t) = setup();
    let t2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let a = p.insert_clip(&t, &m, secs(0), secs(10), secs(4)).unwrap();
    let b = p.insert_clip(&t, &m, secs(4), secs(0), secs(6)).unwrap();
    let c = p.insert_clip(&t, &m, secs(12), secs(0), secs(2)).unwrap();
    let other = p.insert_clip(&t2, &m, secs(5), secs(0), secs(2)).unwrap();
    // Shorten the tail by 1 s: b and c move left, the gap before c stays.
    p.ripple_trim(&a, TrimEdge::Tail, secs(-1)).unwrap();
    let v = p.view();
    assert_eq!(v.clip(&a).unwrap().1.duration, secs(3));
    assert_eq!(v.clip(&b).unwrap().1.start, secs(3));
    assert_eq!(v.clip(&c).unwrap().1.start, secs(11));
    assert_eq!(v.clip(&other).unwrap().1.start, secs(5));
    // Ripple the head 2 s earlier: a keeps its start and opens on 8 s.
    p.ripple_trim(&a, TrimEdge::Head, secs(-2)).unwrap();
    let v = p.view();
    let (_, ca) = v.clip(&a).unwrap();
    assert_eq!(
        (ca.start, ca.source_in, ca.duration),
        (secs(0), secs(8), secs(5))
    );
    assert_eq!(v.clip(&b).unwrap().1.start, secs(5));
    assert_eq!(
        p.ripple_trim(&a, TrimEdge::Head, secs(-9)),
        Err(ProjectError::OutsideSource)
    );
    assert_eq!(p.undo().unwrap().as_deref(), Some("Ripple trim"));
    assert_eq!(p.view().clip(&b).unwrap().1.start, secs(3));
}

#[test]
fn roll_edit_moves_the_cut_between_two_clips() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let b = p.insert_clip(&t, &m, secs(4), secs(10), secs(6)).unwrap();
    let c = p.insert_clip(&t, &m, secs(10), secs(0), secs(2)).unwrap();
    p.roll_edit(&a, secs(1)).unwrap();
    let v = p.view();
    assert_eq!(v.clip(&a).unwrap().1.duration, secs(5));
    let (_, cb) = v.clip(&b).unwrap();
    assert_eq!(
        (cb.start, cb.source_in, cb.duration),
        (secs(5), secs(11), secs(5))
    );
    assert_eq!(v.clip(&c).unwrap().1.start, secs(10));
    p.roll_edit(&a, secs(-3)).unwrap();
    assert_eq!(p.view().clip(&b).unwrap().1.source_in, secs(8));
    // b's own source runs out 8 s back, a cannot shrink to nothing.
    assert_eq!(p.roll_edit(&a, secs(-2)), Err(ProjectError::EmptyClip));
    assert_eq!(p.roll_edit(&c, secs(1)), Err(ProjectError::NoCut));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Roll edit"));
    assert_eq!(p.view().clip(&a).unwrap().1.duration, secs(5));
}

#[test]
fn transform_is_checked_saved_split_and_undone() {
    let (mut p, m, t) = setup();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    assert!(p.view().clip(&c).unwrap().1.transform.is_identity());
    let pip = Transform {
        x: 300,
        y: 250,
        scale: 400,
        rotation: -150,
        crop_left: 100,
        ..Transform::default()
    };
    p.set_clip_transform(&c, &pip).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.transform, pip);
    let bad = Transform {
        crop_left: 600,
        crop_right: 400,
        ..Transform::default()
    };
    assert_eq!(
        p.set_clip_transform(&c, &bad),
        Err(ProjectError::InvalidTransform)
    );
    let right = p.split_clip(&c, secs(2)).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.transform, pip);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    p.undo().unwrap();
    assert_eq!(p.undo().unwrap().as_deref(), Some("Transform"));
    assert!(p.view().clip(&c).unwrap().1.transform.is_identity());
}

#[test]
fn settings_change_frame_size_and_rate_in_one_undo_step() {
    let (mut p, m, t) = setup();
    let c = p.insert_clip(&t, &m, secs(2), secs(0), secs(4)).unwrap();
    let vertical = ProjectSettings {
        name: "  Shorts cut ".into(),
        width: 1080,
        height: 1920,
        fps_num: 60000,
        fps_den: 1001,
        ..ProjectSettings::default()
    };
    p.set_settings(&vertical).unwrap();
    let v = p.view();
    assert_eq!((v.settings.width, v.settings.height), (1080, 1920));
    assert_eq!((v.settings.fps_num, v.settings.fps_den), (60000, 1001));
    assert_eq!(v.settings.name, "Shorts cut");
    assert_eq!(v.clip(&c).unwrap().1.start, secs(2));
    for bad in [
        ProjectSettings {
            width: 1081,
            ..vertical.clone()
        },
        ProjectSettings {
            height: 0,
            ..vertical.clone()
        },
        ProjectSettings {
            fps_num: 500,
            fps_den: 1,
            ..vertical.clone()
        },
        ProjectSettings {
            name: " ".into(),
            ..vertical.clone()
        },
    ] {
        assert_eq!(p.set_settings(&bad), Err(ProjectError::InvalidSettings));
    }
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Project settings"));
    assert_eq!(p.view().settings.width, 1920);
}

#[test]
fn speed_changes_length_moves_later_clips_and_scales_edits() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(10), secs(8)).unwrap();
    let b = p.insert_clip(&t, &m, secs(8), secs(0), secs(2)).unwrap();
    // Double speed: the same 8 s of media plays in 4 s, b follows.
    p.set_clip_speed(&a, 2000).unwrap();
    let v = p.view();
    let (_, ca) = v.clip(&a).unwrap();
    assert_eq!((ca.speed, ca.duration), (2000, secs(4)));
    assert_eq!(v.clip(&b).unwrap().1.start, secs(4));
    // Splitting at 1 s on the timeline cuts 2 s into the media.
    let right = p.split_clip(&a, secs(1)).unwrap();
    let v = p.view();
    let (_, cr) = v.clip(&right).unwrap();
    assert_eq!(
        (cr.source_in, cr.speed, cr.duration),
        (secs(12), 2000, secs(3))
    );
    // A head trim of 1 s moves 2 s through the media.
    p.trim_clip(&right, TrimEdge::Head, secs(1)).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.source_in, secs(14));
    // Tail trims stop where the media runs out, counted at speed: 46 s left = 23 s.
    assert_eq!(
        p.trim_clip(&right, TrimEdge::Tail, secs(30)),
        Err(ProjectError::OutsideSource)
    );
    assert_eq!(p.set_clip_speed(&a, 50), Err(ProjectError::InvalidSpeed));
    assert!(p.view().clip(&a).unwrap().1.keep_pitch);
    p.set_clip_keep_pitch(&a, false).unwrap();
    assert!(!p.view().clip(&a).unwrap().1.keep_pitch);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Tape pitch"));
    p.undo().unwrap();
    p.undo().unwrap();
    assert_eq!(p.undo().unwrap().as_deref(), Some("Speed"));
    assert_eq!(p.view().clip(&b).unwrap().1.start, secs(8));
}

#[test]
fn transform_keys_follow_media_time_through_edits() {
    let (mut p, m, t) = setup();
    let c = p.insert_clip(&t, &m, secs(0), secs(10), secs(8)).unwrap();
    let small = Transform {
        scale: 500,
        ..Transform::default()
    };
    let big = Transform {
        scale: 1500,
        x: 100,
        ..Transform::default()
    };
    p.set_transform_key(&c, secs(16), &big).unwrap();
    p.set_transform_key(&c, secs(10), &small).unwrap();
    let keys = p.view().clip(&c).unwrap().1.transform_keys.clone();
    assert_eq!(
        keys.iter().map(|k| k.at).collect::<Vec<_>>(),
        [secs(10), secs(16)]
    );
    // Replacing a key keeps one per time.
    p.set_transform_key(&c, secs(16), &small).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.transform_keys.len(), 2);
    // Split and speed leave keys on the same media moments.
    let right = p.split_clip(&c, secs(3)).unwrap();
    p.set_clip_speed(&right, 2000).unwrap();
    assert_eq!(
        p.view().clip(&right).unwrap().1.transform_keys,
        keys_after(&p, &c)
    );
    assert_eq!(small.lerp(&big, 0.5).scale, 1000);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    p.move_transform_key(&c, secs(10), secs(11)).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.transform_keys[0].at, secs(11));
    p.undo().unwrap();
    p.delete_transform_key(&c, Some(secs(10))).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.transform_keys.len(), 1);
    p.delete_transform_key(&c, None).unwrap();
    assert!(p.view().clip(&c).unwrap().1.transform_keys.is_empty());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Delete keyframes"));
    assert_eq!(
        p.set_transform_key(&c, secs(-1), &small),
        Err(ProjectError::NegativeStart)
    );
}

#[test]
fn freeze_frame_holds_a_frame_and_moves_the_rest_later() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(10), secs(6)).unwrap();
    let b = p.insert_clip(&t, &m, secs(8), secs(0), secs(2)).unwrap();
    p.set_clip_speed(&a, 2000).unwrap(); // 0..3 s on the timeline, media 10..16 s
    let b_start = p.view().clip(&b).unwrap().1.start;
    let f = p.freeze_frame(&a, secs(1), secs(2)).unwrap();
    let v = p.view();
    let (_, still) = v.clip(&f).unwrap();
    assert!(still.freeze);
    assert_eq!((still.start, still.duration), (secs(1), secs(2)));
    // One second in at 2x is media 12 s.
    assert_eq!(still.source_in, secs(12));
    assert_eq!(still.source_span(still.duration), Flicks::ZERO);
    let (_, left) = v.clip(&a).unwrap();
    assert_eq!(left.duration, secs(1));
    let track = v.track(&t).unwrap();
    let right = track
        .clips
        .iter()
        .find(|c| c.id != a && c.id != f && c.id != b)
        .unwrap();
    assert_eq!((right.start, right.source_in), (secs(3), secs(12)));
    assert_eq!(v.clip(&b).unwrap().1.start, b_start + secs(2));
    assert_eq!(p.set_clip_speed(&f, 500), Err(ProjectError::InvalidSpeed));
    assert_eq!(
        p.freeze_frame(&f, secs(2), secs(1)),
        Err(ProjectError::CannotFreeze)
    );
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Freeze frame"));
    assert_eq!(p.view().track(&t).unwrap().clips.len(), 2);
    // At the clip's first frame it holds without cutting.
    let f2 = p.freeze_frame(&a, secs(0), secs(1)).unwrap();
    assert_eq!(p.view().clip(&f2).unwrap().1.source_in, secs(10));
    assert_eq!(p.view().clip(&a).unwrap().1.start, secs(1));
}

#[test]
fn luts_are_stored_in_the_project_and_applied_per_clip() {
    let (mut p, m, t) = setup();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(5)).unwrap();
    // Identity 2-point LUT.
    let mut data = Vec::new();
    for b in 0..2u16 {
        for g in 0..2u16 {
            for r in 0..2u16 {
                data.extend([r * 65535, g * 65535, b * 65535]);
            }
        }
    }
    assert_eq!(
        p.add_lut("Bad", 2, &data[..9]),
        Err(ProjectError::InvalidLut)
    );
    let id = p.add_lut(" Film look ", 2, &data).unwrap();
    assert_eq!(p.view().luts[0].name, "Film look");
    assert_eq!(p.lut_data(&id), Some((2, data.clone())));
    p.set_clip_lut(&c, Some(&id), 600).unwrap();
    let v = p.view();
    let clip = v.clip(&c).unwrap().1;
    assert_eq!((clip.lut.as_str(), clip.lut_mix), (id.as_str(), 600));
    assert!(matches!(p.remove_lut(&id), Err(ProjectError::LutInUse(_))));
    let right = p.split_clip(&c, secs(2)).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.lut, id);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(reopened.lut_data(&id), Some((2, data)));
    p.undo().unwrap();
    p.set_clip_lut(&c, None, 1000).unwrap();
    p.remove_lut(&id).unwrap();
    assert!(p.view().luts.is_empty());
    assert_eq!(
        p.set_clip_lut(&c, Some("nope"), 1000),
        Err(ProjectError::UnknownLut("nope".into()))
    );
}

#[test]
fn track_eq_and_compressor_are_saved_and_undone() {
    let (mut p, _m, t) = setup();
    assert_eq!(p.view().track(&t).unwrap().fx, TrackFx::default());
    let fx = TrackFx {
        eq_low: -300,
        eq_mid: 200,
        eq_high: 600,
        compressor: true,
        clean: true,
        ..TrackFx::default()
    };
    p.set_track_fx(&t, &fx).unwrap();
    assert_eq!(p.view().track(&t).unwrap().fx, fx);
    assert_eq!(
        p.set_track_fx(&t, &TrackFx { eq_low: 1600, ..fx }),
        Err(ProjectError::InvalidEq)
    );
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Track EQ"));
    assert_eq!(p.view().track(&t).unwrap().fx, TrackFx::default());
}

#[test]
fn media_can_be_renamed_and_removed_when_unused() {
    let (mut p, m, t) = setup();
    let other = p.add_media(&clip_media("b-roll", 30)).unwrap();
    p.rename_media(&other, "  Drone shot ").unwrap();
    assert_eq!(p.view().media(&other).unwrap().name, "Drone shot");
    assert_eq!(
        p.rename_media(&other, "   "),
        Err(ProjectError::InvalidMediaName)
    );
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(5)).unwrap();
    assert!(matches!(
        p.remove_media(&m),
        Err(ProjectError::MediaInUse(_))
    ));
    p.remove_media(&other).unwrap();
    assert!(p.view().media(&other).is_none());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Remove Drone shot"));
    assert_eq!(p.view().media(&other).unwrap().name, "Drone shot");
    p.redo().unwrap();
    assert!(p.view().media(&other).is_none());
    p.delete_clip(&c).unwrap();
    p.remove_media(&m).unwrap();
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
}

#[test]
fn level_keys_animate_opacity_and_volume() {
    let (mut p, m, t) = setup();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(10)).unwrap();
    p.set_level_key(&c, Level::Opacity, secs(0), 0).unwrap();
    p.set_level_key(&c, Level::Opacity, secs(2), 1000).unwrap();
    p.set_level_key(&c, Level::Volume, secs(5), -1200).unwrap();
    let v = p.view();
    let (_, clip) = v.clip(&c).unwrap();
    assert_eq!(clip.opacity_keys.len(), 2);
    assert_eq!(clip.volume_keys[0].value, -1200);
    assert_eq!(
        p.set_level_key(&c, Level::Opacity, secs(1), 1001),
        Err(ProjectError::InvalidKeyValue(1001))
    );
    assert_eq!(
        p.set_level_key(&c, Level::Volume, secs(1), -7000),
        Err(ProjectError::InvalidKeyValue(-7000))
    );
    // Split and paste carry the keys.
    let right = p.split_clip(&c, secs(4)).unwrap();
    assert_eq!(
        p.view().clip(&right).unwrap().1.volume_keys,
        p.view().clip(&c).unwrap().1.volume_keys
    );
    let ids = p.paste_clips(&[(c.clone(), t.clone(), secs(20))]).unwrap();
    assert_eq!(p.view().clip(&ids[0]).unwrap().1.opacity_keys.len(), 2);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    p.delete_level_key(&c, Level::Opacity, Some(secs(0)))
        .unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.opacity_keys.len(), 1);
    p.delete_level_key(&c, Level::Volume, None).unwrap();
    assert!(p.view().clip(&c).unwrap().1.volume_keys.is_empty());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Delete keyframes"));
    assert_eq!(Level::parse("volume"), Some(Level::Volume));
    // Moving a key keeps its value and lands on the new time, replacing one there.
    p.set_level_key(&c, Level::Volume, secs(1), -600).unwrap();
    p.set_level_key(&c, Level::Volume, secs(3), 0).unwrap();
    p.move_level_key(&c, Level::Volume, secs(1), secs(3))
        .unwrap();
    let v = p.view().clip(&c).unwrap().1.volume_keys.clone();
    // The undo above brought back the key at 5 s.
    assert_eq!(
        v.iter().map(|k| (k.at, k.value)).collect::<Vec<_>>(),
        [(secs(3), -600), (secs(5), -1200)]
    );
    assert_eq!(p.undo().unwrap().as_deref(), Some("Move keyframe"));
    assert_eq!(
        p.move_level_key(&c, Level::Volume, secs(9), secs(2)),
        Err(ProjectError::NoKey)
    );
}

fn keys_after(p: &Project, clip: &str) -> Vec<fw_project::TransformKey> {
    p.view().clip(clip).unwrap().1.transform_keys.clone()
}

#[test]
fn paste_copies_every_setting_in_one_undo_step() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(5), secs(4)).unwrap();
    p.set_clip_volume(&a, -600).unwrap();
    p.set_clip_speed(&a, 2000).unwrap();
    let pip = Transform {
        scale: 400,
        ..Transform::default()
    };
    p.set_transform_key(&a, secs(6), &pip).unwrap();
    let ids = p.paste_clips(&[(a.clone(), t.clone(), secs(10))]).unwrap();
    let v = p.view();
    let (_, src) = v.clip(&a).unwrap();
    let (_, copy) = v.clip(&ids[0]).unwrap();
    assert_eq!(copy.start, secs(10));
    assert_eq!(
        (copy.source_in, copy.duration, copy.volume_mb, copy.speed),
        (src.source_in, src.duration, src.volume_mb, src.speed)
    );
    assert_eq!(copy.transform_keys, src.transform_keys);
    // Overlaps are refused, including between the pasted clips.
    assert_eq!(
        p.paste_clips(&[(a.clone(), t.clone(), secs(1))]),
        Err(ProjectError::Overlap(a.clone()))
    );
    assert!(
        p.paste_clips(&[
            (a.clone(), t.clone(), secs(20)),
            (a.clone(), t.clone(), secs(21))
        ])
        .is_err()
    );
    assert_eq!(p.view().tracks[0].clips.len(), 2);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Paste clip"));
    assert_eq!(p.view().tracks[0].clips.len(), 1);
}

#[test]
fn tracks_rename_move_and_delete_with_their_clips() {
    let (mut p, m, v1) = setup();
    let v2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    let c = p.insert_clip(&v2, &m, secs(0), secs(0), secs(2)).unwrap();
    p.rename_track(&v2, "  B-roll ").unwrap();
    assert_eq!(p.view().track(&v2).unwrap().name, "B-roll");
    assert_eq!(
        p.rename_track(&v2, " "),
        Err(ProjectError::InvalidTrackName)
    );
    p.move_track(&a1, 0).unwrap();
    let ids = |p: &Project| {
        p.view()
            .tracks
            .iter()
            .map(|t| t.id.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(ids(&p), [a1.clone(), v1.clone(), v2.clone()]);
    p.delete_track(&v2).unwrap();
    assert_eq!(ids(&p), [a1.clone(), v1.clone()]);
    assert!(p.view().clip(&c).is_none());
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Delete track"));
    assert!(p.view().clip(&c).is_some());
    assert_eq!(ids(&p), [a1, v1, v2]);
}

#[test]
fn several_clips_move_and_delete_as_one_step() {
    let (mut p, m, t) = setup();
    let t2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(2)).unwrap();
    let b = p.insert_clip(&t, &m, secs(2), secs(0), secs(2)).unwrap();
    let c = p.insert_clip(&t, &m, secs(10), secs(0), secs(2)).unwrap();
    // a and b move 1 s right together: b passes over its own old place.
    p.move_clips(&[
        (a.clone(), t.clone(), secs(1)),
        (b.clone(), t.clone(), secs(3)),
    ])
    .unwrap();
    let v = p.view();
    assert_eq!(v.clip(&a).unwrap().1.start, secs(1));
    assert_eq!(v.clip(&b).unwrap().1.start, secs(3));
    // Into c is refused, and nothing moves.
    assert_eq!(
        p.move_clips(&[
            (a.clone(), t.clone(), secs(7)),
            (b.clone(), t.clone(), secs(9))
        ]),
        Err(ProjectError::Overlap(c.clone()))
    );
    assert_eq!(p.view().clip(&a).unwrap().1.start, secs(1));
    p.move_clips(&[(a.clone(), t2.clone(), secs(1))]).unwrap();
    p.delete_clips(&[a.clone(), c.clone()]).unwrap();
    assert_eq!(
        p.view().tracks.iter().map(|t| t.clips.len()).sum::<usize>(),
        1
    );
    assert_eq!(p.undo().unwrap().as_deref(), Some("Delete clips"));
    assert_eq!(
        p.view().tracks.iter().map(|t| t.clips.len()).sum::<usize>(),
        3
    );
    assert_eq!(p.undo().unwrap().as_deref(), Some("Move clip"));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Move clips"));
    assert_eq!(p.view().clip(&b).unwrap().1.start, secs(2));
}

#[test]
fn dissolve_kind_is_checked_and_saved() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.dissolve_kind, "cross");
    p.set_dissolve_kind(&a, "black").unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.dissolve_kind, "black");
    p.set_dissolve_kind(&a, "push-left").unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.dissolve_kind, "push-left");
    assert_eq!(
        p.set_dissolve_kind(&a, "wipe"),
        Err(ProjectError::InvalidDissolve)
    );
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Transition"));
}

#[test]
fn chroma_key_is_saved_split_and_undone() {
    let (mut p, m, t) = setup();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.key, None);
    let bad = ChromaKey {
        tolerance: 1001,
        ..ChromaKey::GREEN
    };
    assert_eq!(p.set_clip_key(&c, Some(bad)), Err(ProjectError::InvalidKey));
    let blue = ChromaKey {
        color: 0x00_47_BB,
        ..ChromaKey::GREEN
    };
    p.set_clip_key(&c, Some(blue)).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.key, Some(blue));
    let right = p.split_clip(&c, secs(2)).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.key, Some(blue));
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    p.set_clip_key(&c, None).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.key, None);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Remove chroma key"));
    assert_eq!(p.view().clip(&c).unwrap().1.key, Some(blue));
}

#[test]
fn clip_effects_are_saved_split_and_undone() {
    let (mut p, m, t) = setup();
    let c = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.effects, ClipEffects::default());
    let fx = ClipEffects {
        blur: 300,
        sharpen: 0,
        vignette: 700,
        glow: 400,
        grain: 250,
        denoise: 600,
        smooth_skin: 450,
        rgb_split: 300,
        shake: 200,
        posterize: 100,
        vhs: 50,
        kaleidoscope: 600,
        tilt_shift: 700,
        bulge: 300,
        glitch: 400,
        halftone: 300,
        zoom_blur: 200,
        cartoon: 500,
        pixelate: 250,
        sketch: 700,
        ripple: 350,
        neon_edges: 600,
        swirl: 450,
        outline: 300,
        drop_shadow: 500,
        lens_flare: 650,
    };
    assert_eq!(
        p.set_clip_effects(
            &c,
            ClipEffects {
                sharpen: 1001,
                ..fx
            }
        ),
        Err(ProjectError::InvalidEffect)
    );
    p.set_clip_effects(&c, fx).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.effects, fx);
    let right = p.split_clip(&c, secs(2)).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.effects, fx);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    p.set_clip_effects(&c, ClipEffects::default()).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.effects, ClipEffects::default());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Effects"));
    assert_eq!(p.view().clip(&c).unwrap().1.effects, fx);
}

#[test]
fn stills_hold_their_picture_for_any_length() {
    let mut p = Project::new(&ProjectSettings::default());
    let photo = p
        .add_media(&MediaInfo {
            name: "photo.jpg".into(),
            fingerprint: "fp-photo".into(),
            duration: secs(5),
            has_video: true,
            has_audio: false,
            still: true,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    // Longer than the nominal length, and the source point is ignored.
    let c = p
        .insert_clip(&t, &photo, secs(0), secs(3), secs(12))
        .unwrap();
    let v = p.view();
    let clip = v.clip(&c).unwrap().1;
    assert!(clip.freeze);
    assert_eq!((clip.source_in, clip.duration), (secs(0), secs(12)));
    assert!(v.media(&photo).unwrap().still);
    // Trim both ends freely.
    p.trim_clip(&c, TrimEdge::Tail, secs(30)).unwrap();
    p.trim_clip(&c, TrimEdge::Head, secs(2)).unwrap();
    let clip = p.view().clip(&c).unwrap().1.clone();
    assert_eq!(
        (clip.start, clip.duration, clip.source_in),
        (secs(2), secs(40), secs(0))
    );
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
}

#[test]
fn freeze_frames_can_be_trimmed_longer() {
    let (mut p, m, t) = setup();
    let c = p.insert_clip(&t, &m, secs(0), secs(10), secs(5)).unwrap();
    let f = p.freeze_frame(&c, secs(2), secs(1)).unwrap();
    let before = p.view().clip(&f).unwrap().1.clone();
    let after_freeze: Vec<String> = p
        .view()
        .track(&t)
        .unwrap()
        .clips
        .iter()
        .filter(|x| x.start > before.start)
        .map(|x| x.id.clone())
        .collect();
    for id in after_freeze {
        p.delete_clip(&id).unwrap();
    }
    p.trim_clip(&f, TrimEdge::Tail, secs(4)).unwrap();
    let after = p.view().clip(&f).unwrap().1.clone();
    assert_eq!(after.duration, before.duration + secs(4));
    assert_eq!(after.source_in, before.source_in);
}

#[test]
fn many_clips_level_keys_are_set_in_one_undo_step() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let b = p.insert_clip(&t, &m, secs(4), secs(4), secs(4)).unwrap();
    p.set_level_key(&b, Level::Volume, secs(5), -600).unwrap();
    let keys = vec![
        LevelKey {
            at: secs(2),
            value: -1200,
            ease: Default::default(),
        },
        LevelKey {
            at: secs(1),
            value: 0,
            ease: Default::default(),
        },
        LevelKey {
            at: secs(2),
            value: -1200,
            ease: Default::default(),
        },
    ];
    p.set_level_keys(
        Level::Volume,
        &[(a.clone(), keys), (b.clone(), vec![])],
        "Auto duck",
    )
    .unwrap();
    let v = p.view();
    let ka = &v.clip(&a).unwrap().1.volume_keys;
    assert_eq!(
        ka.iter().map(|k| (k.at, k.value)).collect::<Vec<_>>(),
        vec![(secs(1), 0), (secs(2), -1200)]
    );
    assert!(v.clip(&b).unwrap().1.volume_keys.is_empty());
    assert_eq!(
        p.set_level_keys(
            Level::Volume,
            &[(
                a.clone(),
                vec![LevelKey {
                    at: secs(1),
                    value: -99999,
                    ease: Default::default(),
                }]
            )],
            "x"
        ),
        Err(ProjectError::InvalidKeyValue(-99999))
    );
    assert_eq!(p.undo().unwrap().as_deref(), Some("Auto duck"));
    assert!(p.view().clip(&a).unwrap().1.volume_keys.is_empty());
    assert_eq!(p.view().clip(&b).unwrap().1.volume_keys.len(), 1);
}

#[test]
fn subtitles_import_onto_a_new_track_in_one_undo_step() {
    use fw_project::TitleStyle;
    let (mut p, _, _) = setup();
    let ms = |n: i64| Flicks::ONE_SECOND * n / 1000;
    let style = TitleStyle {
        size: 54,
        y: 880,
        outline: 4,
        ..TitleStyle::default()
    };
    let cues = vec![
        (ms(1000), ms(1500), "Hello there".to_string()),
        (ms(2500), ms(2000), "Two\nlines".to_string()),
    ];
    let t = p.import_subtitles("Subtitles", &cues, &style).unwrap();
    let view = p.view();
    let track = view.track(&t).unwrap();
    assert_eq!(track.kind, TrackKind::Video);
    assert_eq!(track.name, "Subtitles");
    assert_eq!(view.tracks.last().unwrap().id, t);
    assert_eq!(track.clips.len(), 2);
    let second = &track.clips[1];
    assert_eq!(second.start, ms(2500));
    assert_eq!(second.duration, ms(2000));
    let title = second.title.clone().unwrap();
    assert_eq!(title.text, "Two\nlines");
    assert_eq!((title.size, title.y, title.outline), (54, 880, 4));

    assert_eq!(p.undo().unwrap().as_deref(), Some("Import subtitles"));
    assert!(p.view().track(&t).is_none());

    let overlapping = vec![
        (ms(0), ms(2000), "a".to_string()),
        (ms(1000), ms(500), "b".to_string()),
    ];
    assert_eq!(
        p.import_subtitles("Subtitles", &overlapping, &style),
        Err(ProjectError::CuesOverlap)
    );
    assert_eq!(
        p.import_subtitles("Subtitles", &[], &style),
        Err(ProjectError::NoCues)
    );
    assert_eq!(
        p.import_subtitles(
            "Subtitles",
            &cues,
            &TitleStyle {
                size: 2,
                ..style.clone()
            }
        ),
        Err(ProjectError::InvalidTitle)
    );
    let before = p.view().tracks.len();
    assert_eq!(
        p.import_subtitles("Subtitles", &[(ms(0), ms(0), "x".into())], &style),
        Err(ProjectError::EmptyClip)
    );
    assert_eq!(p.view().tracks.len(), before);
}

#[test]
fn speed_ramp_cuts_a_clip_into_parts_that_play_its_media_in_order() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(10), secs(8)).unwrap();
    let b = p.insert_clip(&t, &m, secs(9), secs(0), secs(2)).unwrap();
    let ids = p.speed_ramp(&a, &[1000, 2000, 4000, 2000]).unwrap();
    assert_eq!(ids.len(), 4);
    assert_eq!(ids[0], a);
    let view = p.view();
    let track = view.track(&t).unwrap();
    let parts: Vec<_> = ids
        .iter()
        .map(|id| track.clips.iter().find(|c| &c.id == id).unwrap())
        .collect();
    // Each part plays 2 s of the 8 s of media, from 10 s on, in order.
    for (k, c) in parts.iter().enumerate() {
        assert_eq!(c.source_in, secs(10 + 2 * k as i64));
        assert_eq!(c.source_span(c.duration), secs(2));
    }
    assert_eq!(
        parts.iter().map(|c| c.speed).collect::<Vec<_>>(),
        vec![1000, 2000, 4000, 2000]
    );
    // 2 + 1 + 0.5 + 1 = 4.5 s on the timeline, back to back from 0.
    assert_eq!(parts[0].start, secs(0));
    for w in parts.windows(2) {
        assert_eq!(w[1].start, w[0].end());
    }
    let ramp_end = parts[3].end();
    assert_eq!(ramp_end, secs(9) / 2);
    // The clip after moved earlier by the 3.5 s saved.
    let later = track.clips.iter().find(|c| c.id == b).unwrap();
    assert_eq!(later.start, secs(9) - (secs(8) - ramp_end));

    assert_eq!(p.undo().unwrap().as_deref(), Some("Speed ramp"));
    let back = p.view();
    let track = back.track(&t).unwrap();
    assert_eq!(track.clips.len(), 2);
    assert_eq!(track.clips[0].duration, secs(8));

    assert_eq!(p.speed_ramp(&a, &[1000]), Err(ProjectError::InvalidSpeed));
    assert_eq!(
        p.speed_ramp(&a, &[1000, 50]),
        Err(ProjectError::InvalidSpeed)
    );
}

#[test]
fn slip_shows_another_part_of_the_media_in_place() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(2), secs(10), secs(4)).unwrap();
    p.slip_clip(&a, secs(3)).unwrap();
    let v = p.view();
    let (_, c) = v.clip(&a).unwrap();
    assert_eq!(
        (c.start, c.source_in, c.duration),
        (secs(2), secs(13), secs(4))
    );
    p.slip_clip(&a, secs(-13)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.source_in, secs(0));
    // Not before the media's first frame or past its last.
    assert_eq!(p.slip_clip(&a, secs(-1)), Err(ProjectError::OutsideSource));
    assert_eq!(p.slip_clip(&a, secs(57)), Err(ProjectError::OutsideSource));
    // At 2x a second of timeline is two of media.
    p.set_clip_speed(&a, 2000).unwrap();
    p.slip_clip(&a, secs(1)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.source_in, secs(2));
    let title = p.insert_title(&t, secs(40), secs(2), "Hi").unwrap();
    assert_eq!(p.slip_clip(&title, secs(1)), Err(ProjectError::CannotSlip));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Add title"));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Slip"));
}

#[test]
fn slide_moves_a_clip_between_its_neighbours() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let b = p.insert_clip(&t, &m, secs(4), secs(20), secs(3)).unwrap();
    let c = p.insert_clip(&t, &m, secs(7), secs(30), secs(5)).unwrap();
    let far = p.insert_clip(&t, &m, secs(20), secs(0), secs(2)).unwrap();
    p.slide_clip(&b, secs(1)).unwrap();
    let v = p.view();
    assert_eq!(v.clip(&a).unwrap().1.duration, secs(5));
    let (_, cb) = v.clip(&b).unwrap();
    assert_eq!(
        (cb.start, cb.source_in, cb.duration),
        (secs(5), secs(20), secs(3))
    );
    let (_, cc) = v.clip(&c).unwrap();
    assert_eq!(
        (cc.start, cc.source_in, cc.duration),
        (secs(8), secs(31), secs(4))
    );
    assert_eq!(v.clip(&far).unwrap().1.start, secs(20));
    p.slide_clip(&b, secs(-2)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.duration, secs(3));
    // a cannot shrink to nothing; c cannot open before its media's start.
    assert_eq!(p.slide_clip(&b, secs(-3)), Err(ProjectError::EmptyClip));
    assert_eq!(
        p.slide_clip(&b, secs(-32)),
        Err(ProjectError::NegativeStart)
    );
    // c has open space after it, so it slides on its own until it meets far.
    p.slide_clip(&c, secs(2)).unwrap();
    assert_eq!(p.view().clip(&c).unwrap().1.start, secs(8));
    assert!(matches!(
        p.slide_clip(&c, secs(8)),
        Err(ProjectError::Overlap(_))
    ));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Slide"));
}

#[test]
fn detach_audio_moves_the_sound_to_an_audio_track() {
    let (mut p, m, v1) = setup();
    let a = p.insert_clip(&v1, &m, secs(2), secs(10), secs(4)).unwrap();
    p.set_clip_volume(&a, -600).unwrap();
    p.set_clip_speed(&a, 2000).unwrap();
    // No audio track yet: one is made.
    let s = p.detach_audio(&a).unwrap();
    let v = p.view();
    let (t, sound) = v.clip(&s).unwrap();
    assert_eq!((t.kind, t.name.as_str()), (TrackKind::Audio, "A1"));
    let (_, pic) = v.clip(&a).unwrap();
    assert!(pic.silent && !sound.silent);
    assert_eq!(
        (
            sound.start,
            sound.source_in,
            sound.duration,
            sound.speed,
            sound.volume_mb
        ),
        (pic.start, pic.source_in, pic.duration, 2000, -600)
    );
    // Twice is refused; split halves stay silent.
    assert_eq!(p.detach_audio(&a), Err(ProjectError::CannotDetach));
    let b = p.split_clip(&a, secs(3)).unwrap();
    assert!(p.view().clip(&b).unwrap().1.silent);
    // A second clip at the same time goes on a new track; a later one reuses A1.
    let v2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let c = p.insert_clip(&v2, &m, secs(2), secs(0), secs(2)).unwrap();
    let cs = p.detach_audio(&c).unwrap();
    assert_eq!(p.view().clip(&cs).unwrap().0.name, "A2");
    let d = p.insert_clip(&v2, &m, secs(20), secs(0), secs(2)).unwrap();
    let ds = p.detach_audio(&d).unwrap();
    assert_eq!(p.view().clip(&ds).unwrap().0.name, "A1");
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    // Undo restores the sound and removes the audio clip.
    assert_eq!(p.undo().unwrap().as_deref(), Some("Detach audio"));
    assert!(!p.view().clip(&d).unwrap().1.silent);
    assert!(p.view().clip(&ds).is_none());
    let title = p.insert_title(&v1, secs(40), secs(2), "Hi").unwrap();
    assert_eq!(p.detach_audio(&title), Err(ProjectError::CannotDetach));
}

#[test]
fn a_locked_track_refuses_every_clip_edit() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let b = p.insert_clip(&t, &m, secs(4), secs(10), secs(4)).unwrap();
    let other = p.add_track(TrackKind::Video, "V2").unwrap();
    let lock = TrackFlags {
        locked: true,
        ..TrackFlags::default()
    };
    p.set_track_flags(&t, lock).unwrap();
    assert!(p.view().track(&t).unwrap().flags.locked);
    let before = p.view();
    let locked = |r: Result<(), ProjectError>| {
        assert!(matches!(r, Err(ProjectError::TrackLocked(_))), "{r:?}")
    };
    locked(p.move_clip(&a, &t, secs(20)));
    locked(p.move_clip(&a, &other, secs(20)));
    locked(p.trim_clip(&a, TrimEdge::Tail, secs(-1)));
    locked(p.ripple_trim(&a, TrimEdge::Tail, secs(-1)));
    locked(p.roll_edit(&a, secs(1)));
    locked(p.set_clip_opacity(&a, 500));
    locked(p.delete_clip(&a));
    locked(p.ripple_delete(&a));
    locked(p.delete_clips(std::slice::from_ref(&b)));
    locked(p.split_clip(&a, secs(2)).map(|_| ()));
    locked(p.freeze_frame(&a, secs(1), secs(1)).map(|_| ()));
    locked(
        p.insert_clip(&t, &m, secs(30), secs(0), secs(1))
            .map(|_| ()),
    );
    locked(p.move_clips(&[(a.clone(), other.clone(), secs(10))]));
    assert_eq!(p.view(), before);
    // Copying from it is fine; pasting onto it is not.
    p.paste_clips(&[(a.clone(), other.clone(), secs(0))])
        .unwrap();
    locked(
        p.paste_clips(&[(a.clone(), t.clone(), secs(40))])
            .map(|_| ()),
    );
    p.set_track_flags(&t, TrackFlags::default()).unwrap();
    p.set_clip_opacity(&a, 500).unwrap();
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
}

#[test]
fn detach_audio_refuses_a_locked_track() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    let lock = TrackFlags {
        locked: true,
        ..TrackFlags::default()
    };
    p.set_track_flags(&t, lock).unwrap();
    let before = p.view();
    assert!(matches!(
        p.detach_audio(&a),
        Err(ProjectError::TrackLocked(_))
    ));
    assert_eq!(p.view(), before);
}

#[test]
fn reverse_mirrors_source_and_keys_and_undoes() {
    let (mut p, m, t) = setup();
    // 60 s of media; the clip plays 10..14 s.
    let a = p.insert_clip(&t, &m, secs(0), secs(10), secs(4)).unwrap();
    p.set_level_key(&a, Level::Opacity, secs(11), 500).unwrap();
    p.set_clip_reversed(&a, true).unwrap();
    let v = p.view();
    let c = v.clip(&a).unwrap().1;
    assert!(c.reversed);
    // Backwards, 14 s in is 46 s into the reversed media.
    assert_eq!(c.source_in, secs(46));
    assert_eq!(c.duration, secs(4));
    assert_eq!(c.opacity_keys[0].at, secs(49));
    // Saved and reopened, split keeps the flag on both parts.
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    let b = p.split_clip(&a, secs(1)).unwrap();
    assert!(p.view().clip(&b).unwrap().1.reversed);
    assert_eq!(p.view().clip(&b).unwrap().1.source_in, secs(47));
    p.undo().unwrap();
    // Forwards again gives back the original range.
    p.set_clip_reversed(&a, false).unwrap();
    let v = p.view();
    let c = v.clip(&a).unwrap().1;
    assert!(!c.reversed);
    assert_eq!(c.source_in, secs(10));
    assert_eq!(c.opacity_keys[0].at, secs(11));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Play forwards"));
    assert!(p.view().clip(&a).unwrap().1.reversed);
    // Titles cannot run backwards.
    let title = p.insert_title(&t, secs(20), secs(2), "Hi").unwrap();
    assert_eq!(
        p.set_clip_reversed(&title, true),
        Err(ProjectError::CannotReverse)
    );
}

#[test]
fn split_at_many_times_is_one_undo_step() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(10), secs(10)).unwrap();
    let ids = p
        .split_clip_at(&a, &[secs(7), secs(3), secs(3), secs(12), secs(0)])
        .unwrap();
    assert_eq!(ids.len(), 2);
    let v = p.view();
    let starts: Vec<_> = v
        .track(&t)
        .unwrap()
        .clips
        .iter()
        .map(|c| (c.start, c.source_in, c.duration))
        .collect();
    assert_eq!(
        starts,
        vec![
            (secs(0), secs(10), secs(3)),
            (secs(3), secs(13), secs(4)),
            (secs(7), secs(17), secs(3))
        ]
    );
    assert_eq!(v.clip(&ids[0]).unwrap().1.start, secs(3));
    assert_eq!(p.undo().unwrap().as_deref(), Some("Split at cuts"));
    assert_eq!(p.view().track(&t).unwrap().clips.len(), 1);
    assert_eq!(
        p.split_clip_at(&a, &[secs(20)]),
        Err(ProjectError::SplitOutside)
    );
}

#[test]
fn beats_are_kept_sorted_saved_and_undone() {
    let (mut p, _m, _t) = setup();
    assert!(p.view().beats.is_empty());
    p.set_beats(&[secs(2), secs(1), secs(1), Flicks(-5)])
        .unwrap();
    assert_eq!(p.view().beats, vec![secs(1), secs(2)]);
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    p.set_beats(&[]).unwrap();
    assert!(p.view().beats.is_empty());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Clear beats"));
    assert_eq!(p.view().beats.len(), 2);
    let many: Vec<Flicks> = (0..20_000).map(|i| Flicks(i64::from(i) * 1000)).collect();
    assert!(matches!(
        p.set_beats(&many),
        Err(ProjectError::TooManyBeats(_))
    ));
}

#[test]
fn mask_is_checked_saved_split_and_undone() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.mask, None);
    let oval = ClipMask {
        ellipse: true,
        x: 400,
        y: 500,
        width: 300,
        height: 600,
        feather: 50,
        invert: true,
    };
    p.set_clip_mask(&a, Some(oval)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.mask, Some(oval));
    let b = p.split_clip(&a, secs(2)).unwrap();
    assert_eq!(p.view().clip(&b).unwrap().1.mask, Some(oval));
    for bad in [
        ClipMask { width: 0, ..oval },
        ClipMask { x: 1001, ..oval },
        ClipMask {
            feather: 501,
            ..oval
        },
    ] {
        assert_eq!(
            p.set_clip_mask(&a, Some(bad)),
            Err(ProjectError::InvalidMask)
        );
    }
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    p.set_clip_mask(&a, None).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.mask, None);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Remove mask"));
    assert_eq!(p.view().clip(&a).unwrap().1.mask, Some(oval));
}

#[test]
fn curves_are_checked_saved_split_and_undone() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    assert!(p.view().clip(&a).unwrap().1.curves.is_identity());
    let s_curve = ClipCurves {
        master: vec![(0, 0), (250, 200), (750, 800), (1000, 1000)],
        blue: vec![(0, 50), (1000, 950)],
        ..ClipCurves::default()
    };
    p.set_clip_curves(&a, &s_curve).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.curves, s_curve);
    let b = p.split_clip(&a, secs(2)).unwrap();
    assert_eq!(p.view().clip(&b).unwrap().1.curves, s_curve);
    for bad in [
        ClipCurves {
            red: vec![(0, 0)],
            ..ClipCurves::default()
        },
        ClipCurves {
            red: vec![(500, 0), (500, 1000)],
            ..ClipCurves::default()
        },
        ClipCurves {
            green: vec![(0, 0), (1001, 1000)],
            ..ClipCurves::default()
        },
    ] {
        assert_eq!(
            p.set_clip_curves(&a, &bad),
            Err(ProjectError::InvalidCurves)
        );
    }
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    p.set_clip_curves(&a, &ClipCurves::default()).unwrap();
    assert!(p.view().clip(&a).unwrap().1.curves.is_identity());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Curves"));
    assert_eq!(p.view().clip(&a).unwrap().1.curves, s_curve);
}
