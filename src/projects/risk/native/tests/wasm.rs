//! The `wasm32` build computes the native build's bits: the crate is built for
//! `wasm32-unknown-unknown` (`wasm/`), run under Node (`wasm/host.mjs`), and on every parity
//! fixture its fingerprint of the net's logits, values, amount logits and moves (`net::parity`)
//! must be the native build's. Needs the `wasm32-unknown-unknown` target (`rustup target add
//! wasm32-unknown-unknown`) and Node.

use flate2::read::GzDecoder;
use risk_native::net::parity::fixture_fingerprint;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;

fn native_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

/// Builds the WebAssembly module into its own target folder, so this build never waits on the
/// test run's own, and returns its path.
pub fn build_wasm() -> PathBuf {
    let target = native_dir().join("target/wasm-check");
    let status = Command::new(env!("CARGO"))
        .args([
            "build",
            "--release",
            "--target",
            "wasm32-unknown-unknown",
            "--manifest-path",
        ])
        .arg(native_dir().join("wasm/Cargo.toml"))
        .arg("--target-dir")
        .arg(&target)
        .status()
        .expect("cargo runs");
    assert!(
        status.success(),
        "the wasm32 build failed (is the wasm32-unknown-unknown target installed?)"
    );
    target.join("wasm32-unknown-unknown/release/risk_native_wasm.wasm")
}

fn wasm_fingerprint(module: &Path, fixture: &Path, weights: Option<&Path>) -> serde_json::Value {
    let mut node = Command::new("node");
    node.arg(native_dir().join("wasm/host.mjs"))
        .arg(module)
        .arg("net-fingerprint")
        .arg(fixture);
    if let Some(w) = weights {
        node.arg(w);
    }
    let out = node.output().expect("node runs");
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    serde_json::from_slice(&out.stdout).unwrap()
}

/// Fails naming the first decision, and the first value in it, where the two builds part.
fn first_difference(
    module: &Path,
    fixture: &Path,
    weights: Option<&Path>,
    json: &serde_json::Value,
    text: Option<&str>,
) {
    let native = risk_native::net::parity::decision_outputs(json, text).unwrap();
    let mut node = Command::new("node");
    node.arg(native_dir().join("wasm/host.mjs"))
        .arg(module)
        .arg("net-outputs")
        .arg(fixture);
    if let Some(w) = weights {
        node.arg(w);
    }
    let out = node.output().expect("node runs");
    let wasm: Vec<String> = serde_json::from_slice(&out.stdout).unwrap();
    for (i, (n, w)) in native.iter().zip(&wasm).enumerate() {
        if n != w {
            let (n, w): (Vec<_>, Vec<_>) =
                (n.split([',', '|']).collect(), w.split([',', '|']).collect());
            let at = n.iter().zip(&w).position(|(a, b)| a != b).unwrap();
            panic!(
                "decision {i} parts at field {at}: native {} wasm {} (fields before: {})",
                n[at],
                w[at],
                n[at.saturating_sub(3)..at].join(",")
            );
        }
    }
    panic!("the builds' fingerprints differ but no decision does");
}

#[test]
fn the_wasm32_build_computes_the_native_builds_bits() {
    let module = build_wasm();
    let fixtures = native_dir().join("../bots/net-v1/__fixtures__");
    for file in [
        "parity-tiny.json.gz",
        "parity-tiny-clock.json.gz",
        "parity-tiny-graph.json.gz",
        "parity-m1a-25.json.gz",
        "parity-d4-500-weigh-ends.json.gz",
    ] {
        let path = fixtures.join(file);
        let mut text = String::new();
        GzDecoder::new(std::fs::File::open(&path).unwrap())
            .read_to_string(&mut text)
            .unwrap();
        let fixture: serde_json::Value = serde_json::from_str(&text).unwrap();
        let weights = fixture["net"]["weights"]
            .as_str()
            .map(|name| native_dir().join(format!("../bots/net-v1/weights/{name}.ts")));
        let module_text = weights
            .as_ref()
            .map(|w| std::fs::read_to_string(w).unwrap());
        let (decisions, native) = fixture_fingerprint(&fixture, module_text.as_deref()).unwrap();
        let wasm = wasm_fingerprint(&module, &path, weights.as_deref());
        println!("{file}: {decisions} decisions, {native}");
        assert_eq!(
            wasm["decisions"].as_u64(),
            Some(decisions as u64),
            "{file}: {wasm}"
        );
        if wasm["fingerprint"].as_str() != Some(native.as_str()) {
            first_difference(
                &module,
                &path,
                weights.as_deref(),
                &fixture,
                module_text.as_deref(),
            );
        }
    }
}
