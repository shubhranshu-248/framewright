// Frame upload and colour-space conversion shader.
//
// Used by both upload paths (option C: copy, option B: external texture)
// to convert decoded video frames from their source colour space into
// the compositor's linear rgba16float working space.
//
// Colour spaces handled:
//   - BT.709 limited range (SDR, most web video)
//   - BT.709 full range
//   - BT.2020 + PQ (HDR10)
//
// The shader runs as a full-screen triangle pass that samples the source
// texture and writes to an rgba16float render target.

// --- Bindings ---

@group(0) @binding(0) var source_texture: texture_2d<f32>;
@group(0) @binding(1) var source_sampler: sampler;

// Colour-space parameters, set per frame.
struct ColorParams {
    // 0 = BT.709 limited, 1 = BT.709 full, 2 = BT.2020 PQ
    color_space: u32,
    // Padding to align to 16 bytes.
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
}

@group(0) @binding(2) var<uniform> params: ColorParams;

// --- Vertex stage: full-screen triangle ---

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
}

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOutput {
    // Three vertices that cover the full screen.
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

// --- Colour math ---

// BT.709 limited range: Y [16..235], Cb/Cr [16..240] scaled to [0..1]
// by the browser/WebCodecs before we see it as an RGBA texture.
// The browser typically delivers sRGB-encoded values in the texture,
// so we just need to linearise.

// sRGB EOTF (electrical to optical).
fn srgb_to_linear(c: f32) -> f32 {
    if c <= 0.04045 {
        return c / 12.92;
    }
    return pow((c + 0.055) / 1.055, 2.4);
}

fn srgb_to_linear_rgb(rgb: vec3f) -> vec3f {
    return vec3f(
        srgb_to_linear(rgb.r),
        srgb_to_linear(rgb.g),
        srgb_to_linear(rgb.b),
    );
}

// PQ (SMPTE ST 2084) EOTF.
// Input: PQ-encoded value [0..1]. Output: linear light in cd/m² / 10000.
fn pq_to_linear(e: f32) -> f32 {
    let m1 = 0.1593017578125;
    let m2 = 78.84375;
    let c1 = 0.8359375;
    let c2 = 18.8515625;
    let c3 = 18.6875;

    let ep = pow(max(e, 0.0), 1.0 / m2);
    let num = max(ep - c1, 0.0);
    let den = c2 - c3 * ep;
    return pow(num / max(den, 1e-10), 1.0 / m1);
}

fn pq_to_linear_rgb(rgb: vec3f) -> vec3f {
    return vec3f(
        pq_to_linear(rgb.r),
        pq_to_linear(rgb.g),
        pq_to_linear(rgb.b),
    );
}

// BT.2020 to BT.709 colour-space conversion matrix.
// This is a 3x3 matrix that converts BT.2020 primaries to BT.709.
const BT2020_TO_BT709 = mat3x3f(
    vec3f( 1.6605, -0.5877, -0.0728),
    vec3f(-0.1246,  1.1329, -0.0083),
    vec3f(-0.0182, -0.1006,  1.1187),
);

// --- Fragment stage ---

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4f {
    let sample = textureSample(source_texture, source_sampler, in.uv);
    var rgb = sample.rgb;

    switch params.color_space {
        // BT.709 limited or full: browser delivers sRGB-encoded values.
        case 0u, 1u: {
            rgb = srgb_to_linear_rgb(rgb);
        }
        // BT.2020 + PQ (HDR10): browser delivers PQ-encoded BT.2020.
        case 2u: {
            rgb = pq_to_linear_rgb(rgb);
            rgb = BT2020_TO_BT709 * rgb;
        }
        default: {
            rgb = srgb_to_linear_rgb(rgb);
        }
    }

    return vec4f(rgb, sample.a);
}
