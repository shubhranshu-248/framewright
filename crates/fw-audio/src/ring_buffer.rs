//! Lock-free ring buffer for audio data over SharedArrayBuffer.
//!
//! The AudioWorklet (producer) writes PCM samples; the engine (consumer)
//! reads them. The buffer uses atomic read/write indices so no locks are
//! needed across threads/workers.
//!
//! Layout in the SharedArrayBuffer (all values as i32 for Atomics):
//!   [0]      write_index (atomic, samples written mod capacity)
//!   [1]      read_index  (atomic, samples read mod capacity)
//!   [2]      samples_played (atomic, total samples output by the worklet)
//!   [3]      state: 0 = stopped, 1 = playing, 2 = paused
//!   [4..]    PCM data as f32 (interleaved stereo: L R L R ...)
//!
//! This Rust module defines the shared layout. The actual ring buffer
//! runs in the AudioWorklet (JavaScript) on the producer side and in
//! the engine worker (Rust/WASM) on the consumer side.

/// Offsets into the SharedArrayBuffer's Int32Array view.
pub const WRITE_INDEX_OFFSET: usize = 0;
pub const READ_INDEX_OFFSET: usize = 1;
pub const SAMPLES_PLAYED_OFFSET: usize = 2;
pub const STATE_OFFSET: usize = 3;
pub const DATA_OFFSET: usize = 4;

/// Playback state values.
pub const STATE_STOPPED: i32 = 0;
pub const STATE_PLAYING: i32 = 1;
pub const STATE_PAUSED: i32 = 2;

/// Default ring buffer capacity in stereo sample pairs.
/// 4096 pairs = 8192 f32 values = ~85 ms at 48 kHz.
/// Large enough to absorb scheduling jitter; small enough for low latency.
pub const DEFAULT_CAPACITY: usize = 4096;

/// Calculate the total SharedArrayBuffer size in bytes.
///
/// Header: 4 i32 values = 16 bytes.
/// Data: capacity * channels * 4 bytes per f32.
pub const fn sab_byte_size(capacity: usize, channels: usize) -> usize {
    (DATA_OFFSET * 4) + (capacity * channels * 4)
}

/// Ring buffer reader (engine / consumer side).
///
/// In the WASM build, `buf` points into a SharedArrayBuffer via
/// a typed array view. This struct provides safe read access.
pub struct RingReader {
    /// Capacity in stereo sample pairs.
    pub capacity: usize,
    /// Number of channels (usually 2 for stereo).
    pub channels: usize,
}

impl RingReader {
    pub fn new(capacity: usize, channels: usize) -> Self {
        Self { capacity, channels }
    }

    /// How many samples are available to read.
    ///
    /// `write_idx` and `read_idx` are atomic loads from the SAB header.
    pub fn available(&self, write_idx: u32, read_idx: u32) -> usize {
        let w = write_idx as usize;
        let r = read_idx as usize;
        if w >= r {
            w - r
        } else {
            self.capacity - r + w
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sab_size_stereo() {
        // 4096 stereo pairs + 4-word header
        let size = sab_byte_size(4096, 2);
        // Header: 16 bytes. Data: 4096 * 2 * 4 = 32768 bytes.
        assert_eq!(size, 16 + 32_768);
    }

    #[test]
    fn ring_available_normal() {
        let reader = RingReader::new(4096, 2);
        assert_eq!(reader.available(100, 0), 100);
        assert_eq!(reader.available(4000, 3000), 1000);
    }

    #[test]
    fn ring_available_wrapped() {
        let reader = RingReader::new(4096, 2);
        // Write wrapped around: write=100, read=4000
        assert_eq!(reader.available(100, 4000), 196);
    }

    #[test]
    fn ring_available_empty() {
        let reader = RingReader::new(4096, 2);
        assert_eq!(reader.available(500, 500), 0);
    }
}
