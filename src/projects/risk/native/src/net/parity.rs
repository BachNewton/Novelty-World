//! A fingerprint of everything the net computes on a parity fixture's decisions, so two builds of
//! the crate (native and `wasm32`) can be shown to compute the same bits: each GPU game of the
//! fixture replayed on the native engine, and at each of its network decisions the bits of every
//! main logit, value and amount logit, and the move, hashed in order.

use super::network::Net;
use super::weights::{from_json, parse_module};
use super::{decide, Pick};
use crate::record::{encode_move, recorded_move};
use crate::runner::drive;
use serde_json::Value;
use sha2::{Digest, Sha256};

/// The harness's cap, which a clock net counts down to (`bots/turn-cap.ts`).
pub const TURN_CAP: u32 = 600;

/// `(decisions, fingerprint)` of a parity fixture (`bots/net-v1/__fixtures__/`, as JSON), its net
/// inline or, when it names a weight set, that set's module text in `weights`.
pub fn fixture_fingerprint(
    fixture: &Value,
    weights: Option<&str>,
) -> Result<(usize, String), String> {
    let each = decision_outputs(fixture, weights)?;
    let mut hash = Sha256::new();
    for d in &each {
        hash.update(d.as_bytes());
    }
    Ok((each.len(), hex(&hash.finalize())))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Each network decision's outputs as text, in order: the bits of every main logit, value and
/// amount logit, and the move. Two builds' first differing entry says where they part.
pub fn decision_outputs(fixture: &Value, weights: Option<&str>) -> Result<Vec<String>, String> {
    let set = match fixture["net"].get("inline") {
        Some(inline) => from_json(inline)?,
        None => parse_module(weights.ok_or("the fixture names a weight set: give its module")?)?,
    };
    let net = Net::load(&set)?;
    let pick = Pick::parse(fixture["pick"].as_str().unwrap_or("argmax"))?;
    let cap = fixture["cap"].as_u64().map_or(TURN_CAP, |c| c as u32);
    let mut out = Vec::new();
    for record in fixture["records"]
        .as_array()
        .ok_or("the fixture has no records")?
    {
        let wanted: Vec<u64> = record["net"]
            .as_array()
            .ok_or("a record has no net decisions")?
            .iter()
            .filter_map(|d| d["decision"].as_u64())
            .collect();
        let moves: Vec<[i64; 6]> =
            serde_json::from_value(record["moves"].clone()).map_err(|e| e.to_string())?;
        let players = record["players"]
            .as_u64()
            .ok_or("a record has no players")? as usize;
        let max_turns = record["maxTurns"]
            .as_u64()
            .ok_or("a record has no maxTurns")? as u32;
        let seed = record["seed"].as_str().ok_or("a record has no seed")?;
        drive(
            seed,
            players,
            max_turns,
            |decision, input| {
                let (_, mv) = recorded_move(&moves[decision as usize])?;
                if wanted.contains(&(decision as u64)) {
                    let d = decide(&net, input, pick, cap);
                    let bits = |vs: &[f32]| {
                        vs.iter()
                            .map(|v| format!("{:08x}", v.to_bits()))
                            .collect::<Vec<_>>()
                            .join(",")
                    };
                    out.push(format!(
                        "obs {} | logits {} | value {} | amounts {} | move {:?}",
                        bits(&d.obs.flat()),
                        bits(&d.logits),
                        bits(&d.value),
                        bits(&d.amount_logits),
                        encode_move(d.mv)
                    ));
                }
                Ok(mv)
            },
            |_| {},
        )?;
    }
    Ok(out)
}
