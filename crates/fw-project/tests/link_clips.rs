use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn setup() -> (Project, String, String) {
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
    (p, v1, a)
}

fn link(p: &Project, id: &str) -> String {
    p.view().clip(id).unwrap().1.link.clone()
}

#[test]
fn detached_sound_stays_linked_to_its_picture() {
    let (mut p, _, a) = setup();
    let s = p.detach_audio(&a).unwrap();
    assert!(!link(&p, &a).is_empty());
    assert_eq!(link(&p, &a), link(&p, &s));
    assert_eq!(p.unlink_clips(std::slice::from_ref(&s)).unwrap(), 2);
    assert!(link(&p, &a).is_empty() && link(&p, &s).is_empty());
    assert_eq!(p.undo().unwrap().as_deref(), Some("Unlink clips"));
    assert_eq!(link(&p, &a), link(&p, &s));
}

#[test]
fn splitting_linked_clips_together_links_their_right_parts() {
    let (mut p, _, a) = setup();
    let s = p.detach_audio(&a).unwrap();
    let old = link(&p, &a);
    let ids = p.split_clips(&[a.clone(), s.clone()], secs(4.0)).unwrap();
    assert_eq!(link(&p, &a), old);
    assert_eq!(link(&p, &s), old);
    let fresh = link(&p, &ids[0]);
    assert!(!fresh.is_empty() && fresh != old);
    assert_eq!(link(&p, &ids[1]), fresh);
    // Cutting one alone leaves its right part unlinked.
    let lone = p.split_clip(&a, secs(2.0)).unwrap();
    assert!(link(&p, &lone).is_empty());
}

#[test]
fn links_two_or_more_clips_as_one_group() {
    let (mut p, _, a) = setup();
    let b = p.split_clip(&a, secs(5.0)).unwrap();
    assert!(matches!(
        p.link_clips(std::slice::from_ref(&a)),
        Err(ProjectError::CannotLink)
    ));
    assert!(matches!(
        p.link_clips(&[a.clone(), a.clone()]),
        Err(ProjectError::CannotLink)
    ));
    let l = p.link_clips(&[a.clone(), b.clone()]).unwrap();
    assert_eq!(link(&p, &a), l);
    assert_eq!(link(&p, &b), l);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Link clips"));
    assert!(link(&p, &a).is_empty());
    assert_eq!(p.unlink_clips(&[a.clone(), b.clone()]).unwrap(), 0);
}

#[test]
fn pasted_copies_link_to_each_other_not_to_the_originals() {
    let (mut p, v1, a) = setup();
    let s = p.detach_audio(&a).unwrap();
    let a1 = p.view().clip(&s).unwrap().0.id.clone();
    let old = link(&p, &a);
    let both = p
        .paste_clips(&[
            (a.clone(), v1.clone(), secs(20.0)),
            (s.clone(), a1.clone(), secs(20.0)),
        ])
        .unwrap();
    let fresh = link(&p, &both[0]);
    assert!(!fresh.is_empty() && fresh != old);
    assert_eq!(link(&p, &both[1]), fresh);
    let one = p.paste_clips(&[(a.clone(), v1, secs(40.0))]).unwrap();
    assert!(link(&p, &one[0]).is_empty());
    assert_eq!(link(&p, &a), old);
}
