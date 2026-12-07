//! Audio master clock.
//!
//! The AudioWorklet publishes `samples_played` into a SharedArrayBuffer.
//! The engine reads it each vsync and converts to time:
//!
//!   t = samples_played / sample_rate + output_latency
//!
//! This module provides the conversion and the drift measurement.

use fw_core::time::{Flicks, FLICKS_PER_SECOND};

/// State of the audio clock.
#[derive(Debug, Clone)]
pub struct AudioClock {
    /// Sample rate in Hz (e.g. 48000).
    sample_rate: u32,
    /// Output latency in seconds (from `AudioContext.outputLatency`).
    output_latency_secs: f64,
    /// Output latency in flicks (precomputed).
    output_latency_flicks: i64,
}

impl AudioClock {
    /// Create a new audio clock.
    ///
    /// `sample_rate` is the AudioContext sample rate (usually 48000).
    /// `output_latency_secs` is `AudioContext.outputLatency` (browser-reported).
    pub fn new(sample_rate: u32, output_latency_secs: f64) -> Self {
        let output_latency_flicks =
            (output_latency_secs * FLICKS_PER_SECOND as f64).round() as i64;
        Self {
            sample_rate,
            output_latency_secs,
            output_latency_flicks,
        }
    }

    /// Convert a sample count to playback time in flicks.
    ///
    /// This is the time the listener hears, accounting for output latency:
    ///   t = (samples_played / sample_rate) - output_latency
    ///
    /// The subtraction is because the samples the worklet has written are
    /// `output_latency` ahead of what the speaker is playing.
    pub fn samples_to_time(&self, samples_played: u64) -> Flicks {
        let sample_flicks = Flicks::from_sample(samples_played as i64, self.sample_rate);
        Flicks(sample_flicks.raw() - self.output_latency_flicks)
    }

    /// Given the current audio time, which video frame should be displayed?
    ///
    /// Returns the frame index (0-based) for the given frame rate.
    pub fn frame_for_time(&self, samples_played: u64, fps_num: u32, fps_den: u32) -> i64 {
        let t = self.samples_to_time(samples_played);
        t.to_frame(fps_num, fps_den).max(0)
    }

    /// Measure A/V drift: the difference between where audio thinks we are
    /// and where the displayed video frame actually is.
    ///
    /// Returns the drift in flicks (positive = video is ahead of audio).
    pub fn measure_drift(
        &self,
        samples_played: u64,
        displayed_frame: i64,
        fps_num: u32,
        fps_den: u32,
    ) -> Flicks {
        let audio_time = self.samples_to_time(samples_played);
        let video_time = Flicks::from_frame(displayed_frame, fps_num, fps_den);
        Flicks(video_time.raw() - audio_time.raw())
    }

    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn output_latency_secs(&self) -> f64 {
        self.output_latency_secs
    }
}

/// Drift measurement record for the benchmark report.
#[derive(Debug, Clone)]
pub struct DriftRecord {
    /// Time since playback started, in seconds.
    pub elapsed_secs: f64,
    /// Audio position in flicks.
    pub audio_flicks: i64,
    /// Video frame displayed.
    pub video_frame: i64,
    /// Video position in flicks.
    pub video_flicks: i64,
    /// Drift in flicks (video - audio).
    pub drift_flicks: i64,
    /// Drift in milliseconds.
    pub drift_ms: f64,
}

/// Collect drift measurements over a playback session.
#[derive(Debug, Clone)]
pub struct DriftProbe {
    pub records: Vec<DriftRecord>,
    pub fps_num: u32,
    pub fps_den: u32,
    pub sample_rate: u32,
}

impl DriftProbe {
    pub fn new(fps_num: u32, fps_den: u32, sample_rate: u32) -> Self {
        Self {
            records: Vec::new(),
            fps_num,
            fps_den,
            sample_rate,
        }
    }

    /// Record one drift measurement.
    pub fn record(
        &mut self,
        clock: &AudioClock,
        samples_played: u64,
        displayed_frame: i64,
        elapsed_secs: f64,
    ) {
        let audio_time = clock.samples_to_time(samples_played);
        let video_time = Flicks::from_frame(displayed_frame, self.fps_num, self.fps_den);
        let drift = Flicks(video_time.raw() - audio_time.raw());

        self.records.push(DriftRecord {
            elapsed_secs,
            audio_flicks: audio_time.raw(),
            video_frame: displayed_frame,
            video_flicks: video_time.raw(),
            drift_flicks: drift.raw(),
            drift_ms: drift.to_seconds_f64() * 1000.0,
        });
    }

    /// Maximum absolute drift in milliseconds.
    pub fn max_drift_ms(&self) -> f64 {
        self.records
            .iter()
            .map(|r| r.drift_ms.abs())
            .fold(0.0_f64, f64::max)
    }

    /// Mean absolute drift in milliseconds.
    pub fn mean_drift_ms(&self) -> f64 {
        if self.records.is_empty() {
            return 0.0;
        }
        let sum: f64 = self.records.iter().map(|r| r.drift_ms.abs()).sum();
        sum / self.records.len() as f64
    }

    /// P95 absolute drift in milliseconds.
    pub fn p95_drift_ms(&self) -> f64 {
        if self.records.is_empty() {
            return 0.0;
        }
        let mut drifts: Vec<f64> = self.records.iter().map(|r| r.drift_ms.abs()).collect();
        drifts.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let idx = ((drifts.len() as f64 * 0.95) as usize).min(drifts.len() - 1);
        drifts[idx]
    }

    /// Whether drift stayed under one frame duration (the GO threshold).
    pub fn within_one_frame(&self) -> bool {
        let frame_ms = Flicks::from_frame(1, self.fps_num, self.fps_den)
            .to_seconds_f64() * 1000.0;
        self.max_drift_ms() < frame_ms
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clock_basic() {
        let clock = AudioClock::new(48_000, 0.0);
        // 48000 samples = 1 second
        let t = clock.samples_to_time(48_000);
        assert_eq!(t, Flicks::ONE_SECOND);
    }

    #[test]
    fn clock_with_latency() {
        // 10 ms latency
        let clock = AudioClock::new(48_000, 0.01);
        // 48000 samples = 1 second of audio written
        // But listener hears 1.0 - 0.01 = 0.99 seconds
        let t = clock.samples_to_time(48_000);
        let expected_ms = 990.0;
        let actual_ms = t.to_seconds_f64() * 1000.0;
        assert!((actual_ms - expected_ms).abs() < 0.1, "got {actual_ms}");
    }

    #[test]
    fn frame_selection_30fps() {
        let clock = AudioClock::new(48_000, 0.0);
        // At 30 fps, frame 0 starts at 0, frame 1 at 1/30 s = 1600 samples
        assert_eq!(clock.frame_for_time(0, 30, 1), 0);
        assert_eq!(clock.frame_for_time(1600, 30, 1), 1);
        assert_eq!(clock.frame_for_time(48_000, 30, 1), 30);
    }

    #[test]
    fn drift_zero_when_synced() {
        let clock = AudioClock::new(48_000, 0.0);
        // If we display frame 30 when audio has played 48000 samples (= 1 s),
        // and 30 fps, frame 30 = 1 s exactly, drift should be ~0.
        let drift = clock.measure_drift(48_000, 30, 30, 1);
        assert_eq!(drift.raw(), 0);
    }

    #[test]
    fn drift_probe_within_one_frame() {
        let clock = AudioClock::new(48_000, 0.0);
        let mut probe = DriftProbe::new(30, 1, 48_000);

        // Simulate 10 seconds of synced playback
        for sec in 0..10 {
            let samples = (sec as u64) * 48_000;
            let frame = (sec as i64) * 30;
            probe.record(&clock, samples, frame, sec as f64);
        }

        assert!(probe.within_one_frame());
        assert_eq!(probe.max_drift_ms(), 0.0);
    }
}
