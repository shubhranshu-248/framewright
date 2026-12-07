//! fw-core: core types, time math and timeline model for Framewright.
//!
//! All time values are expressed in flicks (1/705,600,000 of a second),
//! which are exact for every common video frame rate and audio sample rate.

#![deny(warnings)]

pub mod time;

/// Re-export the primary time type for convenience.
pub use time::Flicks;
