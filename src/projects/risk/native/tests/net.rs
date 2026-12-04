//! net-v1 in Rust held to the trainer and to the seated learned bot:
//!
//! - against the trainer's network on the fixtures the TypeScript parity test uses
//!   (`bots/net-v1/__fixtures__/`, `gpu/riskgpu/selfplay/parity.py`): GPU games replayed on the
//!   native engine, and at every network decision the observation exactly the trainer's, its
//!   logits, values and amount logits within `TOLERANCE`, and the recorded move;
//! - against learned-v3.1 (d4-500 weighing ends): every one of its decisions in its two frozen
//!   games (`bots/__fixtures__/frozen/`).

use flate2::read::GzDecoder;
use risk_native::bot::BotInput;
use risk_native::engine::{new_game, EventSink, Move};
use risk_native::net::network::Net;
use risk_native::net::observe::{observe, Position, TurnLog};
use risk_native::net::weights::{from_json, parse_module};
use risk_native::net::{decide, observe_input, Pick};
use risk_native::record::{encode_move, recorded_move};
use risk_native::runner::drive;
use risk_native::wire::MoveJson;
use serde::Deserialize;
use serde_json::Value;
use std::io::Read;
use std::path::PathBuf;

/// How far a logit or value may sit from the trainer's float32 pass: absolute, or relative past 1
/// (the TypeScript parity test's bound: the trainer's own rounding moves its outputs this much).
const TOLERANCE: f64 = 5e-5;
/// The harness's cap, which a clock net's observation counts down to (`bots/turn-cap.ts`).
const TURN_CAP: u32 = 600;

fn risk_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn read_gz_json(path: &PathBuf) -> Value {
    let mut text = String::new();
    GzDecoder::new(std::fs::File::open(path).unwrap())
        .read_to_string(&mut text)
        .unwrap();
    serde_json::from_str(&text).unwrap()
}

#[derive(Deserialize)]
struct Digest {
    decision: u32,
    top: Vec<(usize, f64)>,
    value: Vec<f64>,
    main: usize,
    amount: usize,
    #[serde(rename = "amountLogits")]
    amount_logits: Vec<f64>,
    checksum: f64,
    obs: Option<Vec<f64>>,
}

fn close(actual: f64, expected: f64) -> bool {
    (actual - expected).abs() <= TOLERANCE * expected.abs().max(1.0)
}

/// The trainer's checksum of an observation.
fn checksum(flat: &[f32]) -> f64 {
    flat.iter()
        .enumerate()
        .map(|(i, &v)| v as f64 * (1.0 + (i % 7) as f64 / 10.0 + (i % 13) as f64 / 100.0))
        .sum()
}

fn fixture_net(fixture: &Value) -> Net {
    let weights = if let Some(inline) = fixture["net"].get("inline") {
        from_json(inline).unwrap()
    } else {
        let name = fixture["net"]["weights"].as_str().unwrap();
        let path = risk_dir().join(format!("bots/net-v1/weights/{name}.ts"));
        parse_module(&std::fs::read_to_string(path).unwrap()).unwrap()
    };
    Net::load(&weights).unwrap()
}

/// The worst gap from the trainer's logits a fixture shows, for the report.
fn check_fixture(file: &str) -> (usize, f64) {
    let fixture = read_gz_json(&risk_dir().join("bots/net-v1/__fixtures__").join(file));
    let net = fixture_net(&fixture);
    let pick = Pick::parse(fixture["pick"].as_str().unwrap_or("argmax")).unwrap();
    let cap = fixture["cap"].as_u64().map(|c| c as u32);
    assert_eq!(
        net.clock.then_some(TURN_CAP),
        cap,
        "{file}: the clock's cap"
    );
    let cap = cap.unwrap_or(TURN_CAP);
    let mut checked = 0;
    let mut worst = 0.0f64;
    for (g, record) in fixture["records"].as_array().unwrap().iter().enumerate() {
        let digests: Vec<Digest> = serde_json::from_value(record["net"].clone()).unwrap();
        let moves: Vec<[i64; 6]> = serde_json::from_value(record["moves"].clone()).unwrap();
        let players = record["players"].as_u64().unwrap() as usize;
        let max_turns = record["maxTurns"].as_u64().unwrap() as u32;
        let seed = record["seed"].as_str().unwrap();
        let mut next = 0;
        drive(
            seed,
            players,
            max_turns,
            |decision, input| {
                let (seat, mv) = recorded_move(&moves[decision as usize])?;
                assert_eq!(seat, input.seat, "{file} game {g} decision {decision}");
                if let Some(d) = digests.get(next).filter(|d| d.decision == decision) {
                    next += 1;
                    let at = format!("{file} game {g} decision {decision}");
                    let ours = decide(&net, input, pick, cap);
                    let flat = ours.obs.flat();
                    if let Some(obs) = &d.obs {
                        let want: Vec<f32> = obs.iter().map(|&v| v as f32).collect();
                        assert_eq!(flat, want, "{at}: the observation");
                    }
                    assert!(
                        close(checksum(&flat), d.checksum),
                        "{at}: the observation's checksum"
                    );
                    for &(i, v) in &d.top {
                        worst = worst.max((ours.logits[i] as f64 - v).abs());
                        assert!(
                            close(ours.logits[i] as f64, v),
                            "{at}: logit {i} is {}, the trainer's {v}",
                            ours.logits[i]
                        );
                    }
                    for (k, &v) in d.value.iter().enumerate() {
                        assert!(close(ours.value[k] as f64, v), "{at}: value {k}");
                    }
                    assert_eq!(ours.amount_logits.len(), d.amount_logits.len(), "{at}");
                    for (k, &v) in d.amount_logits.iter().enumerate() {
                        assert!(
                            close(ours.amount_logits[k] as f64, v),
                            "{at}: amount logit {k}"
                        );
                    }
                    assert_eq!(
                        (ours.main, ours.amount),
                        (d.main, d.amount),
                        "{at}: the choice"
                    );
                    assert_eq!(encode_move(ours.mv), encode_move(mv), "{at}: the move");
                    checked += 1;
                }
                Ok(mv)
            },
            |_| {},
        )
        .unwrap();
        assert_eq!(
            next,
            digests.len(),
            "{file} game {g}: every digest's decision was met"
        );
    }
    (checked, worst)
}

#[test]
fn the_net_is_the_trainers_on_every_parity_fixture() {
    for file in [
        "parity-tiny.json.gz",
        "parity-tiny-clock.json.gz",
        "parity-tiny-graph.json.gz",
        "parity-m1a-25.json.gz",
        "parity-d4-500-weigh-ends.json.gz",
    ] {
        let (checked, worst) = check_fixture(file);
        println!("{file}: {checked} decisions, the largest logit gap {worst:.2e}");
        assert!(checked > 0, "{file}");
    }
}

/// learned-v3.1's frozen games: (seed, the label at each seat).
const FROZEN: [(&str, &[&str]); 2] = [
    (
        "frozen-a",
        &["learned-v3.1", "learned-v3.1", "learned-v3.1"],
    ),
    (
        "frozen-b",
        &["learned-v3.1", "greedy", "learned-v3.1", "greedy", "greedy"],
    ),
];

#[test]
fn d4_500_weighing_ends_is_learned_v3_1_in_its_frozen_games() {
    let net = Net::load(&risk_native::net::weights::named("d4-500").unwrap()).unwrap();
    let mut asked = 0;
    for (seed, seats) in FROZEN {
        let path = risk_dir().join(format!("bots/__fixtures__/frozen/learned-v3.1.{seed}.json"));
        let kept: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        let moves: Vec<Move> = kept["moves"]
            .as_array()
            .unwrap()
            .iter()
            .map(|m| {
                serde_json::from_value::<MoveJson>(m.clone())
                    .unwrap()
                    .to_move()
                    .unwrap()
            })
            .collect();
        drive(
            seed,
            seats.len(),
            300,
            |decision, input| {
                let mv = moves[decision as usize];
                if seats[input.seat as usize] == "learned-v3.1" {
                    let ours = decide(&net, input, Pick::WeighEnds, TURN_CAP);
                    assert_eq!(ours.mv, mv, "{seed} decision {decision}");
                    asked += 1;
                }
                Ok(mv)
            },
            |_| {},
        )
        .unwrap();
    }
    println!("learned-v3.1's frozen games: {asked} of its decisions, every one as kept");
    assert!(asked > 1000);
}

/// A rollout's observation is built from a world's state and the turn log its moves were applied
/// into; at every decision of a real game it is the observation the bot's input gives.
#[test]
fn a_worlds_observation_is_the_inputs() {
    let net = Net::load(&risk_native::net::weights::named("d4-500").unwrap()).unwrap();
    for (seed, players) in [("world-obs-a", 5), ("world-obs-b", 3)] {
        let (mut game, events) = new_game(players, seed);
        let mut log = TurnLog::default();
        for e in events {
            log.push(e.rule, e.kind);
        }
        let mut checked = 0;
        drive(
            seed,
            players,
            300,
            |_, input: &BotInput| {
                let options = game.options(game.active).unwrap();
                let p = Position::from_world(&game, &options, log);
                assert_eq!(
                    observe(&p, net.clock, net.graph, TURN_CAP),
                    observe_input(&net, input, TURN_CAP)
                );
                let mv = decide(&net, input, Pick::WeighEnds, TURN_CAP).mv;
                game.apply_with(input.seat, mv, &mut log).unwrap();
                checked += 1;
                Ok(mv)
            },
            |_| {},
        )
        .unwrap();
        assert!(checked > 200, "{seed}: {checked}");
    }
}
