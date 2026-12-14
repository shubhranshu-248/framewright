use fw_project::{Flicks, Project, ProjectError, ProjectSettings, TrackKind};

#[test]
fn many_titles_move_in_one_undo_step() {
    let mut p = Project::new(&ProjectSettings::default());
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_title(&t, Flicks::ZERO, Flicks::ONE_SECOND, "One")
        .unwrap();
    let b = p
        .insert_title(&t, Flicks::ONE_SECOND, Flicks::ONE_SECOND, "Two")
        .unwrap();
    let mut sa = p.view().clip(&a).unwrap().1.title.clone().unwrap();
    let mut sb = p.view().clip(&b).unwrap().1.title.clone().unwrap();
    sa.y = 700;
    sb.y = 650;
    p.set_titles(&[(a.clone(), sa), (b.clone(), sb)], "Move titles clear")
        .unwrap();
    assert_eq!(p.view().clip(&a).unwrap().1.title.as_ref().unwrap().y, 700);
    assert_eq!(p.view().clip(&b).unwrap().1.title.as_ref().unwrap().y, 650);
    assert_eq!(
        p.history().last().map(String::as_str),
        Some("Move titles clear")
    );
    p.undo().unwrap();
    assert_ne!(p.view().clip(&a).unwrap().1.title.as_ref().unwrap().y, 700);
    assert_ne!(p.view().clip(&b).unwrap().1.title.as_ref().unwrap().y, 650);
}

#[test]
fn an_unknown_clip_changes_nothing() {
    let mut p = Project::new(&ProjectSettings::default());
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let a = p
        .insert_title(&t, Flicks::ZERO, Flicks::ONE_SECOND, "One")
        .unwrap();
    let mut s = p.view().clip(&a).unwrap().1.title.clone().unwrap();
    let y = s.y;
    s.y = 100;
    let err = p
        .set_titles(&[(a.clone(), s.clone()), ("nope".into(), s)], "Move")
        .unwrap_err();
    assert!(matches!(err, ProjectError::UnknownClip(_)));
    assert_eq!(p.view().clip(&a).unwrap().1.title.as_ref().unwrap().y, y);
}
