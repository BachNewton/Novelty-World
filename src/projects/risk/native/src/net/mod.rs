//! net-v1, the learned net (`bots/net-v1/`), in Rust: its weight sets (`weights`), its observation
//! of a position (`observe`), its network over a batch of positions (`network`), its action space
//! (`actions`), and here the picks and one decision (`play.ts`'s).

pub mod actions;
pub mod bench;
pub mod network;
pub mod observe;
pub mod parity;
pub mod weights;

use crate::bot::BotInput;
use crate::engine::Move;
use crate::jsmath::{exp, log};
use crate::rng::Rng;
use crate::sim::read_history;
use actions::{amount_buckets, decode, legal_main, END_ATTACK, END_TURN};
use network::Net;
use observe::{observe, Observation, Position, TurnLog};

/// How a choice is made from the logits (`play.ts`'s picks): drawn from their softmax, the
/// highest, or the highest with a phase's end weighed against acting at all.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pick {
    Sample,
    Argmax,
    WeighEnds,
}

impl Pick {
    pub fn parse(name: &str) -> Result<Pick, String> {
        match name {
            "sample" => Ok(Pick::Sample),
            "argmax" => Ok(Pick::Argmax),
            "weigh-ends" => Ok(Pick::WeighEnds),
            _ => Err(format!("no pick \"{name}\" (sample, argmax, weigh-ends)")),
        }
    }
}

/// The first index of the largest entry among the allowed (all of them when `allowed` is None).
pub fn argmax(z: &[f32], allowed: Option<&[bool]>) -> usize {
    let mut best: Option<usize> = None;
    for (i, &v) in z.iter().enumerate() {
        if allowed.is_some_and(|a| !a[i]) {
            continue;
        }
        if best.is_none_or(|b| v > z[b]) {
            best = Some(i);
        }
    }
    best.expect("net-v1 has no legal choice")
}

/// A draw from the softmax over the allowed entries, by inverse CDF in float64 (`sampleIndex`):
/// the choice whose running total of shares first exceeds `u`, a choice of share 0 never drawn.
pub fn sample_index(z: &[f32], u: f64, allowed: Option<&[bool]>) -> usize {
    let best = argmax(z, allowed);
    let max = z[best] as f64;
    let ok = |i: usize| allowed.is_none_or(|a| a[i]);
    let mut sum = 0.0;
    for (i, &v) in z.iter().enumerate() {
        if ok(i) {
            sum += exp(v as f64 - max);
        }
    }
    let mut total = 0.0;
    let mut last = best;
    for (i, &v) in z.iter().enumerate() {
        if !ok(i) {
            continue;
        }
        let share = exp(v as f64 - max) / sum;
        if share == 0.0 {
            continue;
        }
        total += share;
        last = i;
        if u < total {
            return i;
        }
    }
    last
}

/// The main choice of `weigh-ends` (the trainer's `choose_main`): the most likely choice ends its
/// phase only when ending is at least as likely as every other legal choice summed, and otherwise
/// the most likely of those is played.
pub fn weigh_ends(z: &[f32], legal: &[bool]) -> usize {
    let best = argmax(z, Some(legal));
    let top = z[best] as f64;
    let mut sum = 0.0;
    for (i, &v) in z.iter().enumerate() {
        if legal[i] {
            sum += exp(v as f64 - top);
        }
    }
    let total = top + log(sum);
    let is_end = |i: usize| i == END_ATTACK || i == END_TURN;
    if !is_end(best) || top - total >= -std::f64::consts::LN_2 {
        return best;
    }
    let acting: Vec<bool> = legal
        .iter()
        .enumerate()
        .map(|(i, &l)| l && !is_end(i))
        .collect();
    if acting.iter().any(|&a| a) {
        argmax(z, Some(&acting))
    } else {
        best
    }
}

/// Everything one decision computed, for tests and tools.
pub struct Decision {
    pub obs: Observation,
    pub legal: Vec<bool>,
    /// The main logits, `-inf` where the choice isn't legal.
    pub logits: Vec<f32>,
    pub value: [f32; observe::SEATS],
    pub main: usize,
    pub amount_logits: Vec<f32>,
    pub amount: usize,
    pub mv: Move,
}

/// The observation of a real decision, from the bot's input alone.
pub fn observe_input(net: &Net, input: &BotInput, cap: u32) -> Observation {
    let record = read_history(input.view, input.history)
        .unwrap_or_else(|e| panic!("net-v1 can't read its seat's history: {e}"));
    let position = Position::from_input(input, &record, TurnLog::read(input.history));
    observe(&position, net.clock, net.graph, cap)
}

/// net-v1's decision at a real decision, the clock (for a net that reads it) counting down to
/// `cap` (`play.ts`'s `decide`).
pub fn decide(net: &Net, input: &BotInput, pick: Pick, cap: u32) -> Decision {
    let mut rng = (pick == Pick::Sample).then(|| Rng::from_seed(input.seed));
    let obs = observe_input(net, input, cap);
    let legal = legal_main(input.options);
    let y = net.trunk(&[&obs]);
    let logits = net.main_logits(&y, &legal);
    let mut choose = |z: &[f32], allowed: Option<&[bool]>| match &mut rng {
        Some(r) => sample_index(z, r.next(), allowed),
        None => argmax(z, allowed),
    };
    let main = if pick == Pick::WeighEnds {
        weigh_ends(&logits, &legal)
    } else {
        choose(&logits, Some(&legal))
    };
    let amount_logits = net.amount_logits(&y, main);
    assert_eq!(amount_logits.len(), amount_buckets(main));
    let amount = choose(&amount_logits, None);
    let view = input.view;
    let mut owner = [0; crate::map::TERRITORY_COUNT];
    let mut armies = [0; crate::map::TERRITORY_COUNT];
    for (t, tv) in view.territories.iter().enumerate() {
        owner[t] = tv.owner;
        armies[t] = tv.armies;
    }
    let mv = decode(main, amount, input.options, view.active, &owner, &armies);
    Decision {
        obs,
        value: net.values(&y),
        legal,
        logits,
        main,
        amount_logits,
        amount,
        mv,
    }
}
