use fw_project::{
    ClipQualifier, Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind,
};

fn secs(s: i64) -> Flicks {
    Flicks::ONE_SECOND * s
}

fn setup() -> (Project, String, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "park.mp4".into(),
            fingerprint: "fp-park".into(),
            duration: secs(60),
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    (p, m, t)
}

const GRASS: ClipQualifier = ClipQualifier {
    hue: 110,
    hue_width: 40,
    sat_min: 150,
    sat_max: 1000,
    luma_min: 50,
    luma_max: 950,
    soft: 100,
    hue_shift: -20,
    sat: 1300,
    luma: -50,
};

#[test]
fn qualifier_is_checked_saved_split_and_undone() {
    let (mut p, m, t) = setup();
    let a = p.insert_clip(&t, &m, secs(0), secs(0), secs(4)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.qualifier, None);
    p.set_clip_qualifier(&a, Some(GRASS)).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.qualifier, Some(GRASS));
    let b = p.split_clip(&a, secs(2)).unwrap();
    assert_eq!(p.view().clip(&b).unwrap().1.qualifier, Some(GRASS));
    for bad in [
        ClipQualifier { hue: 360, ..GRASS },
        ClipQualifier {
            hue_width: 0,
            ..GRASS
        },
        ClipQualifier {
            sat_min: 600,
            sat_max: 500,
            ..GRASS
        },
        ClipQualifier {
            luma_max: 1001,
            ..GRASS
        },
        ClipQualifier { soft: 501, ..GRASS },
        ClipQualifier {
            hue_shift: 181,
            ..GRASS
        },
        ClipQualifier { sat: 2001, ..GRASS },
        ClipQualifier {
            luma: -501,
            ..GRASS
        },
    ] {
        assert_eq!(
            p.set_clip_qualifier(&a, Some(bad)),
            Err(ProjectError::InvalidQualifier)
        );
    }
    let reopened = Project::from_bytes(&p.to_bytes().unwrap()).unwrap();
    assert_eq!(reopened.view(), p.view());
    p.set_clip_qualifier(&a, None).unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.qualifier, None);
    assert_eq!(p.undo().unwrap().as_deref(), Some("Remove qualifier"));
    assert_eq!(p.view().clip(&a).unwrap().1.qualifier, Some(GRASS));
}

#[test]
fn qualifier_text_round_trips_and_rejects_junk() {
    assert_eq!(ClipQualifier::from_text(&GRASS.to_text()), Some(GRASS));
    assert_eq!(GRASS.to_text(), "110:40:150:1000:50:950:100:-20:1300:-50");
    for junk in [
        "",
        "1:2:3",
        "110:40:150:1000:50:950:100:-20:1300:-50:9",
        "a:40:150:1000:50:950:100:-20:1300:-50",
        "400:40:150:1000:50:950:100:-20:1300:-50",
    ] {
        assert_eq!(ClipQualifier::from_text(junk), None, "{junk}");
    }
}
