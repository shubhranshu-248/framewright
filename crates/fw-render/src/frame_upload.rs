//! Frame upload: getting decoded video frames onto the GPU.
//!
//! Two paths (ADR-003):
//!
//! **Option C** (`CopyUploader`): `copyExternalImageToTexture` copies the
//! browser's `VideoFrame` into a wgpu-managed `rgba16float` texture via
//! the colour-conversion shader. One GPU copy per frame. This is the
//! default path.
//!
//! **Option B** (`ExternalTextureUploader`): `importExternalTexture` on the
//! same `GPUDevice` that wgpu uses, accessed through a TypeScript shim.
//! Zero-copy when the browser keeps the frame in GPU memory. Falls back
//! to option C if the shim is unavailable.
//!
//! Both paths produce a `FrameTexture` that the compositor reads.

use wgpu::{
    BindGroup, BindGroupLayout, Device, Queue, RenderPipeline,
    Sampler, Texture, TextureDescriptor, TextureFormat, TextureUsages,
    TextureView,
};

/// Which upload path is in use.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UploadPath {
    /// Option C: copyExternalImageToTexture → colour-convert shader.
    Copy,
    /// Option B: importExternalTexture via TS shim → colour-convert shader.
    ExternalTexture,
}

/// Colour space of the source video frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
pub enum FrameColorSpace {
    /// BT.709 limited range (SDR, most web video).
    Bt709Limited = 0,
    /// BT.709 full range.
    Bt709Full = 1,
    /// BT.2020 + PQ (HDR10).
    Bt2020Pq = 2,
}

/// Uniform buffer contents for the colour-conversion shader.
#[repr(C)]
#[derive(Debug, Clone, Copy, bytemuck_derive::Pod, bytemuck_derive::Zeroable)]
struct ColorParams {
    color_space: u32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
}

/// A video frame uploaded to the GPU, ready for compositing.
///
/// The texture is always `Rgba16Float` in linear light (the compositor's
/// working space). Colour-space conversion happened during upload.
pub struct FrameTexture {
    /// The GPU texture in rgba16float linear light.
    pub texture: Texture,
    /// A view into the texture.
    pub view: TextureView,
    /// Width in pixels.
    pub width: u32,
    /// Height in pixels.
    pub height: u32,
    /// Which upload path produced this texture.
    pub path: UploadPath,
}

/// Resources for the frame-upload pipeline.
///
/// Created once; reused across frames. The staging texture and the
/// output texture are resized when the frame dimensions change.
pub struct FrameUploadPipeline {
    /// The colour-conversion render pipeline.
    pub pipeline: RenderPipeline,
    /// Bind group layout for the colour-conversion shader.
    pub bind_group_layout: BindGroupLayout,
    /// Linear sampler for the source texture.
    pub sampler: Sampler,
    /// Uniform buffer for ColorParams.
    pub params_buffer: wgpu::Buffer,
    /// Current staging texture (for option C: receives the copy).
    pub staging_texture: Option<Texture>,
    /// Current output texture (rgba16float, written by the shader).
    pub output_texture: Option<Texture>,
    /// Cached dimensions of the current textures.
    pub current_width: u32,
    pub current_height: u32,
}

impl FrameUploadPipeline {
    /// Create the pipeline. The WGSL shader is embedded at compile time.
    pub fn new(device: &Device) -> Self {
        let shader_source = include_str!("shaders/frame_upload.wgsl");
        let shader_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("frame_upload"),
            source: wgpu::ShaderSource::Wgsl(shader_source.into()),
        });

        let bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("frame_upload_bgl"),
                entries: &[
                    // source texture
                    wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Texture {
                            sample_type: wgpu::TextureSampleType::Float { filterable: true },
                            view_dimension: wgpu::TextureViewDimension::D2,
                            multisampled: false,
                        },
                        count: None,
                    },
                    // sampler
                    wgpu::BindGroupLayoutEntry {
                        binding: 1,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                        count: None,
                    },
                    // color params uniform
                    wgpu::BindGroupLayoutEntry {
                        binding: 2,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: false,
                            min_binding_size: None,
                        },
                        count: None,
                    },
                ],
            });

        let pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("frame_upload_pl"),
                bind_group_layouts: &[&bind_group_layout],
                push_constant_ranges: &[],
            });

        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("frame_upload"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader_module,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader_module,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: TextureFormat::Rgba16Float,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                ..Default::default()
            },
            depth_stencil: None,
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("frame_upload_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        let params_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("frame_upload_params"),
            size: std::mem::size_of::<ColorParams>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        Self {
            pipeline,
            bind_group_layout,
            sampler,
            params_buffer,
            staging_texture: None,
            output_texture: None,
            current_width: 0,
            current_height: 0,
        }
    }

    /// Ensure the staging and output textures are the right size.
    /// Returns true if they were recreated.
    pub fn ensure_textures(&mut self, device: &Device, width: u32, height: u32) -> bool {
        if self.current_width == width && self.current_height == height {
            return false;
        }

        // Staging texture: rgba8unorm (receives the VideoFrame copy).
        self.staging_texture = Some(device.create_texture(&TextureDescriptor {
            label: Some("frame_staging"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: TextureFormat::Rgba8Unorm,
            usage: TextureUsages::COPY_DST
                | TextureUsages::TEXTURE_BINDING
                | TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        }));

        // Output texture: rgba16float (compositor working space).
        self.output_texture = Some(device.create_texture(&TextureDescriptor {
            label: Some("frame_output"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: TextureFormat::Rgba16Float,
            usage: TextureUsages::RENDER_ATTACHMENT
                | TextureUsages::TEXTURE_BINDING
                | TextureUsages::COPY_SRC,
            view_formats: &[],
        }));

        self.current_width = width;
        self.current_height = height;
        true
    }

    /// Create a bind group for a colour-conversion pass.
    ///
    /// `source_view` is the staging texture (option C) or the external
    /// texture view (option B).
    pub fn create_bind_group(
        &self,
        device: &Device,
        source_view: &TextureView,
    ) -> BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("frame_upload_bg"),
            layout: &self.bind_group_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(source_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: self.params_buffer.as_entire_binding(),
                },
            ],
        })
    }

    /// Write the colour-space uniform for this frame.
    pub fn set_color_space(&self, queue: &Queue, cs: FrameColorSpace) {
        let params = ColorParams {
            color_space: cs as u32,
            _pad0: 0,
            _pad1: 0,
            _pad2: 0,
        };
        queue.write_buffer(
            &self.params_buffer,
            0,
            bytemuck::bytes_of(&params),
        );
    }
}
