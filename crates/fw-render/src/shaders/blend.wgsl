// Blend two layers in linear light.
//
// The compositor runs this shader to combine a foreground layer onto a
// background layer. All values are in linear rgba16float.
//
// Supported blend modes for the spike: Normal, Screen.
// More modes are added in P6.

@group(0) @binding(0) var bg_texture: texture_2d<f32>;
@group(0) @binding(1) var fg_texture: texture_2d<f32>;
@group(0) @binding(2) var tex_sampler: sampler;

struct BlendParams {
    // Transform for the foreground layer: scale, translate, opacity.
    // [sx, sy, tx, ty] — normalised coordinates.
    fg_transform: vec4f,
    // Foreground opacity [0..1].
    fg_opacity: f32,
    // Blend mode: 0 = Normal, 1 = Screen.
    blend_mode: u32,
    _pad0: u32,
    _pad1: u32,
}

@group(0) @binding(3) var<uniform> params: BlendParams;

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
}

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOutput {
    var pos = array<vec2f, 3>(
        vec2f(-1.0, -1.0),
        vec2f( 3.0, -1.0),
        vec2f(-1.0,  3.0),
    );
    var uv = array<vec2f, 3>(
        vec2f(0.0, 1.0),
        vec2f(2.0, 1.0),
        vec2f(0.0, -1.0),
    );
    var out: VertexOutput;
    out.position = vec4f(pos[idx], 0.0, 1.0);
    out.uv = uv[idx];
    return out;
}

// Screen blend: result = 1 - (1 - bg) * (1 - fg)
fn blend_screen(bg: vec3f, fg: vec3f) -> vec3f {
    return vec3f(1.0) - (vec3f(1.0) - bg) * (vec3f(1.0) - fg);
}

// Normal blend: straight alpha composite.
fn blend_normal(bg: vec3f, fg: vec3f) -> vec3f {
    return fg;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4f {
    let bg = textureSample(bg_texture, tex_sampler, in.uv);

    // Transform the UV for the foreground layer.
    let fg_uv = (in.uv - vec2f(params.fg_transform.z, params.fg_transform.w))
              / vec2f(params.fg_transform.x, params.fg_transform.y);

    // Check if the foreground UV is in bounds [0..1].
    let in_bounds = fg_uv.x >= 0.0 && fg_uv.x <= 1.0
                 && fg_uv.y >= 0.0 && fg_uv.y <= 1.0;

    if !in_bounds {
        return bg;
    }

    let fg_sample = textureSample(fg_texture, tex_sampler, fg_uv);
    let fg_rgb = fg_sample.rgb;
    let fg_alpha = fg_sample.a * params.fg_opacity;

    var blended: vec3f;
    switch params.blend_mode {
        case 1u: {
            blended = blend_screen(bg.rgb, fg_rgb);
        }
        default: {
            blended = blend_normal(bg.rgb, fg_rgb);
        }
    }

    // Alpha composite: result = blended * fg_alpha + bg * (1 - fg_alpha)
    let out_rgb = blended * fg_alpha + bg.rgb * (1.0 - fg_alpha);
    return vec4f(out_rgb, 1.0);
}
