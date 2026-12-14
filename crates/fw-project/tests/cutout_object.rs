use fw_project::{Flicks, MediaInfo, Project, ProjectError, ProjectSettings, TrackKind};

fn clip() -> (Project, String) {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "dog.mp4".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: false,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let c = p
        .insert_clip(&t, &m, Flicks::ZERO, Flicks::ZERO, Flicks::ONE_SECOND * 4)
        .unwrap();
    (p, c)
}

#[test]
fn a_picked_object_is_kept_through_splits_and_undo() {
    let (mut p, c) = clip();
    p.set_clip_cutout_object(&c, 420, 610, Flicks::ONE_SECOND)
        .unwrap();
    let v = p.view();
    let got = v.clip(&c).unwrap().1;
    assert_eq!(got.cutout, "object");
    assert_eq!(
        got.cutout_at,
        format!("420,610,{}", Flicks::ONE_SECOND.raw())
    );
    let right = p.split_clip(&c, Flicks::ONE_SECOND * 2).unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.cutout_at, got.cutout_at);
    // Choosing another kind forgets the point.
    p.set_clip_cutout(&right, "people").unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.cutout_at, "");
    p.undo().unwrap();
    assert_eq!(p.view().clip(&right).unwrap().1.cutout, "object");
}

#[test]
fn a_point_outside_the_frame_is_refused() {
    let (mut p, c) = clip();
    assert_eq!(
        p.set_clip_cutout_object(&c, 1001, 0, Flicks::ZERO),
        Err(ProjectError::InvalidCutout)
    );
    assert_eq!(
        p.set_clip_cutout_object(&c, 0, 0, Flicks(-1)),
        Err(ProjectError::InvalidCutout)
    );
    assert_eq!(p.view().clip(&c).unwrap().1.cutout, "");
}
