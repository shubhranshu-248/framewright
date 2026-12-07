//! fw-render: wgpu-based compositor for Framewright.
//!
//! All rendering happens in linear-light float16 working space.
//! Shaders are written in WGSL and shared between web (WebGPU) and
//! desktop (Vulkan / DX12 / Metal).

#![deny(warnings)]

pub mod gpu;
pub mod frame_upload;
pub mod texture_pool;
pub mod compositor;
