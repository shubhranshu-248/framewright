//! Texture pool: reuse GPU textures between frames.
//!
//! Allocating a new texture per frame is expensive. This pool hands out
//! textures of a given size and format, and reclaims them when the frame
//! is done. No per-frame allocation in the steady state.

use std::collections::HashMap;
use wgpu::{Device, Texture, TextureDescriptor, TextureFormat, TextureUsages};

/// Key for pooled textures: (width, height, format).
type PoolKey = (u32, u32, TextureFormat);

/// A pool of GPU textures, keyed by (width, height, format).
pub struct TexturePool {
    /// Free textures available for reuse, keyed by dimensions + format.
    free: HashMap<PoolKey, Vec<Texture>>,
    /// How many textures are currently checked out (for diagnostics).
    checked_out: usize,
}

impl TexturePool {
    /// Create an empty pool.
    pub fn new() -> Self {
        Self {
            free: HashMap::new(),
            checked_out: 0,
        }
    }

    /// Get a texture of the given size and format.
    ///
    /// Returns a pooled texture if one is available, or creates a new one.
    /// The caller must return it with `release` when done.
    pub fn acquire(
        &mut self,
        device: &Device,
        width: u32,
        height: u32,
        format: TextureFormat,
        usage: TextureUsages,
        label: &str,
    ) -> Texture {
        let key = (width, height, format);

        if let Some(textures) = self.free.get_mut(&key) {
            if let Some(tex) = textures.pop() {
                self.checked_out += 1;
                return tex;
            }
        }

        // No pooled texture available — create a new one.
        self.checked_out += 1;
        device.create_texture(&TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage,
            view_formats: &[],
        })
    }

    /// Return a texture to the pool for reuse.
    pub fn release(&mut self, texture: Texture, width: u32, height: u32, format: TextureFormat) {
        let key = (width, height, format);
        self.free.entry(key).or_default().push(texture);
        self.checked_out = self.checked_out.saturating_sub(1);
    }

    /// Number of textures currently checked out.
    pub fn checked_out(&self) -> usize {
        self.checked_out
    }

    /// Total number of textures in the pool (free + checked out).
    pub fn total_count(&self) -> usize {
        let free: usize = self.free.values().map(|v| v.len()).sum();
        free + self.checked_out
    }

    /// Clear all free textures (they will be dropped and their GPU
    /// memory released).
    pub fn clear(&mut self) {
        self.free.clear();
    }
}

impl Default for TexturePool {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pool_starts_empty() {
        let pool = TexturePool::new();
        assert_eq!(pool.total_count(), 0);
        assert_eq!(pool.checked_out(), 0);
    }
}
