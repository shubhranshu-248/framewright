//! GPU device initialisation and adapter info.
//!
//! The engine worker owns one `GPUDevice` (via wgpu). This module
//! provides initialisation and capability reporting.

use wgpu::{Adapter, Device, DeviceDescriptor, Instance, Queue, RequestAdapterOptions};

/// Information about the GPU adapter in use.
#[derive(Debug, Clone)]
pub struct AdapterInfo {
    pub name: String,
    pub vendor: u32,
    pub device: u32,
    pub backend: String,
}

impl From<wgpu::AdapterInfo> for AdapterInfo {
    fn from(info: wgpu::AdapterInfo) -> Self {
        Self {
            name: info.name,
            vendor: info.vendor,
            device: info.device,
            backend: format!("{:?}", info.backend),
        }
    }
}

/// Result of GPU initialisation.
pub struct GpuContext {
    pub adapter: Adapter,
    pub device: Device,
    pub queue: Queue,
    pub info: AdapterInfo,
}

/// Request a GPU adapter and device.
///
/// On the web this uses the WebGPU backend; on desktop it prefers
/// Vulkan, then DX12, then Metal.
pub async fn init_gpu() -> Result<GpuContext, GpuInitError> {
    let instance = Instance::default();

    let adapter = instance
        .request_adapter(&RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            force_fallback_adapter: false,
            compatible_surface: None,
        })
        .await
        .ok_or(GpuInitError::NoAdapter)?;

    let info: AdapterInfo = adapter.get_info().into();

    let (device, queue) = adapter
        .request_device(
            &DeviceDescriptor {
                label: Some("fw-render"),
                required_features: wgpu::Features::empty(),
                required_limits: wgpu::Limits::downlevel_webgl2_defaults()
                    .using_resolution(adapter.limits()),
                memory_hints: wgpu::MemoryHints::Performance,
            },
            None,
        )
        .await
        .map_err(GpuInitError::DeviceRequest)?;

    Ok(GpuContext {
        adapter,
        device,
        queue,
        info,
    })
}

/// Errors during GPU initialisation.
#[derive(Debug, thiserror::Error)]
pub enum GpuInitError {
    #[error("no suitable GPU adapter found")]
    NoAdapter,
    #[error("failed to request device: {0}")]
    DeviceRequest(wgpu::RequestDeviceError),
}
