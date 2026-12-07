// Gaussian blur — two-pass separable (horizontal then vertical).
//
// Runs in linear rgba16float. The kernel is a 9-tap approximation
// whose weights are baked in; the radius is controlled by the texel
// step size in the uniform.

@group(0) @binding(0) var input_texture: texture_2d<f32>;
@group(0) @binding(1) var tex_sampler: sampler;

struct BlurParams {
    // Direction: (1/width, 0) for horizontal, (0, 1/height) for vertical.
    direction: vec2f,
    // Blur radius in pixels (scales the texel step).
    radius: f32,
    _pad: f32,
}

@group(0) @binding(2) var<uniform> params: BlurParams;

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

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4f {
    // 9-tap Gaussian kernel (sigma ≈ radius/3, normalised).
    // Weights: [0.0162, 0.0540, 0.1216, 0.1835, 0.2494,
    //           0.1835, 0.1216, 0.0540, 0.0162]
    // Offsets: -4, -3, -2, -1, 0, 1, 2, 3, 4

    let weights = array<f32, 9>(
        0.0162, 0.0540, 0.1216, 0.1835, 0.2494,
        0.1835, 0.1216, 0.0540, 0.0162,
    );

    let step = params.direction * params.radius;
    var colour = vec4f(0.0);

    for (var i = 0; i < 9; i++) {
        let offset = f32(i - 4);
        let sample_uv = in.uv + step * offset;
        colour += textureSample(input_texture, tex_sampler, sample_uv) * weights[i];
    }

    return colour;
}
