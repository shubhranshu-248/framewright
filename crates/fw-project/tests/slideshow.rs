use fw_project::{
    Flicks, MediaInfo, Project, ProjectError, ProjectSettings, Slide, SlideMusic, TrackKind,
    Transform, TransformKey,
};

fn secs(s: f64) -> Flicks {
    Flicks::from_seconds_f64(s)
}

fn media(p: &mut Project, name: &str, duration: f64, video: bool, still: bool) -> String {
    p.add_media(&MediaInfo {
        name: name.into(),
        fingerprint: format!("fp-{name}"),
        duration: secs(duration),
        has_video: video,
        has_audio: !video,
        still,
    })
    .unwrap()
}

fn zoom() -> Vec<TransformKey> {
    vec![
        TransformKey {
            at: Flicks::ZERO,
            transform: Transform::default(),
            ease: Default::default(),
        },
        TransformKey {
            at: secs(3.0),
            transform: Transform {
                scale: 1120,
                ..Transform::default()
            },
            ease: Default::default(),
        },
    ]
}

fn slide(m: &str, d: f64, transition: Option<f64>) -> Slide {
    Slide {
        media: m.into(),
        duration: secs(d),
        keys: zoom(),
        transition: transition.map(|t| (secs(t), "cross".to_string())),
    }
}

#[test]
fn places_pictures_moves_transitions_and_music_in_one_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let a = media(&mut p, "a.jpg", 5.0, true, true);
    let b = media(&mut p, "b.jpg", 5.0, true, true);
    let song = media(&mut p, "song.mp3", 60.0, false, false);
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    let music = SlideMusic {
        track: a1.clone(),
        media: song,
        duration: secs(6.0),
        fade_out: secs(2.0),
    };
    let ids = p
        .make_slideshow(
            &v1,
            secs(1.0),
            &[slide(&a, 3.0, None), slide(&b, 3.0, Some(0.5))],
            Some(&music),
        )
        .unwrap();
    assert_eq!(ids.len(), 3);
    let view = p.view();
    let (_, first) = view.clip(&ids[0]).unwrap();
    let (_, second) = view.clip(&ids[1]).unwrap();
    let (track, tune) = view.clip(&ids[2]).unwrap();
    assert_eq!((first.start, first.duration), (secs(1.0), secs(3.0)));
    assert_eq!(second.start, secs(4.0));
    assert_eq!(first.transform_keys.len(), 2);
    assert_eq!(second.dissolve, secs(0.5));
    assert_eq!(second.dissolve_kind, "cross");
    assert_eq!(first.dissolve, Flicks::ZERO);
    assert_eq!(track.id, a1);
    assert_eq!(
        (tune.start, tune.duration, tune.fade_out),
        (secs(1.0), secs(6.0), secs(2.0))
    );

    assert_eq!(p.undo().unwrap().as_deref(), Some("Slideshow"));
    assert!(p.view().tracks.iter().all(|t| t.clips.is_empty()));
}

#[test]
fn refuses_bad_slideshows() {
    let mut p = Project::new(&ProjectSettings::default());
    let a = media(&mut p, "a.jpg", 5.0, true, true);
    let v1 = p.add_track(TrackKind::Video, "V1").unwrap();
    let a1 = p.add_track(TrackKind::Audio, "A1").unwrap();
    assert_eq!(
        p.make_slideshow(&v1, Flicks::ZERO, &[], None),
        Err(ProjectError::InvalidSlideshow)
    );
    assert_eq!(
        p.make_slideshow(&a1, Flicks::ZERO, &[slide(&a, 3.0, None)], None),
        Err(ProjectError::InvalidSlideshow)
    );
    assert_eq!(
        p.make_slideshow(&v1, Flicks::ZERO, &[slide(&a, 0.0, None)], None),
        Err(ProjectError::InvalidSlideshow)
    );
    // A transition longer than the picture before it.
    assert_eq!(
        p.make_slideshow(
            &v1,
            Flicks::ZERO,
            &[slide(&a, 1.0, None), slide(&a, 3.0, Some(2.0))],
            None
        ),
        Err(ProjectError::InvalidDissolve)
    );
    let mut odd = slide(&a, 3.0, None);
    odd.transition = Some((secs(0.5), "sparkle".into()));
    assert_eq!(
        p.make_slideshow(&v1, Flicks::ZERO, &[slide(&a, 1.0, None), odd], None),
        Err(ProjectError::InvalidDissolve)
    );
    assert!(p.view().tracks.iter().all(|t| t.clips.is_empty()));
}
