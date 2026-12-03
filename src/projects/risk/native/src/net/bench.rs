//! The net's speed as work: positions run through the trunk, the main heads and the value head, one
//! batch at a time, so a caller can time the pass (natively, or a JavaScript host around a
//! WebAssembly call) against another implementation on the same positions.

use super::network::Net;
use super::observe::Observation;
use serde_json::Value;

/// A position as the bench reads it: the observation and its legal main choices.
pub struct BenchPosition {
    pub obs: Observation,
    pub legal: Vec<bool>,
}

/// Positions from JSON: `[{"node": [...], "slot": [...], "glob": [...], "legal": [indices]}]`.
pub fn read_positions(v: &Value) -> Result<Vec<BenchPosition>, String> {
    let floats = |p: &Value, key: &str| -> Result<Vec<f32>, String> {
        p[key]
            .as_array()
            .ok_or_else(|| format!("a position has no {key}"))?
            .iter()
            .map(|x| {
                x.as_f64()
                    .map(|f| f as f32)
                    .ok_or_else(|| format!("{key} holds a non-number"))
            })
            .collect()
    };
    v.as_array()
        .ok_or("the positions are a list")?
        .iter()
        .map(|p| {
            let mut legal = vec![false; super::actions::MAIN];
            for i in p["legal"].as_array().ok_or("a position has no legal")? {
                legal[i.as_u64().ok_or("a legal choice is an index")? as usize] = true;
            }
            Ok(BenchPosition {
                obs: Observation {
                    node: floats(p, "node")?,
                    slot: floats(p, "slot")?,
                    glob: floats(p, "glob")?,
                },
                legal,
            })
        })
        .collect()
}

/// Every position once, `batch` at a time through the trunk, then each one's main logits and
/// values; returns a checksum of the outputs, so no pass can be skipped.
pub fn run(net: &Net, positions: &[BenchPosition], batch: usize) -> f64 {
    let size = super::network::TOKENS * net.width;
    let mut check = 0.0f64;
    for chunk in positions.chunks(batch.max(1)) {
        let obs: Vec<&Observation> = chunk.iter().map(|p| &p.obs).collect();
        let y = net.trunk(&obs);
        for (i, p) in chunk.iter().enumerate() {
            let y = &y[i * size..(i + 1) * size];
            let z = net.main_logits(y, &p.legal);
            check += z
                .iter()
                .filter(|v| v.is_finite())
                .map(|&v| v as f64)
                .sum::<f64>();
            check += net.values(y).iter().map(|&v| v as f64).sum::<f64>();
        }
    }
    check
}
