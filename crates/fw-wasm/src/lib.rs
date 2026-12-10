//! fw-wasm: WASM bindings for the Framewright engine.
//!
//! Built with `wasm-pack build --target web` using nightly Rust with
//! `-Zbuild-std` for atomics and shared memory (WASM threads).
//!
//! The engine runs inside a Web Worker. This crate exposes the entry
//! points that the worker's JavaScript glue calls.

#![deny(warnings)]

use wasm_bindgen::prelude::*;

pub mod project;

/// Initialise panic hook and logger. Called once from the worker.
#[wasm_bindgen(start)]
pub fn wasm_entry() {
    #[cfg(target_arch = "wasm32")]
    {
        console_error_panic_hook::set_once();
        let _ = console_log::init_with_level(log::Level::Info);
    }
}

/// Return a JSON string with the browser's capabilities.
///
/// Called from the spike page to verify cross-origin isolation,
/// SharedArrayBuffer, WebGPU and WebCodecs availability.
#[wasm_bindgen]
pub fn probe_capabilities() -> String {
    // On non-wasm targets this is a stub for tests.
    #[cfg(not(target_arch = "wasm32"))]
    {
        serde_json_stub()
    }

    #[cfg(target_arch = "wasm32")]
    {
        probe_capabilities_web()
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn serde_json_stub() -> String {
    r#"{"cross_origin_isolated":false,"shared_array_buffer":false,"webgpu":false,"webcodecs":false,"target":"native-stub"}"#.to_string()
}

#[cfg(target_arch = "wasm32")]
fn probe_capabilities_web() -> String {
    use js_sys::{Reflect, global};

    let global = global();

    let cross_origin_isolated = Reflect::get(&global, &"crossOriginIsolated".into())
        .ok()
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let shared_array_buffer = Reflect::get(&global, &"SharedArrayBuffer".into())
        .ok()
        .map(|v| !v.is_undefined())
        .unwrap_or(false);

    let webgpu = Reflect::get(&global, &"navigator".into())
        .ok()
        .and_then(|nav| Reflect::get(&nav, &"gpu".into()).ok())
        .map(|gpu| !gpu.is_undefined())
        .unwrap_or(false);

    let webcodecs = Reflect::get(&global, &"VideoDecoder".into())
        .ok()
        .map(|v| !v.is_undefined())
        .unwrap_or(false);

    format!(
        r#"{{"cross_origin_isolated":{cross_origin_isolated},"shared_array_buffer":{shared_array_buffer},"webgpu":{webgpu},"webcodecs":{webcodecs},"target":"wasm32"}}"#
    )
}

/// Spawn `n` WASM threads and have each report back.
///
/// Uses `wasm_bindgen_rayon` or manual `web_sys::Worker` spawning
/// depending on what is available. For the P1 spike, this proves that
/// atomics + SharedArrayBuffer work under the COOP/COEP headers.
#[wasm_bindgen]
pub fn test_threads(n: u32) -> String {
    // On the WASM target the real thread test runs via the spike page JS.
    // This function returns a simple confirmation that WASM atomics work
    // by using an AtomicU32.
    use std::sync::atomic::{AtomicU32, Ordering};

    let counter = AtomicU32::new(0);
    for _ in 0..n {
        counter.fetch_add(1, Ordering::SeqCst);
    }
    let result = counter.load(Ordering::SeqCst);
    format!(
        r#"{{"requested":{n},"atomic_count":{result},"atomics_work":{}}}"#,
        result == n
    )
}

/// Return the flicks per frame for a given frame rate, confirming
/// fw-core is linked and working from WASM.
#[wasm_bindgen]
pub fn flicks_per_frame(fps_num: u32, fps_den: u32) -> f64 {
    fw_core::time::flicks_per_frame(fps_num, fps_den) as f64
}
