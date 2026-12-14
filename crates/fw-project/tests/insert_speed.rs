//! Run by hand: cargo test --release -p fw-project --test insert_speed -- --ignored --nocapture
use fw_project::{Flicks, MediaInfo, Project, ProjectSettings, TrackKind};
use std::time::Instant;

#[test]
#[ignore]
fn inserting_two_thousand_clips() {
    let mut p = Project::new(&ProjectSettings::default());
    let m = p
        .add_media(&MediaInfo {
            name: "a.mp4".into(),
            fingerprint: "fp".into(),
            duration: Flicks::ONE_SECOND * 10,
            has_video: true,
            has_audio: true,
            still: false,
        })
        .unwrap();
    let t = p.add_track(TrackKind::Video, "V1").unwrap();
    let start = Instant::now();
    let mut last = Instant::now();
    for i in 0..2000i64 {
        p.insert_clip(
            &t,
            &m,
            Flicks::ONE_SECOND * i,
            Flicks::ZERO,
            Flicks::ONE_SECOND,
        )
        .unwrap();
        if i % 500 == 499 {
            println!("{} clips: last 500 took {:?}", i + 1, last.elapsed());
            last = Instant::now();
        }
    }
    println!("total {:?}", start.elapsed());
    let v = Instant::now();
    let _ = p.view();
    println!("view {:?}", v.elapsed());
}
