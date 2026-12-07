//! fw-audio: sample-accurate audio mixer and master clock for Framewright.
//!
//! The AudioWorklet runs WASM code from this crate. It is the master
//! clock for playback: audio time drives video frame selection at each
//! vsync. This avoids drift because audio glitches are heard instantly
//! while a late video frame is rarely seen.

#![deny(warnings)]

pub mod clock;
pub mod ring_buffer;
