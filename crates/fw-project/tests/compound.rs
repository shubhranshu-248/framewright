use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind, TrimEdge};

fn secs(n: i64) -> Flicks {
    Flicks(Flicks::ONE_SECOND.raw() * n)
}

fn media(p: &mut Project, name: &str, video: bool) -> String {
    p.add_media(&MediaInfo {
        name: name.into(),
        fingerprint: format!("fp-{name}"),
        duration: secs(60),
        has_video: video,
        has_audio: true,
        still: false,
    })
    .unwrap()
}

/// V1: a 2-6, b 6-10. V2: logo 3-5. A1: music 2-12. Free clip c at 20.
fn setup() -> (Project, String, String, String, [String; 5]) {
    let mut p = Project::new(&ProjectSettings::default());
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let v2 = p.add_track(TrackKind::Video, "V2").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    let cam = media(&mut p, "cam.mp4", true);
    let song = media(&mut p, "song.wav", false);
    let a = p.insert_clip(&v1, &cam, secs(2), secs(0), secs(4)).unwrap();
    let b = p
        .insert_clip(&v1, &cam, secs(6), secs(10), secs(4))
        .unwrap();
    let logo = p
        .insert_clip(&v2, &cam, secs(3), secs(30), secs(2))
        .unwrap();
    let music = p
        .insert_clip(&a1, &song, secs(2), secs(0), secs(10))
        .unwrap();
    let c = p
        .insert_clip(&v1, &cam, secs(20), secs(0), secs(2))
        .unwrap();
    (p, v1, v2, a1, [a, b, logo, music, c])
}

#[test]
fn make_compound_folds_clips_into_one_clip_as_one_undo_step() {
    let (mut p, v1, _v2, a1, [a, b, logo, music, c]) = setup();
    let ids = vec![a.clone(), b.clone(), logo.clone(), music.clone()];
    let comp = p.make_compound(&ids, "Intro").unwrap();
    let view = p.view();
    let (host, clip) = view.clip(&comp).unwrap();
    assert_eq!(host.id, v1);
    assert_eq!(clip.start, secs(2));
    assert_eq!(clip.duration, secs(10));
    assert_eq!(clip.source_in, Flicks::ZERO);
    let info = view.media(&clip.media).unwrap();
    assert_eq!(info.name, "Intro");
    assert!(info.fingerprint.starts_with("seq:"));
    assert!(info.has_video && info.has_audio);
    assert_eq!(info.duration, secs(10));
    assert_eq!(view.track(&v1).unwrap().clips.len(), 2);
    assert!(view.track(&a1).unwrap().clips.is_empty());
    let seq = view.sequence(&view.sequences[0].id).unwrap();
    assert_eq!(seq.name, "Intro");
    assert_eq!(seq.tracks.len(), 3);
    assert_eq!(seq.tracks[0].name, "V1");
    assert_eq!(seq.tracks[0].clips[0].start, Flicks::ZERO);
    assert_eq!(seq.tracks[0].clips[1].start, secs(4));
    assert_eq!(seq.tracks[1].clips[0].start, secs(1));
    assert_eq!(seq.tracks[2].kind, TrackKind::Audio);
    // Clips inside stay addressable.
    assert_eq!(view.clip(&a).unwrap().0.id, seq.tracks[0].id);
    assert_eq!(view.clip(&c).unwrap().0.id, v1);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Make compound clip"));
    let back = p.view();
    assert!(back.sequences.is_empty());
    assert_eq!(back.clip(&a).unwrap().0.id, v1);
    assert_eq!(back.clip(&a).unwrap().1.start, secs(2));
}

#[test]
fn make_compound_refuses_what_it_cannot_fold() {
    let (mut p, v1, _, _, [a, _, _, _, _]) = setup();
    assert_eq!(p.make_compound(&[], "X"), Err(ProjectError::CannotCompound));
    assert_eq!(
        p.make_compound(&["nope".into()], "X"),
        Err(ProjectError::CannotCompound)
    );
    assert_eq!(
        p.make_compound(std::slice::from_ref(&a), " "),
        Err(ProjectError::CannotCompound)
    );
    let mut flags = p.view().track(&v1).unwrap().flags;
    flags.locked = true;
    p.set_track_flags(&v1, flags).unwrap();
    assert_eq!(
        p.make_compound(&[a], "X"),
        Err(ProjectError::TrackLocked(v1))
    );
}

#[test]
fn make_compound_refuses_a_place_another_clip_holds() {
    let (mut p, v1, v2, _, [a, b, logo, _, _]) = setup();
    // Logo on V2 spans 3-5; folding a (V1 2-6) and logo puts the compound on
    // V1 2-6, which is free once a leaves. Folding only logo and b would
    // put it on V1 3-10, where a still sits.
    assert_eq!(
        p.make_compound(&[logo.clone(), b.clone()], "X"),
        Err(ProjectError::Overlap(a.clone()))
    );
    let comp = p.make_compound(&[a, logo], "Y").unwrap();
    let view = p.view();
    assert_eq!(view.clip(&comp).unwrap().0.id, v1);
    assert!(view.track(&v2).unwrap().clips.is_empty());
}

#[test]
fn sound_only_compound_goes_on_the_audio_track() {
    let (mut p, _, _, a1, [_, _, _, music, _]) = setup();
    let comp = p.make_compound(&[music], "Bed").unwrap();
    let view = p.view();
    let (t, c) = view.clip(&comp).unwrap();
    assert_eq!(t.id, a1);
    let info = view.media(&c.media).unwrap();
    assert!(!info.has_video && info.has_audio);
}

#[test]
fn edits_inside_a_compound_work_and_stretch_its_media() {
    let (mut p, _, _, _, [a, b, logo, music, _]) = setup();
    let comp = p
        .make_compound(&[a.clone(), b.clone(), logo, music], "Intro")
        .unwrap();
    let view = p.view();
    let inner = view.sequences[0].tracks[0].id.clone();
    let media_id = view.clip(&comp).unwrap().1.media.clone();
    // Move b later inside: the sequence grows to 14 s.
    p.move_clip(&b, &inner, secs(10)).unwrap();
    let view = p.view();
    assert_eq!(view.media(&media_id).unwrap().duration, secs(14));
    assert_eq!(view.clip(&b).unwrap().1.start, secs(10));
    // The compound clip can now be trimmed out to the new end.
    p.trim_clip(&comp, TrimEdge::Tail, secs(4)).unwrap();
    assert_eq!(p.view().clip(&comp).unwrap().1.duration, secs(14));
    // Media that a compound uses inside cannot be removed.
    let cam = p.view().clip(&a).unwrap().1.media.clone();
    assert!(matches!(
        p.remove_media(&cam),
        Err(ProjectError::MediaInUse(_))
    ));
}

#[test]
fn break_compound_puts_back_the_part_it_shows() {
    let (mut p, v1, v2, a1, [a, b, logo, music, _]) = setup();
    let comp = p
        .make_compound(
            &[a.clone(), b.clone(), logo.clone(), music.clone()],
            "Intro",
        )
        .unwrap();
    // Show only 3-8 of the 0-10 inside (timeline 5-10 after trimming the
    // start by 3 s and the end by 2 s).
    p.trim_clip(&comp, TrimEdge::Head, secs(3)).unwrap();
    p.trim_clip(&comp, TrimEdge::Tail, Flicks(-secs(2).raw()))
        .unwrap();
    let c = p.view().clip(&comp).unwrap().1.clone();
    assert_eq!(
        (c.start, c.duration, c.source_in),
        (secs(5), secs(5), secs(3))
    );
    let out = p.break_compound(&comp).unwrap();
    assert_eq!(out.len(), 3);
    let view = p.view();
    assert!(view.sequences.is_empty());
    assert!(
        view.media
            .iter()
            .all(|(_, m)| !m.fingerprint.starts_with("seq:"))
    );
    let t1 = view.track(&v1).unwrap();
    // a (inner 0-4) shows 3-4 -> 5-6, source moved on by 3 s; b (4-8) -> 6-10.
    let spans: Vec<_> = t1
        .clips
        .iter()
        .map(|c| (c.start, c.duration, c.source_in))
        .collect();
    assert_eq!(
        spans,
        vec![
            (secs(5), secs(1), secs(3)),
            (secs(6), secs(4), secs(10)),
            (secs(20), secs(2), secs(0)),
        ]
    );
    // logo (inner 1-3) is outside 3-8: gone.
    assert!(view.track(&v2).unwrap().clips.is_empty());
    let m = &view.track(&a1).unwrap().clips;
    assert_eq!(
        (m[0].start, m[0].duration, m[0].source_in),
        (secs(5), secs(5), secs(3))
    );
    assert_eq!(
        p.undo().unwrap().as_deref(),
        Some("Break apart compound clip")
    );
    assert_eq!(p.view().sequences.len(), 1);
}

#[test]
fn break_compound_uses_a_new_track_when_the_old_one_is_taken() {
    let (mut p, v1, v2, _, [_, _, logo, _, _]) = setup();
    let comp = p.make_compound(&[logo], "Logo").unwrap();
    assert_eq!(p.view().clip(&comp).unwrap().0.id, v2);
    // Move the compound to V1's free stretch at 12 s; V2 stays free, so
    // it goes back to V2.
    p.move_clip(&comp, &v1, secs(12)).unwrap();
    let mut cam = String::new();
    {
        let view = p.view();
        for (id, m) in &view.media {
            if m.name == "cam.mp4" {
                cam = id.clone();
            }
        }
    }
    // Fill V2 where it would land.
    p.insert_clip(&v2, &cam, secs(12), secs(0), secs(2))
        .unwrap();
    let before = p.view().tracks.len();
    let out = p.break_compound(&comp).unwrap();
    let view = p.view();
    assert_eq!(view.tracks.len(), before + 1);
    let (t, c) = view.clip(&out[0]).unwrap();
    assert_eq!(t.name, "V2");
    assert_ne!(t.id, v2);
    assert_eq!(c.start, secs(12));
}

#[test]
fn a_copied_compound_keeps_its_sequence_when_one_is_broken() {
    let (mut p, v1, _, _, [a, _, _, _, _]) = setup();
    let comp = p.make_compound(&[a], "A").unwrap();
    let copy = p
        .paste_clips(&[(comp.clone(), v1.clone(), secs(30))])
        .unwrap()
        .remove(0);
    p.break_compound(&comp).unwrap();
    let view = p.view();
    assert_eq!(view.sequences.len(), 1);
    assert!(view.clip(&copy).is_some());
    assert_eq!(view.sequences[0].tracks[0].clips.len(), 1);
}

#[test]
fn compound_survives_save_and_open() {
    let (mut p, _, _, _, [a, b, _, _, _]) = setup();
    p.make_compound(&[a, b], "Pair").unwrap();
    let bytes = p.to_bytes().unwrap();
    let q = Project::from_bytes(&bytes).unwrap();
    assert_eq!(q.view().sequences, p.view().sequences);
    p.rename_sequence(&p.view().sequences[0].id.clone(), "Duo")
        .unwrap();
    let view = p.view();
    assert_eq!(view.sequences[0].name, "Duo");
    assert_eq!(view.media(&view.sequences[0].media).unwrap().name, "Duo");
}

#[test]
fn a_track_can_be_added_inside_a_compound() {
    let (mut p, _, _, _, [a, _, _, _, _]) = setup();
    p.make_compound(&[a], "A").unwrap();
    let seq = p.view().sequences[0].id.clone();
    let before = p.view().tracks.len();
    let t = p.add_sequence_track(&seq, TrackKind::Video, "V2").unwrap();
    let view = p.view();
    assert_eq!(view.tracks.len(), before);
    assert_eq!(view.sequences[0].tracks.last().unwrap().id, t);
    assert_eq!(view.sequence_of_track(&t).unwrap().id, seq);
    assert_eq!(
        p.add_sequence_track("s-none", TrackKind::Video, "X"),
        Err(ProjectError::NotACompound)
    );
}
