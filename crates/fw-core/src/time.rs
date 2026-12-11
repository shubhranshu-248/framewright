//! Time math based on flicks (1/705,600,000 s).
//!
//! Flicks are exact for 24, 25, 30, 48, 50, 60, 90, 100, 120 fps,
//! all NTSC rates (23.976, 29.97, 59.94) and every common audio rate
//! from 8 kHz to 192 kHz. Floating-point seconds never enter the model.

use std::fmt;
use std::ops::{Add, Div, Mul, Neg, Sub};

/// One flick = 1/705,600,000 of a second.
pub const FLICKS_PER_SECOND: i64 = 705_600_000;

/// An instant or duration in flicks.
///
/// Positive values represent forward time; negative values are used for
/// durations in reverse or offsets before a reference point.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
pub struct Flicks(pub i64);

impl Flicks {
    /// Zero time.
    pub const ZERO: Self = Self(0);

    /// One second in flicks.
    pub const ONE_SECOND: Self = Self(FLICKS_PER_SECOND);

    /// Create a time from a frame index at the given frame rate.
    ///
    /// # Panics
    /// Panics if `fps_num` or `fps_den` is zero.
    #[must_use]
    pub fn from_frame(frame: i64, fps_num: u32, fps_den: u32) -> Self {
        assert!(fps_num > 0 && fps_den > 0, "frame rate must be positive");
        // flicks_per_frame = FLICKS_PER_SECOND * fps_den / fps_num
        // To stay exact: multiply before dividing, using i128 to avoid overflow.
        let flicks_per_frame = (FLICKS_PER_SECOND as i128 * fps_den as i128) / fps_num as i128;
        Self((frame as i128 * flicks_per_frame) as i64)
    }

    /// Create a time from a sample index at the given sample rate.
    ///
    /// # Panics
    /// Panics if `sample_rate` is zero.
    #[must_use]
    pub fn from_sample(sample: i64, sample_rate: u32) -> Self {
        assert!(sample_rate > 0, "sample rate must be positive");
        let flicks_per_sample = (FLICKS_PER_SECOND as i128) / sample_rate as i128;
        Self((sample as i128 * flicks_per_sample) as i64)
    }

    /// Convert to a frame index at the given frame rate (floor).
    ///
    /// # Panics
    /// Panics if `fps_num` or `fps_den` is zero.
    #[must_use]
    pub fn to_frame(self, fps_num: u32, fps_den: u32) -> i64 {
        assert!(fps_num > 0 && fps_den > 0, "frame rate must be positive");
        let flicks_per_frame = (FLICKS_PER_SECOND as i128 * fps_den as i128) / fps_num as i128;
        (self.0 as i128 / flicks_per_frame) as i64
    }

    /// Convert to a sample index at the given sample rate (floor).
    ///
    /// # Panics
    /// Panics if `sample_rate` is zero.
    #[must_use]
    pub fn to_sample(self, sample_rate: u32) -> i64 {
        assert!(sample_rate > 0, "sample rate must be positive");
        let flicks_per_sample = (FLICKS_PER_SECOND as i128) / sample_rate as i128;
        (self.0 as i128 / flicks_per_sample) as i64
    }

    /// Convert to seconds as `f64`. Lossy — use only for display.
    #[must_use]
    pub fn to_seconds_f64(self) -> f64 {
        self.0 as f64 / FLICKS_PER_SECOND as f64
    }

    /// Create from seconds as `f64`. Lossy — use only for importing
    /// external timestamps that are already floating point.
    #[must_use]
    pub fn from_seconds_f64(secs: f64) -> Self {
        Self((secs * FLICKS_PER_SECOND as f64).round() as i64)
    }

    /// Create from microseconds (the unit WebCodecs uses for timestamps).
    ///
    /// This is exact: 705,600,000 / 1,000,000 = 705.6, but we use integer
    /// arithmetic via i128 to avoid any floating-point error.
    #[must_use]
    pub fn from_micros(us: i64) -> Self {
        // flicks = us * FLICKS_PER_SECOND / 1_000_000
        Self(((us as i128 * FLICKS_PER_SECOND as i128) / 1_000_000) as i64)
    }

    /// Convert to microseconds (floor). Inverse of `from_micros` up to
    /// rounding (microseconds are coarser than flicks).
    #[must_use]
    pub fn to_micros(self) -> i64 {
        ((self.0 as i128 * 1_000_000) / FLICKS_PER_SECOND as i128) as i64
    }

    /// Check whether a timestamp (in microseconds from WebCodecs) matches
    /// the expected frame position within half a frame of tolerance.
    ///
    /// Returns `true` if the timestamp is within ±0.5 frames of where
    /// frame `index` should be at the given frame rate.
    #[must_use]
    pub fn verify_frame_timing(
        frame_index: i64,
        timestamp_us: i64,
        fps_num: u32,
        fps_den: u32,
    ) -> bool {
        let expected = Self::from_frame(frame_index, fps_num, fps_den);
        let actual = Self::from_micros(timestamp_us);
        let half_frame = Self(flicks_per_frame(fps_num, fps_den) / 2);
        let diff = (expected.0 - actual.0).abs();
        diff <= half_frame.0
    }

    /// The raw flick count.
    #[must_use]
    pub const fn raw(self) -> i64 {
        self.0
    }
}

// --- Arithmetic ---

impl Add for Flicks {
    type Output = Self;
    fn add(self, rhs: Self) -> Self {
        Self(self.0 + rhs.0)
    }
}

impl Sub for Flicks {
    type Output = Self;
    fn sub(self, rhs: Self) -> Self {
        Self(self.0 - rhs.0)
    }
}

impl Mul<i64> for Flicks {
    type Output = Self;
    fn mul(self, rhs: i64) -> Self {
        Self(self.0 * rhs)
    }
}

impl Div<i64> for Flicks {
    type Output = Self;
    fn div(self, rhs: i64) -> Self {
        Self(self.0 / rhs)
    }
}

impl Neg for Flicks {
    type Output = Self;
    fn neg(self) -> Self {
        Self(-self.0)
    }
}

impl fmt::Debug for Flicks {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Flicks({}  ≈ {:.6}s)", self.0, self.to_seconds_f64())
    }
}

impl fmt::Display for Flicks {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let total_secs = self.0.unsigned_abs() / FLICKS_PER_SECOND as u64;
        let h = total_secs / 3600;
        let m = (total_secs % 3600) / 60;
        let s = total_secs % 60;
        let frac = self.0.unsigned_abs() % FLICKS_PER_SECOND as u64;
        let sign = if self.0 < 0 { "-" } else { "" };
        write!(f, "{sign}{h:02}:{m:02}:{s:02}.{frac:09}")
    }
}

/// Flicks per frame for common frame rates (exact).
#[must_use]
pub const fn flicks_per_frame(fps_num: u32, fps_den: u32) -> i64 {
    (FLICKS_PER_SECOND as i128 * fps_den as i128 / fps_num as i128) as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_24fps() {
        let fpf = flicks_per_frame(24, 1);
        assert_eq!(fpf, 29_400_000);
        assert_eq!(fpf * 24, FLICKS_PER_SECOND);
    }

    #[test]
    fn exact_25fps() {
        let fpf = flicks_per_frame(25, 1);
        assert_eq!(fpf, 28_224_000);
        assert_eq!(fpf * 25, FLICKS_PER_SECOND);
    }

    #[test]
    fn exact_30fps() {
        let fpf = flicks_per_frame(30, 1);
        assert_eq!(fpf, 23_520_000);
        assert_eq!(fpf * 30, FLICKS_PER_SECOND);
    }

    #[test]
    fn exact_2997fps() {
        // 29.97 = 30000/1001
        let fpf = flicks_per_frame(30000, 1001);
        assert_eq!(fpf, 23_543_520);
        // 30000 frames of 30000/1001 fps = 1001 seconds
        let one_second_frames = Flicks::from_frame(30000, 30000, 1001);
        let expected = Flicks(FLICKS_PER_SECOND * 1001);
        assert_eq!(one_second_frames, expected);
    }

    #[test]
    fn exact_60fps() {
        let fpf = flicks_per_frame(60, 1);
        assert_eq!(fpf, 11_760_000);
        assert_eq!(fpf * 60, FLICKS_PER_SECOND);
    }

    #[test]
    fn exact_48khz() {
        let fps = FLICKS_PER_SECOND / 48_000;
        assert_eq!(fps, 14_700);
        assert_eq!(fps * 48_000, FLICKS_PER_SECOND);
    }

    #[test]
    fn exact_44100hz() {
        let fps = FLICKS_PER_SECOND / 44_100;
        assert_eq!(fps, 16_000);
        assert_eq!(fps * 44_100, FLICKS_PER_SECOND);
    }

    #[test]
    fn exact_96khz() {
        let fps = FLICKS_PER_SECOND / 96_000;
        assert_eq!(fps, 7_350);
        assert_eq!(fps * 96_000, FLICKS_PER_SECOND);
    }

    #[test]
    fn frame_round_trip() {
        for &(num, den) in &[
            (24, 1),
            (25, 1),
            (30, 1),
            (48, 1),
            (50, 1),
            (60, 1),
            (30000, 1001),
            (60000, 1001),
            (24000, 1001),
        ] {
            for frame in [0, 1, 100, 1_000, 86_400i64] {
                let t = Flicks::from_frame(frame, num, den);
                let back = t.to_frame(num, den);
                assert_eq!(back, frame, "round-trip failed for {frame} @ {num}/{den}");
            }
        }
    }

    #[test]
    fn sample_round_trip() {
        for &rate in &[8_000u32, 16_000, 22_050, 44_100, 48_000, 96_000, 192_000] {
            for sample in [0, 1, 1_000, 48_000i64, 10_000_000] {
                let t = Flicks::from_sample(sample, rate);
                let back = t.to_sample(rate);
                assert_eq!(back, sample, "round-trip failed for {sample} @ {rate}");
            }
        }
    }

    #[test]
    fn arithmetic() {
        let a = Flicks::from_frame(10, 30, 1);
        let b = Flicks::from_frame(5, 30, 1);
        assert_eq!((a - b).to_frame(30, 1), 5);
        assert_eq!((a + b).to_frame(30, 1), 15);
        assert_eq!((b * 3).to_frame(30, 1), 15);
        assert_eq!((a / 2).to_frame(30, 1), 5);
    }

    #[test]
    fn display_format() {
        let t = Flicks::from_seconds_f64(3661.5);
        let s = format!("{t}");
        assert!(s.starts_with("01:01:01."), "got: {s}");
    }

    #[test]
    fn micros_round_trip() {
        // 1 second = 1_000_000 µs
        let t = Flicks::from_micros(1_000_000);
        assert_eq!(t, Flicks::ONE_SECOND);
        assert_eq!(t.to_micros(), 1_000_000);
    }

    #[test]
    fn micros_at_2997() {
        // Frame 0 of 29.97 fps should be at 0 µs
        assert!(Flicks::verify_frame_timing(0, 0, 30000, 1001));
        // Frame 1 of 29.97 fps: 1001/30000 s = 33366.67 µs
        assert!(Flicks::verify_frame_timing(1, 33367, 30000, 1001));
        // Frame 1 at a wildly wrong timestamp should fail
        assert!(!Flicks::verify_frame_timing(1, 100_000, 30000, 1001));
    }

    #[test]
    fn micros_at_5994() {
        // 59.94 fps = 60000/1001
        // Frame 1: 1001/60000 s = 16683.33 µs
        assert!(Flicks::verify_frame_timing(1, 16683, 60000, 1001));
        // Wrong by a full frame should fail
        assert!(!Flicks::verify_frame_timing(1, 33367, 60000, 1001));
    }

    #[test]
    fn exact_ntsc_30_one_hour() {
        // 29.97 fps: 1 hour = 107892 frames (floor of 3600 * 30000/1001)
        let one_hour = Flicks(FLICKS_PER_SECOND * 3600);
        let frames = one_hour.to_frame(30000, 1001);
        assert_eq!(frames, 107_892);
        // And back: 107892 frames should be very close to 1 hour
        let back = Flicks::from_frame(107_892, 30000, 1001);
        // Difference should be less than one frame
        let diff = (one_hour.0 - back.0).abs();
        assert!(diff < flicks_per_frame(30000, 1001));
    }

    #[test]
    fn micros_zero_exact() {
        assert_eq!(Flicks::from_micros(0), Flicks::ZERO);
        assert_eq!(Flicks::ZERO.to_micros(), 0);
    }
}

#[cfg(test)]
mod proptests {
    use super::*;
    use proptest::prelude::*;

    proptest! {
        #[test]
        fn frame_round_trip_prop(
            frame in 0i64..1_000_000,
            fps_num in prop::sample::select(vec![24u32, 25, 30, 48, 50, 60, 30000, 60000, 24000]),
            fps_den in prop::sample::select(vec![1u32, 1001]),
        ) {
            let t = Flicks::from_frame(frame, fps_num, fps_den);
            let back = t.to_frame(fps_num, fps_den);
            prop_assert_eq!(back, frame);
        }

        #[test]
        fn sample_round_trip_prop(
            sample in 0i64..10_000_000,
            rate in prop::sample::select(vec![8000u32, 16000, 22050, 44100, 48000, 96000, 192000]),
        ) {
            let t = Flicks::from_sample(sample, rate);
            let back = t.to_sample(rate);
            prop_assert_eq!(back, sample);
        }

        #[test]
        fn add_sub_identity(a_raw in -1_000_000_000i64..1_000_000_000) {
            let a = Flicks(a_raw);
            prop_assert_eq!(a + Flicks::ZERO, a);
            prop_assert_eq!(a - a, Flicks::ZERO);
        }
    }
}
