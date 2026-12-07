//! Compositor: the spike's minimal render graph.
//!
//! For P1-04, the graph is hardcoded to two layers with a screen blend
//! and a Gaussian blur on the foreground. The real render graph (P3+)
//! is dynamic and built from the timeline evaluation.
//!
//! Pipeline:
//! 1. Upload both source frames (via frame_upload).
//! 2. Blur the foreground (two-pass separable Gaussian).
//! 3. Blend foreground onto background (screen blend, with transform
//!    and opacity).
//! 4. Present the result to the output texture / canvas.
//!
//! All work in linear rgba16float. No per-frame allocations once the
//! texture pool is warm.

use wgpu::{
    BindGroup, BindGroupLayout, CommandEncoder, Device, Queue, RenderPipeline, Sampler,
    TextureFormat, TextureUsages, TextureView,
};

use crate::texture_pool::TexturePool;

/// Parameters for compositing one frame.
pub struct CompositeParams {
    /// Foreground scale (0..1 means smaller than the frame).
    pub fg_scale_x: f32,
    pub fg_scale_y: f32,
    /// Foreground position (normalised, 0..1 from top-left).
    pub fg_translate_x: f32,
    pub fg_translate_y: f32,
    /// Foreground opacity (0..1).
    pub fg_opacity: f32,
    /// Blend mode: 0 = Normal, 1 = Screen.
    pub blend_mode: u32,
    /// Blur radius in pixels for the Gaussian blur on the foreground.
    pub blur_radius: f32,
}

/// Uniform layout matching shaders/blend.wgsl BlendParams.
#[repr(C)]
#[derive(Clone, Copy, bytemuck_derive::Pod, bytemuck_derive::Zeroable)]
struct BlendUniforms {
    fg_transform: [f32; 4], // [sx, sy, tx, ty]
    fg_opacity: f32,
    blend_mode: u32,
    _pad0: u32,
    _pad1: u32,
}

/// Uniform layout matching shaders/blur.wgsl BlurParams.
#[repr(C)]
#[derive(Clone, Copy, bytemuck_derive::Pod, bytemuck_derive::Zeroable)]
struct BlurUniforms {
    direction: [f32; 2],
    radius: f32,
    _pad: f32,
}

/// The spike compositor — composites exactly two layers.
pub struct SpikeCompositor {
    // Blend pipeline
    pub blend_pipeline: RenderPipeline,
    pub blend_bgl: BindGroupLayout,
    pub blend_sampler: Sampler,
    pub blend_uniform_buf: wgpu::Buffer,

    // Blur pipeline
    pub blur_pipeline: RenderPipeline,
    pub blur_bgl: BindGroupLayout,
    pub blur_uniform_buf: wgpu::Buffer,

    // Dimensions
    pub width: u32,
    pub height: u32,
}

impl SpikeCompositor {
    /// Create the compositor pipelines.
    pub fn new(device: &Device, width: u32, height: u32) -> Self {
        // --- Blend pipeline ---
        let blend_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("blend"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/blend.wgsl").into()),
        });

        let blend_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("blend_bgl"),
            entries: &[
                entry_texture(0),
                entry_texture(1),
                entry_sampler(2),
                entry_uniform(3),
            ],
        });

        let blend_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("blend_pl"),
            bind_group_layouts: &[&blend_bgl],
            push_constant_ranges: &[],
        });

        let blend_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("blend"),
            layout: Some(&blend_pl),
            vertex: wgpu::VertexState {
                module: &blend_shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &blend_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: TextureFormat::Rgba16Float,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let blend_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("blend_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        let blend_uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("blend_uniforms"),
            size: std::mem::size_of::<BlendUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        // --- Blur pipeline ---
        let blur_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("blur"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/blur.wgsl").into()),
        });

        let blur_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("blur_bgl"),
            entries: &[entry_texture(0), entry_sampler(1), entry_uniform(2)],
        });

        let blur_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("blur_pl"),
            bind_group_layouts: &[&blur_bgl],
            push_constant_ranges: &[],
        });

        let blur_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("blur"),
            layout: Some(&blur_pl),
            vertex: wgpu::VertexState {
                module: &blur_shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &blur_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: TextureFormat::Rgba16Float,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let blur_uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("blur_uniforms"),
            size: std::mem::size_of::<BlurUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        Self {
            blend_pipeline,
            blend_bgl,
            blend_sampler,
            blend_uniform_buf,
            blur_pipeline,
            blur_bgl,
            blur_uniform_buf,
            width,
            height,
        }
    }

    /// Composite one frame: blur the foreground, then blend onto the background.
    ///
    /// All textures come from the pool and are returned after use.
    /// The result is written to `output`.
    // Spike signature; the render graph (P3/P4) replaces it with a frame context.
    #[allow(clippy::too_many_arguments)]
    pub fn composite_frame(
        &self,
        device: &Device,
        queue: &Queue,
        encoder: &mut CommandEncoder,
        pool: &mut TexturePool,
        bg: &TextureView,
        fg: &TextureView,
        output: &TextureView,
        params: &CompositeParams,
    ) {
        let w = self.width;
        let h = self.height;
        let fmt = TextureFormat::Rgba16Float;
        let usage = TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING;

        // --- Pass 1: Horizontal blur on the foreground ---
        let blur_h_tex = pool.acquire(device, w, h, fmt, usage, "blur_h");
        let blur_h_view = blur_h_tex.create_view(&Default::default());

        let blur_h_uniforms = BlurUniforms {
            direction: [1.0 / w as f32, 0.0],
            radius: params.blur_radius,
            _pad: 0.0,
        };
        queue.write_buffer(
            &self.blur_uniform_buf,
            0,
            bytemuck::bytes_of(&blur_h_uniforms),
        );

        let blur_h_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("blur_h_bg"),
            layout: &self.blur_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(fg),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.blend_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: self.blur_uniform_buf.as_entire_binding(),
                },
            ],
        });

        run_fullscreen_pass(encoder, &self.blur_pipeline, &blur_h_view, &blur_h_bg);

        // --- Pass 2: Vertical blur ---
        let blur_v_tex = pool.acquire(device, w, h, fmt, usage, "blur_v");
        let blur_v_view = blur_v_tex.create_view(&Default::default());

        let blur_v_uniforms = BlurUniforms {
            direction: [0.0, 1.0 / h as f32],
            radius: params.blur_radius,
            _pad: 0.0,
        };
        queue.write_buffer(
            &self.blur_uniform_buf,
            0,
            bytemuck::bytes_of(&blur_v_uniforms),
        );

        let blur_v_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("blur_v_bg"),
            layout: &self.blur_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&blur_h_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.blend_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: self.blur_uniform_buf.as_entire_binding(),
                },
            ],
        });

        run_fullscreen_pass(encoder, &self.blur_pipeline, &blur_v_view, &blur_v_bg);

        // Return the horizontal blur texture (no longer needed).
        pool.release(blur_h_tex, w, h, fmt);

        // --- Pass 3: Blend blurred foreground onto background ---
        let blend_uniforms = BlendUniforms {
            fg_transform: [
                params.fg_scale_x,
                params.fg_scale_y,
                params.fg_translate_x,
                params.fg_translate_y,
            ],
            fg_opacity: params.fg_opacity,
            blend_mode: params.blend_mode,
            _pad0: 0,
            _pad1: 0,
        };
        queue.write_buffer(
            &self.blend_uniform_buf,
            0,
            bytemuck::bytes_of(&blend_uniforms),
        );

        let blend_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("blend_bg"),
            layout: &self.blend_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(bg),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&blur_v_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.blend_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: self.blend_uniform_buf.as_entire_binding(),
                },
            ],
        });

        run_fullscreen_pass(encoder, &self.blend_pipeline, output, &blend_bg);

        // Return the vertical blur texture.
        pool.release(blur_v_tex, w, h, fmt);
    }
}

/// Run a full-screen triangle pass.
fn run_fullscreen_pass(
    encoder: &mut CommandEncoder,
    pipeline: &RenderPipeline,
    target: &TextureView,
    bind_group: &BindGroup,
) {
    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some("fullscreen_pass"),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view: target,
            resolve_target: None,
            ops: wgpu::Operations {
                load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                store: wgpu::StoreOp::Store,
            },
        })],
        depth_stencil_attachment: None,
        timestamp_writes: None,
        occlusion_query_set: None,
    });
    pass.set_pipeline(pipeline);
    pass.set_bind_group(0, bind_group, &[]);
    pass.draw(0..3, 0..1); // Full-screen triangle
}

// --- Helpers for bind group layout entries ---

fn entry_texture(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

fn entry_sampler(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        count: None,
    }
}

fn entry_uniform(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}
